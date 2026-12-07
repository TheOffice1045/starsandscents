// Run: node --experimental-strip-types --test scripts/reviews.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createReviewToken, readReviewToken } from '../lib/review-token.ts';
import { isOrderReviewable, publicName, validateReview, sniffImage } from '../lib/review-rules.ts';

const SECRET = 'test-secret-that-is-long-enough';
const ORDER = '6f1c2a3e-1111-4222-8333-944445555666';
const NOW = Date.UTC(2026, 0, 1);
const DAY = 86_400_000;
const settings = { reviewsEnabled: true, starRatingsEnabled: true, starRatingsRequired: true };

test('token round-trips and expires', () => {
  const token = createReviewToken(ORDER, 90, SECRET, NOW);
  assert.equal(readReviewToken(token, SECRET, NOW + 89 * DAY), ORDER);
  assert.equal(readReviewToken(token, SECRET, NOW + 91 * DAY), null);
});

test('tampered, foreign and malformed tokens are refused', () => {
  const token = createReviewToken(ORDER, 90, SECRET, NOW);
  const [id, expires, sig] = token.split('.');
  assert.equal(readReviewToken(`${id.replace('6', '7')}.${expires}.${sig}`, SECRET, NOW), null);
  assert.equal(readReviewToken(`${id}.${Number(expires) + 999999}.${sig}`, SECRET, NOW), null);
  assert.equal(readReviewToken(token, 'a-different-secret-entirely', NOW), null);
  assert.equal(readReviewToken('nonsense', SECRET, NOW), null);
});

test('a missing secret is an error, never an unsigned token', () => {
  assert.throws(() => createReviewToken(ORDER, 90, '', NOW));
});

test('only paid, shipped, live orders can be reviewed', () => {
  const ok = { payment_status: 'paid', fulfillment_status: 'fulfilled', status: 'paid' };
  assert.ok(isOrderReviewable(ok));
  assert.ok(isOrderReviewable({ ...ok, payment_status: 'partially_refunded' }));
  assert.ok(!isOrderReviewable({ ...ok, payment_status: 'refunded' }));
  assert.ok(!isOrderReviewable({ ...ok, payment_status: 'pending' }));
  assert.ok(!isOrderReviewable({ ...ok, fulfillment_status: 'unfulfilled' }));
  assert.ok(!isOrderReviewable({ ...ok, status: 'cancelled' }));
});

test('public name never exposes a full surname', () => {
  assert.equal(publicName('  Mary Jane   watson '), 'Mary W.');
  assert.equal(publicName('Cher'), 'Cher');
  assert.equal(publicName(null), '');
});

test('review validation', () => {
  const good = { name: 'Mary W.', rating: '5', title: '', body: 'Lovely scent' };
  assert.deepEqual(validateReview(good, settings).value, { name: 'Mary W.', rating: 5, title: null, body: 'Lovely scent' });
  for (const bad of [
    { ...good, rating: '' },
    { ...good, rating: '6' },
    { ...good, rating: '2.5' },
    { ...good, body: '   ' },
    { ...good, name: 'a@b.com' },
    { ...good, body: 'x'.repeat(2001) },
  ]) {
    assert.equal(validateReview(bad, settings).ok, false);
  }
  const noStars = { ...settings, starRatingsEnabled: false };
  assert.equal(validateReview(good, noStars).value.rating, null);
});

test('images are identified by content, not by claimed type', () => {
  assert.equal(sniffImage(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0])).ext, 'jpg');
  assert.equal(sniffImage(new TextEncoder().encode('<svg onload=alert(1)>')), null);
});
