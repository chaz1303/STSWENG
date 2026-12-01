-- Migration 013: MAIN ONLY ("mangjuan-dev"). What the mock aide needs to stand in for Team 2's app
-- on main. Team 2 agreed to this for now (asked by marn, 2026-12-01).
--   1. aide_aides_service_categories: set which services each Manong offers (their A03).
--   2. aide_condominium_accreditations: read where each Manong is accredited, accredit a test
--      Manong at a condo, or mark one Revoked. No delete.
--   3. usr_payments: the booked Manong marks his completed job paid (one 'paid' row). Insert only;
--      011 already lets user_side read payments.
--
-- Policies for user_side only. Nothing else changes: no table, column, constraint, default,
-- trigger, view or grant, and no other team's policy. The only policies dropped are user_side's
-- own (011's user_side_read on services, which user_side_all replaces), so it is safe to run twice.
-- Run it in the Supabase SQL editor: user_side doesn't own these tables, so it can't add policies.
--
-- To undo: drop the four user_side_* policies below and run 011's user_side_read block for
-- aide_aides_service_categories again.
BEGIN;

-- 1. Manong services: read, add, change and remove.
DROP POLICY IF EXISTS user_side_read ON public.aide_aides_service_categories;
DROP POLICY IF EXISTS user_side_all ON public.aide_aides_service_categories;
CREATE POLICY user_side_all ON public.aide_aides_service_categories
  AS PERMISSIVE FOR ALL TO user_side USING (true) WITH CHECK (true);

-- 2. Accreditations: read, add and update (INSERT ... ON CONFLICT DO UPDATE needs all three).
DROP POLICY IF EXISTS user_side_read ON public.aide_condominium_accreditations;
CREATE POLICY user_side_read ON public.aide_condominium_accreditations
  AS PERMISSIVE FOR SELECT TO user_side USING (true);
DROP POLICY IF EXISTS user_side_add ON public.aide_condominium_accreditations;
CREATE POLICY user_side_add ON public.aide_condominium_accreditations
  AS PERMISSIVE FOR INSERT TO user_side WITH CHECK (true);
DROP POLICY IF EXISTS user_side_update ON public.aide_condominium_accreditations;
CREATE POLICY user_side_update ON public.aide_condominium_accreditations
  AS PERMISSIVE FOR UPDATE TO user_side USING (true) WITH CHECK (true);

-- 3. Payments: only a 'paid' row, only for a completed booking that has a Manong.
DROP POLICY IF EXISTS user_side_add_paid ON public.usr_payments;
CREATE POLICY user_side_add_paid ON public.usr_payments
  AS PERMISSIVE FOR INSERT TO user_side
  WITH CHECK (payment_status = 'paid' AND EXISTS (
    SELECT 1 FROM public.usr_bookings b
    WHERE b.booking_id = usr_payments.booking_id AND b.resident_id = usr_payments.resident_id
      AND b.status = 'Completed' AND b.aide_id IS NOT NULL));

COMMIT;
