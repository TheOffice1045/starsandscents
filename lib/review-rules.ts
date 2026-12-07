// Review rules shared by the API, the forms and the tests. No imports, so it is
// safe in client components and loadable by scripts/reviews.test.mjs.

export const REVIEW_LIMITS = { name: 60, title: 120, body: 2000, reply: 2000 };
export const MAX_PHOTOS = 3;
export const MAX_PHOTO_BYTES = 1_400_000; // three of these stay under Vercel's 4.5 MB request limit
export const REVIEWS_PAGE_SIZE = 10;
export const REQUEST_DELAY_DAYS = 7;

export interface ReviewSettings {
  reviewsEnabled: boolean;
  starRatingsEnabled: boolean;
  starRatingsRequired: boolean;
}

/** What the public sees: no email, no order. */
export interface PublicReview {
  id: string;
  name: string;
  rating: number | null;
  title: string | null;
  body: string;
  photos: string[];
  reply: string | null;
  createdAt: string;
}

export interface OwnReview {
  name: string;
  rating: number | null;
  title: string | null;
  body: string;
  photos: string[];
  status: 'pending' | 'approved' | 'rejected';
}

/** A paid, shipped order that was not cancelled or fully refunded. */
export function isOrderReviewable(order: {
  payment_status?: string | null;
  fulfillment_status?: string | null;
  status?: string | null;
}): boolean {
  return (
    ['paid', 'partially_refunded'].includes(order.payment_status ?? '') &&
    order.fulfillment_status === 'fulfilled' &&
    order.status !== 'cancelled'
  );
}

/** "Mary Jane Watson" -> "Mary W." */
export function publicName(fullName: string | null | undefined): string {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  const first = parts[0].slice(0, REVIEW_LIMITS.name - 3);
  return parts.length === 1 ? first : `${first} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

export type ReviewInput = { name: string; rating: number | null; title: string | null; body: string };

export function validateReview(
  raw: { name?: unknown; rating?: unknown; title?: unknown; body?: unknown },
  settings: ReviewSettings
): { ok: true; value: ReviewInput } | { ok: false; error: string } {
  const text = (v: unknown) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim() : '');
  const name = text(raw.name);
  const title = text(raw.title);
  const body = text(raw.body);

  if (!name) return { ok: false, error: 'Please enter the name to show with your review.' };
  if (name.includes('@')) return { ok: false, error: 'Please use a name, not an email address.' };
  if (!body) return { ok: false, error: 'Please write a few words about the product.' };
  if (name.length > REVIEW_LIMITS.name || title.length > REVIEW_LIMITS.title || body.length > REVIEW_LIMITS.body) {
    return { ok: false, error: 'Your review is too long.' };
  }

  let rating: number | null = null;
  if (settings.starRatingsEnabled && raw.rating !== undefined && raw.rating !== null && raw.rating !== '' && raw.rating !== '0') {
    rating = Number(raw.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return { ok: false, error: 'Please choose between 1 and 5 stars.' };
    }
  }
  if (settings.starRatingsEnabled && settings.starRatingsRequired && rating === null) {
    return { ok: false, error: 'Please choose a star rating.' };
  }

  return { ok: true, value: { name, rating, title: title || null, body } };
}

/** The real image type from the file's first bytes, whatever the upload claims to be. */
export function sniffImage(bytes: Uint8Array): { ext: string; type: string } | null {
  const at = (offset: number, signature: number[]) => signature.every((b, i) => bytes[offset + i] === b);
  if (at(0, [0xff, 0xd8, 0xff])) return { ext: 'jpg', type: 'image/jpeg' };
  if (at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { ext: 'png', type: 'image/png' };
  if (at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50])) return { ext: 'webp', type: 'image/webp' };
  return null;
}

export function reviewPhotoUrl(path: string): string {
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/review-photos/${path}`;
}
