// Signed review links: "<orderId>.<expiry>.<signature>". Holding one proves the
// bearer was given access to review that order. Server-only (needs the secret).
// No "@/" imports, so scripts/reviews.test.mjs can load it directly.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const EMAIL_LINK_DAYS = 90;

function sign(payload: string, secret: string) {
  return createHmac('sha256', secret).update(`review:${payload}`).digest('base64url');
}

function requireSecret(secret: string | undefined): string {
  if (!secret || secret.length < 16) {
    throw new Error('REVIEW_LINK_SECRET is missing or shorter than 16 characters');
  }
  return secret;
}

export function createReviewToken(
  orderId: string,
  days: number = EMAIL_LINK_DAYS,
  secret: string | undefined = process.env.REVIEW_LINK_SECRET,
  now: number = Date.now()
): string {
  const expires = Math.floor(now / 1000) + Math.round(days * 86400);
  const payload = `${orderId}.${expires}`;
  return `${payload}.${sign(payload, requireSecret(secret))}`;
}

/** The order id, or null if the token is malformed, tampered with or expired. */
export function readReviewToken(
  token: string,
  secret: string | undefined = process.env.REVIEW_LINK_SECRET,
  now: number = Date.now()
): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [orderId, expires, signature] = parts;

  const expected = Buffer.from(sign(`${orderId}.${expires}`, requireSecret(secret)));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;

  if (!(Number(expires) * 1000 > now)) return null;
  return orderId;
}
