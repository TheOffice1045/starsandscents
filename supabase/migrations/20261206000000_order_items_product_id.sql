-- The live order_items table is missing two columns that checkout, manual
-- orders and order editing all write (the CREATE TABLE in 20231101000000 never
-- ran against it). Without them those inserts fail, so orders are saved with no
-- line items and stock isn't reduced. Verified buyer reviews need product_id.
-- No foreign key, as in the original definition: deleting a product must not be
-- blocked by old orders. Safe to re-run, and safe to apply on its own.
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS product_id uuid;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS options jsonb;

CREATE INDEX IF NOT EXISTS order_items_product_id_idx ON public.order_items (product_id);

NOTIFY pgrst, 'reload schema';
