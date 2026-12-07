import { NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/admin';
import { createReviewToken } from '@/lib/review-token';
import { findOrderForUser, getOwnReviews, getReviewableOrder } from '@/lib/reviews-server';
import { publicName } from '@/lib/review-rules';

export const dynamic = 'force-dynamic';

// Can the signed-in shopper review this product? If so, hand them the same kind
// of signed token the request email carries (valid for one day).
export async function GET(request: Request) {
  const productId = new URL(request.url).searchParams.get('productId') ?? '';
  const accessToken = request.headers.get('authorization')?.replace(/^Bearer /i, '');
  if (!productId || !accessToken) return NextResponse.json({ eligible: false });

  try {
    const db = createServiceClient();
    // Verified with Supabase, not just decoded.
    const { data: { user } } = await db.auth.getUser(accessToken);
    if (!user) return NextResponse.json({ eligible: false });

    const orderId = await findOrderForUser(db, user, productId);
    const order = orderId ? await getReviewableOrder(db, orderId) : null;
    if (!order || !order.products.some((p) => p.id === productId)) {
      return NextResponse.json({ eligible: false });
    }

    const own = await getOwnReviews(db, order.email, [productId]);
    return NextResponse.json({
      eligible: true,
      token: createReviewToken(order.id, 1),
      defaultName: publicName(order.customerName),
      review: own[productId] ?? null,
    });
  } catch (error) {
    console.error('Review eligibility check failed:', error);
    return NextResponse.json({ eligible: false });
  }
}
