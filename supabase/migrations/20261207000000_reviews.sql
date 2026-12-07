-- Verified-buyer product reviews. Customers never query these tables: the
-- storefront reads and writes through /api/reviews (service role), and store
-- admins moderate on /indoorme/reviews. Safe to re-run.

CREATE TABLE IF NOT EXISTS public.reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  reviewer_email text NOT NULL CHECK (reviewer_email = lower(reviewer_email)),
  reviewer_name text NOT NULL CHECK (char_length(reviewer_name) BETWEEN 1 AND 60),
  rating smallint CHECK (rating BETWEEN 1 AND 5),          -- NULL when star ratings are off or optional
  title text CHECK (char_length(title) <= 120),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  photos text[] NOT NULL DEFAULT '{}' CHECK (cardinality(photos) <= 3),  -- paths in the review-photos bucket
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reply text CHECK (char_length(reply) <= 2000),
  replied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, reviewer_email)
);

CREATE INDEX IF NOT EXISTS reviews_status_created_idx ON public.reviews (status, created_at DESC);
CREATE INDEX IF NOT EXISTS reviews_product_status_idx ON public.reviews (product_id, status, created_at DESC);

ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.reviews FROM anon;

DROP POLICY IF EXISTS "Admins manage reviews" ON public.reviews;
CREATE POLICY "Admins manage reviews"
  ON public.reviews FOR ALL
  TO authenticated
  USING (public.is_store_admin())
  WITH CHECK (public.is_store_admin());

DROP TRIGGER IF EXISTS log_admin_activity ON public.reviews;
CREATE TRIGGER log_admin_activity
  AFTER UPDATE OR DELETE ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION public.log_admin_activity();

-- ---------------------------------------------------------------------------
-- Per-product totals of approved reviews, for stars on product cards. Kept in
-- its own table so approving a review never fires the product/bundle triggers.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_rating_stats (
  product_id uuid PRIMARY KEY REFERENCES public.products(id) ON DELETE CASCADE,
  average numeric(3,2),
  rating_count integer NOT NULL DEFAULT 0,
  review_count integer NOT NULL DEFAULT 0
);

ALTER TABLE public.product_rating_stats ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone reads rating stats" ON public.product_rating_stats;
CREATE POLICY "Anyone reads rating stats"
  ON public.product_rating_stats FOR SELECT
  USING (true);
-- No write policies: only the trigger below writes.

CREATE OR REPLACE FUNCTION public.refresh_product_rating_stats(p_product_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Serialise refreshes for one product so concurrent approvals can't lose a count.
  PERFORM pg_advisory_xact_lock(hashtext(p_product_id::text));

  DELETE FROM product_rating_stats WHERE product_id = p_product_id;

  INSERT INTO product_rating_stats (product_id, average, rating_count, review_count)
  SELECT r.product_id, round(avg(r.rating), 2), count(r.rating), count(*)
    FROM reviews r
   WHERE r.product_id = p_product_id
     AND r.status = 'approved'
     AND EXISTS (SELECT 1 FROM products p WHERE p.id = p_product_id)
   GROUP BY r.product_id;
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_product_rating_stats(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.reviews_refresh_stats()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    PERFORM public.refresh_product_rating_stats(OLD.product_id);
  END IF;
  IF TG_OP <> 'DELETE' THEN
    PERFORM public.refresh_product_rating_stats(NEW.product_id);
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.reviews_refresh_stats() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS reviews_refresh_stats ON public.reviews;
CREATE TRIGGER reviews_refresh_stats
  AFTER INSERT OR UPDATE OR DELETE ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION public.reviews_refresh_stats();

-- ---------------------------------------------------------------------------
-- Review request emails
-- ---------------------------------------------------------------------------
-- fulfilled_at is deliberately not backfilled, so customers with old orders
-- aren't emailed when this goes live.
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS fulfilled_at timestamptz;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS review_request_sent_at timestamptz;

CREATE OR REPLACE FUNCTION public.set_order_fulfilled_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.fulfillment_status IS DISTINCT FROM 'fulfilled' THEN
    NEW.fulfilled_at := NULL;
  ELSIF TG_OP = 'INSERT' THEN
    NEW.fulfilled_at := COALESCE(NEW.fulfilled_at, now());
  ELSIF OLD.fulfillment_status IS DISTINCT FROM 'fulfilled' THEN
    NEW.fulfilled_at := now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_order_fulfilled_at ON public.orders;
CREATE TRIGGER set_order_fulfilled_at
  BEFORE INSERT OR UPDATE OF fulfillment_status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.set_order_fulfilled_at();

CREATE TABLE IF NOT EXISTS public.review_email_optouts (
  email text PRIMARY KEY CHECK (email = lower(email)),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- RLS on with no policies: service role only.
ALTER TABLE public.review_email_optouts ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Customer photos. Public read; uploads only through /api/reviews (service role).
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('review-photos', 'review-photos', true, 2097152,
        ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE
  SET public = true,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;
