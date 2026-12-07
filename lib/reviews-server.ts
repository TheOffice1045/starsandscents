// Server-only review logic. Every function takes a service-role client.
import type { SupabaseClient } from '@supabase/supabase-js';
import { EmailService } from '@/lib/email';
import { createReviewToken } from '@/lib/review-token';
import {
  isOrderReviewable,
  REQUEST_DELAY_DAYS,
  REVIEWS_PAGE_SIZE,
  type OwnReview,
  type PublicReview,
  type ReviewSettings,
} from '@/lib/review-rules';

export async function getReviewSettings(db: SupabaseClient): Promise<ReviewSettings> {
  const { data, error } = await db
    .from('store_settings')
    .select('reviews_enabled, star_ratings_enabled, star_ratings_required')
    .limit(1)
    .maybeSingle();
  if (error) console.error('Failed to read review settings:', error);
  return {
    reviewsEnabled: !!data?.reviews_enabled,
    starRatingsEnabled: !!data?.star_ratings_enabled,
    starRatingsRequired: !!data?.star_ratings_required,
  };
}

export interface ReviewableOrder {
  id: string;
  email: string;
  customerName: string;
  orderNumber: string;
  products: { id: string; title: string; image: string | null }[];
}

/** The order and the products on it that may be reviewed, or null if none may. */
export async function getReviewableOrder(db: SupabaseClient, orderId: string): Promise<ReviewableOrder | null> {
  const { data: order, error } = await db
    .from('orders')
    .select('*, order_items (*)')
    .eq('id', orderId)
    .maybeSingle();
  if (error) throw error;
  if (!order || !order.customer_email || !isOrderReviewable(order)) return null;

  const ids = Array.from(new Set<string>(
    (order.order_items ?? [])
      .filter((item: any) => item.product_id && item.status !== 'cancelled')
      .map((item: any) => item.product_id)
  ));
  if (ids.length === 0) return null;

  // order_items has no FK to products, so a deleted product just drops out here.
  const [products, images] = await Promise.all([
    db.from('products').select('id, title').in('id', ids),
    db.from('product_images').select('product_id, url, position').in('product_id', ids).order('position'),
  ]);
  if (products.error) throw products.error;
  if (!products.data?.length) return null;

  return {
    id: order.id,
    email: order.customer_email.trim().toLowerCase(),
    customerName: order.customer_name ?? '',
    orderNumber: order.order_number ?? order.id.slice(0, 8),
    products: products.data.map((p) => ({
      id: p.id,
      title: p.title,
      image: images.data?.find((i) => i.product_id === p.id)?.url ?? null,
    })),
  };
}

export async function getOwnReviews(db: SupabaseClient, email: string, productIds: string[]) {
  const { data, error } = await db
    .from('reviews')
    .select('product_id, reviewer_name, rating, title, body, photos, status')
    .eq('reviewer_email', email)
    .in('product_id', productIds);
  if (error) throw error;
  const byProduct: Record<string, OwnReview> = {};
  for (const row of data ?? []) {
    byProduct[row.product_id] = {
      name: row.reviewer_name,
      rating: row.rating,
      title: row.title,
      body: row.body,
      photos: row.photos,
      status: row.status,
    };
  }
  return byProduct;
}

export async function listPublicReviews(db: SupabaseClient, productId: string, page: number) {
  const from = page * REVIEWS_PAGE_SIZE;
  const { data, error, count } = await db
    .from('reviews')
    .select('id, reviewer_name, rating, title, body, photos, reply, created_at', { count: 'exact' })
    .eq('product_id', productId)
    .eq('status', 'approved')
    .order('created_at', { ascending: false })
    .range(from, from + REVIEWS_PAGE_SIZE - 1);
  if (error) throw error;
  const reviews: PublicReview[] = (data ?? []).map((r) => ({
    id: r.id,
    name: r.reviewer_name,
    rating: r.rating,
    title: r.title,
    body: r.body,
    photos: r.photos,
    reply: r.reply,
    createdAt: r.created_at,
  }));
  return { reviews, total: count ?? 0 };
}

