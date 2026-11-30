-- Migration 010: let the User Side app role record payments and request photos (P1, marn 2026-12-01).
-- TEST DB ONLY ("Mang Juan User Side Testing"). Run after 009. Safe to run twice.
--
-- Main already has both tables and grants user_side on them, but row level security has no policy
-- for user_side, so every read comes back empty and every write is refused (like 008).
-- 1. usr_payments: the Manong marks a finished job paid; the resident sees Paid or Unpaid.
--    A paid non-cash payment makes the admin side's trigger create a disbursement for the Manong.
-- 2. aide_booking_attachments: up to 3 photos the resident adds to a request (U04). file_url holds
--    the object's path in the private chat-images bucket; the apps get short-lived signed links.
-- Not applied to main: main's owner and Team 2 must agree (ICM open item 43).
DROP POLICY IF EXISTS user_side_all ON public.usr_payments;
CREATE POLICY user_side_all ON public.usr_payments
  AS PERMISSIVE FOR ALL TO user_side USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS user_side_all ON public.aide_booking_attachments;
CREATE POLICY user_side_all ON public.aide_booking_attachments
  AS PERMISSIVE FOR ALL TO user_side USING (true) WITH CHECK (true);
