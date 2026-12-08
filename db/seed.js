// Creates or updates the demo residents, each with a saved unit at the accredited condo, so they can
// book right away, and the 12 stand-in Manongs. Run with `npm run seed` after db/schema.sql and
// migration 008.
// They share one password, DEMO_PASSWORD from .env (see .env.example), never from this file or the repo.
// The numbers are made up and marked verified, so no SMS is ever sent to them.
import { getDb } from '../src/server/db.js';
import { hashPassword, validateRegister } from '../src/services/auth.js';

const RESIDENTS = [
  { full_name: 'Bruce Wayne', email: 'bruce.wayne@example.com', mobile_number: '09170000001' },
  { full_name: 'Clark Kent', email: 'clark.kent@example.com', mobile_number: '09170000002' },
  { full_name: 'Diana Prince', email: 'diana.prince@example.com', mobile_number: '09170000003' },
  // A demo resident like the others (the old debug Google sign-in as Enzo no longer exists).
  { full_name: 'Enzo Santos', email: 'enzo.demo@example.com', mobile_number: '09175550142' },
];

// The stand-in Manongs (DC names, migration 005), each with his services, accredited at Avida.
const MANONGS = [
  ['Hal', 'Jordan', ['Plumbing', 'Electrical'], 4.9, 342],
  ['Arthur', 'Curry', ['Plumbing'], 4.8, 128],
  ['Barry', 'Allen', ['Plumbing'], 4.7, 86],
  ['Victor', 'Stone', ['Electrical'], 4.8, 154],
  ['James', 'Gordon', ['Cleaning'], 4.9, 210],
  ['Barbara', 'Gordon', ['Cleaning'], 4.8, 176],
  ['Oliver', 'Queen', ['Locks'], 4.9, 301],
  ['Selina', 'Kyle', ['Locks'], 4.6, 92],
  ['John', 'Jones', ['Repairs'], 4.7, 164],
  ['Ted', 'Kord', ['Repairs'], 4.8, 118],
  ['Wally', 'West', ['Moving'], 4.8, 240],
  ['Roy', 'Harper', ['Moving'], 4.7, 133],
];

// `node --env-file=.env db/seed.js --enzo`: only the debug account, for main (shared with Team 2),
// where the stand-in Manongs must not be added to their aide tables.
const enzoOnly = process.argv.includes('--enzo');
const db = getDb();
try {
  for (const [first, last, services, rating, jobs] of enzoOnly ? [] : MANONGS) {
    // Keyed on the name; a Manong who already exists is left as he is.
    // shortcut: main's aide_aides requires a birthdate; the stand-ins get a placeholder.
    const {
      rows: [aide],
    } = await db.query(
      `WITH found AS (SELECT id FROM aide_aides WHERE first_name = $1 AND last_name = $2),
            made AS (INSERT INTO aide_aides (first_name, last_name, birthdate, is_active, rating, jobs_count)
                     SELECT $1, $2, '1990-01-01', true, $3, $4 WHERE NOT EXISTS (SELECT 1 FROM found) RETURNING id)
       SELECT id FROM found UNION ALL SELECT id FROM made`,
      [first, last, rating, jobs],
    );
    await db.query(
      `INSERT INTO aide_aides_service_categories (aide_id, service_category_id)
       SELECT $1, service_category_id FROM aide_service_categories WHERE name = ANY($2)
       ON CONFLICT DO NOTHING`,
      [aide.id, services],
    );
    await db.query(
      `INSERT INTO aide_condominium_accreditations (aide_id, condo_building_id, accreditation_status)
       SELECT $1, condo_building_id, 'Accredited' FROM usr_condominiums WHERE name = 'Avida Towers Prime Taft'
       ON CONFLICT (aide_id, condo_building_id) DO NOTHING`,
      [aide.id],
    );
  }
  if (!enzoOnly) console.log(`Ready: ${MANONGS.length} Manongs`);

  for (const r of enzoOnly ? RESIDENTS.filter((x) => x.full_name === 'Enzo Santos') : RESIDENTS) {
    const { value, fields } = validateRegister({ ...r, password: process.env.DEMO_PASSWORD });
    if (fields) {
      console.error(`Set a valid DEMO_PASSWORD in .env first.`, fields);
      process.exit(1);
    }
    // Keyed on the mobile number, so running it again resets the password instead of failing.
    const {
      rows: [{ resident_id }],
    } = await db.query(
      `INSERT INTO usr_residents (email, mobile_number, password_hash, full_name, username, is_verified_email, is_verified_number)
       VALUES ($1, $2::text, $3, $4, $2::text, true, true)
       ON CONFLICT (mobile_number) DO UPDATE
         SET email = EXCLUDED.email, password_hash = EXCLUDED.password_hash, full_name = EXCLUDED.full_name,
             is_verified_email = true, is_verified_number = true
       RETURNING resident_id`,
      [value.email, value.mobile_number, await hashPassword(value.password), value.full_name],
    );
    // One default unit, only if they have none yet.
    await db.query(
      `INSERT INTO usr_resident_addresses (resident_id, condo_building_id, tower, unit_number, is_default)
       SELECT $1, condo_building_id, 'Tower 1', $2, true FROM usr_condominiums
       WHERE name = 'Avida Towers Prime Taft'
         AND NOT EXISTS (SELECT 1 FROM usr_resident_addresses WHERE resident_id = $1 AND NOT is_archived)`,
      [resident_id, `${10 + RESIDENTS.indexOf(r)}B`],
    );
    console.log(`Ready: ${value.full_name}, ${value.mobile_number}`);
  }
} finally {
  await db.end();
}