/** A reviewable order of this signed-in user that contains the product. */
export async function findOrderForUser(
  db: SupabaseClient,
  user: { id: string; email?: string; email_confirmed_at?: string },
  productId: string
): Promise<string | null> {
  const columns = 'id, customer_id, customer_email, payment_status, fulfillment_status, status, created_at, order_items (product_id, status)';
  const email = user.email_confirmed_at ? user.email?.toLowerCase() : undefined;

  const queries = [db.from('orders').select(columns).eq('customer_id', user.id)];
  if (email) {
    // ilike for case-insensitivity; wildcards are escaped and the match is re-checked below.
    queries.push(db.from('orders').select(columns).ilike('customer_email', email.replace(/[\\%_]/g, '\\$&')));
  }

  const results = await Promise.all(queries);
  for (const result of results) if (result.error) throw result.error;

  const match = results
    .flatMap((r) => r.data ?? [])
    .filter((o: any) => o.customer_id === user.id || (email && o.customer_email?.toLowerCase() === email))
    .filter((o: any) => o.customer_email && isOrderReviewable(o))
    .filter((o: any) => o.order_items?.some((i: any) => i.product_id === productId && i.status !== 'cancelled'))
    .sort((a: any, b: any) => b.created_at.localeCompare(a.created_at))[0];

  return match?.id ?? null;
}

export type RequestResult = 'sent' | 'not-eligible' | 'opted-out' | 'already-reviewed' | 'failed';

/** Email one buyer their private review link. */
export async function sendReviewRequestForOrder(db: SupabaseClient, orderId: string): Promise<RequestResult> {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, '');
  if (!siteUrl) throw new Error('NEXT_PUBLIC_SITE_URL is not set');

  const order = await getReviewableOrder(db, orderId);
  if (!order) return 'not-eligible';

  const { data: optOut, error: optOutError } = await db
    .from('review_email_optouts')
    .select('email')
    .eq('email', order.email)
    .maybeSingle();
  if (optOutError) throw optOutError;
  if (optOut) return 'opted-out';

  const reviewed = await getOwnReviews(db, order.email, order.products.map((p) => p.id));
  const unreviewed = order.products.filter((p) => !reviewed[p.id]);
  if (unreviewed.length === 0) return 'already-reviewed';

  const link = `${siteUrl}/review/${createReviewToken(order.id)}`;
  const result = await EmailService.sendReviewRequest(
    order.email,
    order.customerName,
    unreviewed.map((p) => p.title),
    link,
    `${link}?unsubscribe=1`
  );
  return result.success ? 'sent' : 'failed';
}

/** Daily job: ask buyers whose orders shipped REQUEST_DELAY_DAYS ago. */
export async function sendDueReviewRequests(db: SupabaseClient, limit = 50) {
  const tally = { sent: 0, skipped: 0, failed: 0 };

  const settings = await getReviewSettings(db);
  const { data: store } = await db.from('store_settings').select('site_visibility').limit(1).maybeSingle();
  // Review links would only hit the placeholder page while the store is hidden.
  if (!settings.reviewsEnabled || store?.site_visibility === 'coming-soon') return tally;

  const day = 86_400_000;
  const { data: due, error } = await db
    .from('orders')
    .select('id')
    .is('review_request_sent_at', null)
    .eq('fulfillment_status', 'fulfilled')
    .in('payment_status', ['paid', 'partially_refunded'])
    .lte('fulfilled_at', new Date(Date.now() - REQUEST_DELAY_DAYS * day).toISOString())
    .gte('fulfilled_at', new Date(Date.now() - 60 * day).toISOString())
    .order('fulfilled_at')
    .limit(limit);
  if (error) throw error;

  for (const { id } of due ?? []) {
    // Claim first, so an overlapping run can't email the same buyer twice.
    const { data: claimed, error: claimError } = await db
      .from('orders')
      .update({ review_request_sent_at: new Date().toISOString() })
      .eq('id', id)
      .is('review_request_sent_at', null)
      .select('id');
    if (claimError) throw claimError;
    if (!claimed?.length) continue;

    let result: RequestResult;
    try {
      result = await sendReviewRequestForOrder(db, id);
    } catch (e) {
      console.error(`Review request for order ${id} failed:`, e);
      result = 'failed';
    }

    if (result === 'failed') {
      tally.failed++;
      await db.from('orders').update({ review_request_sent_at: null }).eq('id', id);
    } else if (result === 'sent') {
      tally.sent++;
      await new Promise((resolve) => setTimeout(resolve, 600)); // Resend allows 2 requests a second
    } else {
      tally.skipped++;
    }
  }
  return tally;
}
