"use client";

import { useEffect, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";

export interface RatingStat {
  average: number;
  count: number;
}

/**
 * Star averages for a list of products, in one query. Returns nothing when
 * reviews or stars are switched off, or on any error: stars are decoration and
 * must never break a product list.
 */
export function useRatingStats(productIds: string[]): Record<string, RatingStat> {
  const [stats, setStats] = useState<Record<string, RatingStat>>({});
  const key = productIds.join(",");

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const supabase = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);

    (async () => {
      const { data: settings } = await supabase
        .from("store_settings")
        .select("reviews_enabled, star_ratings_enabled")
        .limit(1)
        .maybeSingle();
      if (!settings?.reviews_enabled || !settings.star_ratings_enabled) return;

      const { data } = await supabase
        .from("product_rating_stats")
        .select("product_id, average, rating_count")
        .in("product_id", key.split(","));
      if (cancelled || !data) return;

      setStats(
        Object.fromEntries(
          data
            .filter((row) => row.rating_count > 0)
            .map((row) => [row.product_id, { average: Number(row.average), count: row.rating_count }])
        )
      );
    })();

    return () => {
      cancelled = true;
    };
  }, [key]);

  return stats;
}
