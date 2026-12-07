import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin-auth';
import { createServiceClient } from '@/lib/supabase/admin';
import { getReviewSettings, sendReviewRequestForOrder } from '@/lib/reviews-server';

const MESSAGES = {
  'not-eligible': 'This order must be paid and fulfilled, with products that still exist.',
  'opted-out': 'This customer asked not to receive review requests.',
  'already-reviewed': 'This customer has already reviewed everything on the order.',
  failed: 'The email could not be sent.',
};

// "Send review request" on the admin order page.
export async function POST(_request: Request, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const db = createServiceClient();
    if (!(await getReviewSettings(db)).reviewsEnabled) {
      return NextResponse.json({ error: 'Turn reviews on in Settings first.' }, { status: 400 });
    }

    const result = await sendReviewRequestForOrder(db, params.id);
    if (result !== 'sent') {
      return NextResponse.json({ error: MESSAGES[result] }, { status: result === 'failed' ? 502 : 400 });
    }

    await db.from('orders').update({ review_request_sent_at: new Date().toISOString() }).eq('id', params.id);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Manual review request failed:', error);
    return NextResponse.json({ error: 'Could not send the review request.' }, { status: 500 });
  }
}
