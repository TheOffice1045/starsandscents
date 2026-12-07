import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/admin';
import { notifyAdmins } from '@/lib/notifications-server';
import { readReviewToken } from '@/lib/review-token';
import { getReviewableOrder, getReviewSettings, listPublicReviews } from '@/lib/reviews-server';
import { MAX_PHOTO_BYTES, MAX_PHOTOS, sniffImage, validateReview } from '@/lib/review-rules';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

// Published reviews of one product.
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const productId = params.get('productId') ?? '';
  const page = Math.max(0, Math.min(1000, Number.parseInt(params.get('page') ?? '0', 10) || 0));
  if (!UUID.test(productId)) return fail('Unknown product');

  try {
    const db = createServiceClient();
    const settings = await getReviewSettings(db);
    if (!settings.reviewsEnabled) return NextResponse.json({ settings, reviews: [], total: 0 });
    return NextResponse.json({ settings, ...(await listPublicReviews(db, productId, page)) });
  } catch (error) {
    console.error('Failed to list reviews:', error);
    return fail('Could not load reviews.', 500);
  }
}

// Create or edit a review. The signed token is the proof of purchase.
export async function POST(request: Request) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail('Invalid request');
  }

  try {
    const orderId = readReviewToken(String(form.get('token') ?? ''));
    if (!orderId) return fail('This review link has expired or is not valid.', 403);

    const db = createServiceClient();
    const settings = await getReviewSettings(db);
    if (!settings.reviewsEnabled) return fail('Reviews are not open right now.', 403);

    const order = await getReviewableOrder(db, orderId);
    const productId = String(form.get('productId') ?? '');
    const product = order?.products.find((p) => p.id === productId);
    if (!order || !product) return fail('This order cannot be used to review that product.', 403);

    const checked = validateReview(
      { name: form.get('name'), rating: form.get('rating'), title: form.get('title'), body: form.get('body') },
      settings
    );
    if (!checked.ok) return fail(checked.error);

    const files = form.getAll('photos').filter((f): f is File => typeof f !== 'string' && f.size > 0);
    if (files.length > MAX_PHOTOS) return fail(`Please add at most ${MAX_PHOTOS} photos.`);

    const uploads: { path: string; bytes: Uint8Array; type: string }[] = [];
    for (const file of files) {
      if (file.size > MAX_PHOTO_BYTES) return fail('One of your photos is too large.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const image = sniffImage(bytes);
      if (!image) return fail('Photos must be JPG, PNG or WebP images.');
      uploads.push({ path: `${productId}/${randomUUID()}.${image.ext}`, bytes, type: image.type });
    }

    const { data: existing, error: existingError } = await db
      .from('reviews')
      .select('id, photos, updated_at')
      .eq('product_id', productId)
      .eq('reviewer_email', order.email)
      .maybeSingle();
    if (existingError) throw existingError;
    if (existing && Date.now() - new Date(existing.updated_at).getTime() < 30_000) {
      return fail('You just saved this review. Please wait a moment before changing it.', 429);
    }

    const stored: string[] = [];
    const bucket = db.storage.from('review-photos');
    for (const upload of uploads) {
      const { error } = await bucket.upload(upload.path, upload.bytes, { contentType: upload.type });
      if (error) {
        if (stored.length) await bucket.remove(stored);
        throw error;
      }
      stored.push(upload.path);
    }

    // New photos replace the old ones; otherwise they are kept unless removed.
    const keepOld = stored.length === 0 && form.get('removePhotos') !== 'true';
    const photos: string[] = keepOld ? existing?.photos ?? [] : stored;

    const row = {
      order_id: order.id,
      reviewer_name: checked.value.name,
      rating: checked.value.rating,
      title: checked.value.title,
      body: checked.value.body,
      photos,
      status: 'pending',
      updated_at: new Date().toISOString(),
    };
    const { error } = existing
      ? await db.from('reviews').update(row).eq('id', existing.id)
      : await db.from('reviews').insert({ ...row, product_id: productId, reviewer_email: order.email });
    if (error) {
      if (stored.length) await bucket.remove(stored);
      if (error.code === '23505') return fail('This review was already saved.', 409);
      throw error;
    }

    const replaced = (existing?.photos ?? []).filter((path: string) => !photos.includes(path));
    if (replaced.length) await bucket.remove(replaced);

    await notifyAdmins(
      db,
      'New Review',
      `${checked.value.name} ${existing ? 'edited a review of' : 'reviewed'} ${product.title}. Waiting for approval.`.slice(0, 300)
    );

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Failed to save review:', error);
    return fail('Could not save your review. Please try again.', 500);
  }
}
