-- Migration 009: billing after the job, no resident approval of extra charges, photos in chat.
-- Agreed between the two teams' PMs; requested by marn on 2026-11-30.
-- TEST DB ONLY ("Mang Juan User Side Testing"). Touches only usr_ tables (and one storage bucket).
-- Run after 008. Safe to run twice.
--
-- 1. Extra charges: the Manong logs them during Billing and clicks finish; the resident no longer
--    approves them, so usr_booking_charges.status goes. aide_id goes too: the booking already says
--    who the Manong is. The view counts every charge, and the aide-side policies check the booking.
-- 2. Billing (In Progress -> Billing -> Completed) is already allowed by usr_bookings_status_check.
-- 3. Chat photos: usr_booking_messages already has message_type 'IMAGE' and attachment_url. The
--    files go in the private bucket chat-images; attachment_url holds the object's path in it, and
--    the server hands out short-lived signed links.
BEGIN;

CREATE OR REPLACE VIEW public.usr_bookings_v AS  SELECT b.booking_id,
    b.resident_id,
    b.service_type,
    b.booking_type,
    b.status,
    b.scheduled_for,
    b.description,
    b.price_offer,
    b.created_at,
    b.updated_at,
    b.symptoms,
    b.base_price,
    b.aide_id,
    b.agreed_price,
    b.eta_minutes,
    b.payment_method,
    b.cancel_reason,
    b.resident_address_id,
    b.service_category_id,
    a.condo_building_id,
    c.name AS condo_name,
    concat_ws(', '::text, NULLIF((a.tower)::text, ''::text), NULLIF((a.floor)::text, ''::text), a.unit_number) AS unit_label,
    ch.charges_total,
    (b.agreed_price + ch.charges_total) AS total_amount,
    ( SELECT max(h.changed_at) AS max
           FROM usr_booking_status_history h
          WHERE ((h.booking_id = b.booking_id) AND (h.to_status = 'In Progress'::text))) AS started_at,
    ( SELECT max(h.changed_at) AS max
           FROM usr_booking_status_history h
          WHERE ((h.booking_id = b.booking_id) AND (h.to_status = 'Completed'::text))) AS completed_at
   FROM (((usr_bookings b
     JOIN usr_resident_addresses a ON ((a.resident_address_id = b.resident_address_id)))
     JOIN usr_condominiums c ON ((c.condo_building_id = a.condo_building_id)))
     CROSS JOIN LATERAL ( SELECT (COALESCE(sum(x.amount), (0)::numeric))::numeric(10,2) AS charges_total
           FROM usr_booking_charges x
          WHERE (x.booking_id = b.booking_id)) ch);

DROP POLICY IF EXISTS "Aides can delete own booking charges" ON public.usr_booking_charges;
DROP POLICY IF EXISTS "Aides can insert own booking charges" ON public.usr_booking_charges;
DROP POLICY IF EXISTS "Aides can read own booking charges" ON public.usr_booking_charges;
CREATE POLICY "Aides can delete own booking charges" ON public.usr_booking_charges AS PERMISSIVE
  FOR DELETE TO authenticated USING (EXISTS (SELECT 1 FROM public.usr_bookings b
    WHERE b.booking_id = usr_booking_charges.booking_id AND b.aide_id = auth.uid()));
CREATE POLICY "Aides can insert own booking charges" ON public.usr_booking_charges AS PERMISSIVE
  FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM public.usr_bookings b
    WHERE b.booking_id = usr_booking_charges.booking_id AND b.aide_id = auth.uid()));
CREATE POLICY "Aides can read own booking charges" ON public.usr_booking_charges AS PERMISSIVE
  FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.usr_bookings b
    WHERE b.booking_id = usr_booking_charges.booking_id AND b.aide_id = auth.uid()));

ALTER TABLE public.usr_booking_charges DROP COLUMN IF EXISTS status;
ALTER TABLE public.usr_booking_charges DROP COLUMN IF EXISTS aide_id;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('chat-images', 'chat-images', false, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

COMMIT;
