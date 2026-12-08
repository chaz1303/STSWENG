-- Migration 011: MAIN ONLY ("mangjuan-dev"). What the User Side app needs on the shared database once
-- Team 2's app plays the Manong (marn, 2026-12-01). Use this on main instead of 008, 009 and 010,
-- which stay on the test project: they give the mock aide full access and remove charge columns.
-- Every rule is for user_side only, so Team 2's and the admin side's access is unchanged, and no
-- table, column or view changes. Main already grants user_side these tables. Safe to run twice.
BEGIN;

-- Show a Manong's services on his card (U10). Read only.
DROP POLICY IF EXISTS user_side_read ON public.aide_aides_service_categories;
CREATE POLICY user_side_read ON public.aide_aides_service_categories
  AS PERMISSIVE FOR SELECT TO user_side USING (true);

-- Show Paid or Unpaid. Team 2's app records the payment. Read only.
DROP POLICY IF EXISTS user_side_read ON public.usr_payments;
CREATE POLICY user_side_read ON public.usr_payments
  AS PERMISSIVE FOR SELECT TO user_side USING (true);

-- Request photos (U04): the app adds them, and removes one if its upload fails. It can add and remove
-- only its own (file_url is '<booking id>/request/<file>' in chat-images), never Team 2's photos.
DROP POLICY IF EXISTS user_side_read ON public.aide_booking_attachments;
CREATE POLICY user_side_read ON public.aide_booking_attachments
  AS PERMISSIVE FOR SELECT TO user_side USING (true);
DROP POLICY IF EXISTS user_side_add_request_photos ON public.aide_booking_attachments;
CREATE POLICY user_side_add_request_photos ON public.aide_booking_attachments
  AS PERMISSIVE FOR INSERT TO user_side WITH CHECK (file_url LIKE '%/request/%');
DROP POLICY IF EXISTS user_side_remove_request_photos ON public.aide_booking_attachments;
CREATE POLICY user_side_remove_request_photos ON public.aide_booking_attachments
  AS PERMISSIVE FOR DELETE TO user_side USING (file_url LIKE '%/request/%');

-- Private folder for chat and request photos. The server uses the project's secret key and hands out
-- signed links, so it needs no storage rules. Same as 009's. Skipped where Supabase Storage isn't set up
-- (a bare Postgres, like CI's): every Supabase project has storage.buckets.
DO $bucket$ BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('chat-images', 'chat-images', false, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp'])
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $bucket$;

COMMIT;
