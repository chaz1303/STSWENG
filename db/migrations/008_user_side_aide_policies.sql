-- Migration 008: let the User Side app role read and write which services each Manong offers and
-- which condos he is accredited at. Requested by marn on 2026-11-30.
-- TEST DB ONLY ("Mang Juan User Side Testing"). Main grants user_side these tables, but row level
-- security has no policy for user_side, so every read comes back empty and every write is refused.
-- Without them no Manong appears to offer any service. Not applied to main: Team 2 owns these tables.
-- Safe to run twice.
DROP POLICY IF EXISTS user_side_all ON public.aide_aides_service_categories;
CREATE POLICY user_side_all ON public.aide_aides_service_categories
  AS PERMISSIVE FOR ALL TO user_side USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS user_side_all ON public.aide_condominium_accreditations;
CREATE POLICY user_side_all ON public.aide_condominium_accreditations
  AS PERMISSIVE FOR ALL TO user_side USING (true) WITH CHECK (true);
