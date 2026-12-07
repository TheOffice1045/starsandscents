import { NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/admin';
import { readReviewToken } from '@/lib/review-token';

// Stop review request emails. A POST behind a button, so mail scanners that
// open links can't unsubscribe anyone.
export async function POST(request: Request) {
  try {
    const { token } = await request.json();
    const orderId = readReviewToken(String(token ?? ''));
    if (!orderId) return NextResponse.json({ error: 'This link has expired or is not valid.' }, { status: 403 });

    const db = createServiceClient();
    const { data: order, error } = await db.from('orders').select('customer_email').eq('id', orderId).maybeSingle();
    if (error) throw error;
    if (order?.customer_email) {
      const { error: saveError } = await db
        .from('review_email_optouts')
        .upsert({ email: order.customer_email.trim().toLowerCase() });
      if (saveError) throw saveError;
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Review unsubscribe failed:', error);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
