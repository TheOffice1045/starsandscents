import { NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/admin';
import { sendDueReviewRequests } from '@/lib/reviews-server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Run daily by Vercel Cron (vercel.json), which sends CRON_SECRET as a bearer token.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    return NextResponse.json(await sendDueReviewRequests(createServiceClient()));
  } catch (error) {
    console.error('Review request job failed:', error);
    return NextResponse.json({ error: 'Job failed' }, { status: 500 });
  }
}
