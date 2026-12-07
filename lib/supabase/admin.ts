import { createClient as createSupabaseClient } from '@supabase/supabase-js';

/**
 * Service-role client (bypasses RLS). Server-only: never import this from a
 * client component, and only use it after the caller has been authorised
 * (e.g. via requireAdmin).
 */
export function createServiceClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: { persistSession: false },
      // Next.js caches fetch() on the server by default, which would serve
      // stale rows (e.g. a customer's opt-out going unnoticed).
      global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) },
    }
  );
}
