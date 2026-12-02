-- Migration 015: MAIN ("mangjuan-dev") and the test project. Open items 48 and 52, agreed 2026-12-02
-- (marn with Team 2) as optional columns. Both are nullable, so nothing that reads or writes
-- usr_bookings today has to change.
--   preferred_aide_id: "Book this again" names the Manong from before (U19). The request still goes to
--     every Manong nearby; Team 2's app may show it to him first.
--   rating_skipped_at: the resident tapped "Skip for now" on the order summary (U16, U17), so every
--     device stops asking for the rating.
--
-- user_side owns usr_bookings, so the app's role can run it. Safe to run twice.
-- To undo: ALTER TABLE public.usr_bookings DROP COLUMN preferred_aide_id, DROP COLUMN rating_skipped_at;
ALTER TABLE public.usr_bookings
  ADD COLUMN IF NOT EXISTS preferred_aide_id uuid REFERENCES public.aide_aides (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS rating_skipped_at timestamptz;
