import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin-auth';
import { createClient } from '@/lib/supabase/server';
import { createServiceClient } from '@/lib/supabase/admin';
import { REVIEW_LIMITS } from '@/lib/review-rules';

// Writes use the signed-in admin's client, so RLS applies and the activity log
// records who did it.

// Publish / reject a review, or set the store's public reply.
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const changes: Record<string, unknown> = {};

  if (body?.status !== undefined) {
    if (!['pending', 'approved', 'rejected'].includes(body.status)) {
      return NextResponse.json({ error: 'Unknown status' }, { status: 400 });
    }
    changes.status = body.status;
  }
  if (body?.reply !== undefined) {
    const reply = typeof body.reply === 'string' ? body.reply.trim() : '';
    if (reply.length > REVIEW_LIMITS.reply) {
      return NextResponse.json({ error: 'The reply is too long' }, { status: 400 });
    }
    changes.reply = reply || null;
    changes.replied_at = reply ? new Date().toISOString() : null;
  }
  if (Object.keys(changes).length === 0) {
    return NextResponse.json({ error: 'Nothing to change' }, { status: 400 });
  }

  const { data, error } = await createClient().from('reviews').update(changes).eq('id', params.id).select('id');
  if (error) {
    console.error('Failed to update review:', error);
    return NextResponse.json({ error: 'Failed to update review' }, { status: 500 });
  }
  if (!data?.length) return NextResponse.json({ error: 'Review not found' }, { status: 404 });

  return NextResponse.json({ success: true, replied_at: changes.replied_at });
}

export async function DELETE(_request: Request, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { data, error } = await createClient().from('reviews').delete().eq('id', params.id).select('photos');
  if (error) {
    console.error('Failed to delete review:', error);
    return NextResponse.json({ error: 'Failed to delete review' }, { status: 500 });
  }
  if (!data?.length) return NextResponse.json({ error: 'Review not found' }, { status: 404 });

  if (data[0].photos?.length) {
    const { error: removeError } = await createServiceClient().storage.from('review-photos').remove(data[0].photos);
    if (removeError) console.error('Review deleted, but its photos were not:', removeError);
  }
  return NextResponse.json({ success: true });
}
