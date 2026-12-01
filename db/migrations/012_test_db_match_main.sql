-- Migration 012: bring the test DB back in line with main as of 2026-12-01 (marn).
-- TEST DB ONLY ("Mang Juan User Side Testing"). Run after 010. Safe to run twice.
--
-- Main changed after our schema dump: Team 2 added the Manong's work report (A14) and put extra
-- charges back as 'approved' or 'void' (no resident approval; a mistake is voided, not deleted).
-- Migration 009 had dropped the status column here, so the app and the mock aide now need it back.
--   usr_bookings.report         what the Manong did; required once the job reaches Billing
--   usr_booking_charges.status  'approved' (default) or 'void'; totals count approved ones only
-- Every column, check and the view match main exactly. user_side owns these tables on the test DB.
BEGIN;

ALTER TABLE public.usr_bookings ADD COLUMN IF NOT EXISTS report text;
-- Jobs billed before this had no report; main's check would refuse them, so they get a note.
UPDATE public.usr_bookings SET report = 'Recorded before work reports were required.'
WHERE status IN ('Billing', 'Completed') AND length(btrim(coalesce(report, ''))) = 0;
ALTER TABLE public.usr_bookings DROP CONSTRAINT IF EXISTS usr_bookings_report_len_check;
ALTER TABLE public.usr_bookings ADD CONSTRAINT usr_bookings_report_len_check
  CHECK (((report IS NULL) OR (length(report) <= 500)));
ALTER TABLE public.usr_bookings DROP CONSTRAINT IF EXISTS usr_bookings_report_required_check;
ALTER TABLE public.usr_bookings ADD CONSTRAINT usr_bookings_report_required_check
  CHECK (((status <> ALL (ARRAY['Billing'::text, 'Completed'::text])) OR (length(btrim(COALESCE(report, ''::text))) > 0)));

ALTER TABLE public.usr_booking_charges ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'approved'::text;
ALTER TABLE public.usr_booking_charges DROP CONSTRAINT IF EXISTS usr_booking_charges_status_check;
ALTER TABLE public.usr_booking_charges ADD CONSTRAINT usr_booking_charges_status_check
  CHECK ((status = ANY (ARRAY['approved'::text, 'void'::text])));

-- Same as main's: charges_total counts approved charges only.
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
          WHERE ((x.booking_id = b.booking_id) AND (x.status = 'approved'::text))) ch);

COMMIT;
