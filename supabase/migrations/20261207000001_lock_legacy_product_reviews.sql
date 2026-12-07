-- Apply AFTER the new review system is deployed: the old storefront code still
-- reads product_reviews. The table and its rows are kept; only the public and
-- signed-in access is removed (its policies were never recorded in this repo).
DO $$
BEGIN
  IF to_regclass('public.product_reviews') IS NOT NULL THEN
    ALTER TABLE public.product_reviews ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.product_reviews FROM anon, authenticated;
  END IF;
END $$;
