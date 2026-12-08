# Test and CI changes (MCO4 test plan, TC-17 to TC-59)

Results below are from local runs on 2026-12-08. The GitHub Actions run itself has not been observed.

## Summary of Changes

No file names in `tests/` start with `qa-plan` any more. Where dropping the prefix would clash with an existing file (`contract`, `mailer`, `offers`, `api`), the file got a descriptive name instead. Robot files use Robot Framework's convention of lowercase names with underscores, and share their keywords through a `.resource` file.

### New files

| File                                        | Covers                                                                                                                                   |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/unit/ci-pipeline.test.js`            | TC-17 to TC-24: reads `ci.yml` (and `dist/` for the bundle budget) and checks each planned CI job exists                                 |
| `tests/unit/mailer-production.test.js`      | TC-44: the mailer refuses console mode in production                                                                                     |
| `tests/unit/job-rules-boundaries.test.js`   | TC-45 to TC-49: charge, rating and availability limits, clash boundaries, image type checks                                              |
| `tests/unit/web-parity.test.js`             | TC-42, TC-43, TC-50: the web app and the server agree on password and mobile rules; booking stage helpers                                |
| `tests/integration/job-edge-cases.test.js`  | TC-25, TC-30 to TC-38: cancelling, request and chat photos, charges, mock aide key, offer races, queue, scheduled clashes, paid, reviews |
| `tests/integration/auth-edge-cases.test.js` | TC-26, TC-28, TC-29, TC-40: sessions after a password reset, Google sign-in and sign-up, reset email limit                               |
| `tests/integration/authorization.test.js`   | TC-27, TC-39: every resident route checks the caller; security headers on every kind of response                                         |
| `tests/integration/pg-store.test.js`        | TC-41: six `it.todo` placeholders for the API suites against the real Postgres store                                                     |
| `tests/e2e/app_smoke.robot`                 | TC-51 (the real resident app loads, not the placeholder) and TC-59 (Lighthouse, skipped)                                                 |
| `tests/e2e/authentication.robot`            | TC-52 (sign-up field errors, log out), TC-57 (Google sign-in), TC-58 (login lockout)                                                     |
| `tests/e2e/password_reset.robot`            | TC-53: forgot and reset password from start to finish                                                                                    |
| `tests/e2e/booking_job.robot`               | TC-54 (a full job from booking to rating) and TC-56 (cancel with a reason; no cancel after arrival)                                      |
| `tests/e2e/content_rendering.robot`         | TC-55: unit notes and chat messages render as text, never as markup                                                                      |
| `tests/e2e/resident_app.resource`           | Not a test. Shared variables and keywords for the five suites above: starts the test server, signs residents up, drives the mock aide    |
| `tests/helpers/e2e-server.js`               | Not a test. Runs the real app on the in-memory store with a fake mailer, fake photo storage and the mock aide, for the E2E suites        |
| `.github/workflows/CHANGES.md`              | This file                                                                                                                                |

### Renamed existing files (content unchanged unless noted)

| Old name                                | New name                                  | Covers                                                                             |
| --------------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------- |
| `tests/unit/qa-plan-services.test.js`   | `tests/unit/services.test.js`             | TC-01 to TC-03, TC-10, TC-13 to TC-16                                              |
| `tests/unit/qa-plan-contract.test.js`   | `tests/unit/contract-transitions.test.js` | TC-11, TC-12                                                                       |
| `tests/unit/qa-plan-reset.test.js`      | `tests/unit/forgot-password.test.js`      | TC-04. One comment updated to point at `services.test.js` instead of the old name. |
| `tests/integration/qa-plan-api.test.js` | `tests/integration/api-smoke.test.js`     | TC-05, TC-06                                                                       |
| `tests/e2e/qa-plan-ui.robot`            | `tests/e2e/placeholder_navigation.robot`  | TC-07 to TC-09 (the placeholder UI in `src/client`)                                |

### Modified existing files

| File                       | Change                                                                                       |
| -------------------------- | -------------------------------------------------------------------------------------------- |
| `.github/workflows/ci.yml` | The jobs listed in the next section. The `contract` job runs `contract-transitions.test.js`. |

## CI Workflow (`.github/workflows/ci.yml`) Changes

| Job                                    | Change                                                                                                                                                                                                                                                                                                        |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lint`                                 | Unchanged.                                                                                                                                                                                                                                                                                                    |
| `audit`                                | Added a nightly-only `npm audit --audit-level=moderate` step (`if: github.event_name == 'schedule'`).                                                                                                                                                                                                         |
| `contract`                             | **Enabled** (was a commented-out stub). Runs `tests/unit/contract.test.js` and `tests/unit/contract-transitions.test.js`; `build` now needs it. It pins our side only until Team 2 publishes their definitions.                                                                                               |
| `build`                                | Now also needs `contract`. Removed the bundle-budget TODO, since `unit` now runs that check.                                                                                                                                                                                                                  |
| `unit`                                 | Downloads the `dist` artifact so the bundle-budget test (TC-22) runs, and uploads `coverage/` as an artifact.                                                                                                                                                                                                 |
| `integration`                          | **Enabled.** Runs `npx vitest run tests/integration` on the in-memory store after `unit`. Needs no database.                                                                                                                                                                                                  |
| `integration-pg`                       | **New.** Starts a `supabase/postgres:15.20.0.006` service and loads `db/schema.sql`, then migrations 011 and 013. Skipped on `feature/**` pushes. It does not run tests against the database yet (TC-41). The Supabase image is needed because the schema uses `auth.uid()`, `auth.users` and Supabase roles. |
| `e2e`                                  | **Enabled.** Python 3.13, `pip install -r requirements.txt`, `npm run test:e2e`, and the Robot reports are always uploaded. Lighthouse is **not** added yet (TC-59).                                                                                                                                          |
| `deploy-staging` / `deploy-production` | **New.** Each calls a deploy hook, then smoke-tests `/api/health` and `/api/health/db`. Production uses `environment: production`. Both are **skipped** until `STAGING_URL` / `PRODUCTION_URL` and the `*_DEPLOY_HOOK` secrets are set, because no host is chosen.                                            |

No job is left commented out. Two items are still outstanding: Lighthouse in `e2e`, and real tests against the database in `integration-pg`.

Things that need setting up in GitHub: the repository variables and secrets above, and required reviewers on the `production` environment (the YAML alone cannot enforce approval).

## Test Execution Results

### Stages

| Stage            | Result      | Detail                                                        |
| ---------------- | ----------- | ------------------------------------------------------------- |
| `lint`           | **PASS**    | ESLint and Prettier clean.                                    |
| `build`          | **PASS**    | `dist/assets/index-*.js` 220.81 kB (69.12 kB gzip).           |
| `contract`       | **PASS**    | Both contract test files pass.                                |
| `unit`           | **FAIL**    | 122 passed, 2 failed (TC-44, TC-47).                          |
| `integration`    | **FAIL**    | 126 passed, 3 failed (TC-25, TC-26, TC-28), 6 todo (TC-41).   |
| `e2e`            | **FAIL**    | 13 passed, 2 failed (TC-57, `home.robot`), 1 skipped (TC-59). |
| `integration-pg` | **NOT RUN** | Docker is not running on the local machine.                   |
| deploy jobs      | **NOT RUN** | Repository variables and secrets are not set.                 |

On GitHub, `unit` fails first, so `integration`, `integration-pg`, `e2e` and the deploy jobs would be skipped.

### Coverage (`src/services`, threshold 70% lines in `vitest.config.js`)

| File          | Statements | Branches | Functions | Lines                    |
| ------------- | ---------- | -------- | --------- | ------------------------ |
| **All files** | 89.63%     | 84.23%   | 91.93%    | **90.39%** (meets 70%)   |
| auth.js       | 96.46%     | 93.89%   | 95.23%    | 96.87%                   |
| bookings.js   | 96.72%     | 91.02%   | 100%      | 96.15%                   |
| offers.js     | 80%        | 74.09%   | 86.66%    | 81.25% (130–157 missing) |
| units.js      | 100%       | 96.87%   | 100%      | 100%                     |

### Test cases

| TC                         | File                                        | Result                   |
| -------------------------- | ------------------------------------------- | ------------------------ |
| TC-01–03, TC-10, TC-13–16  | `tests/unit/services.test.js`               | PASS                     |
| TC-04                      | `tests/unit/forgot-password.test.js`        | PASS                     |
| TC-05, TC-06               | `tests/integration/api-smoke.test.js`       | PASS                     |
| TC-07–09                   | `tests/e2e/placeholder_navigation.robot`    | PASS                     |
| TC-11, TC-12               | `tests/unit/contract-transitions.test.js`   | PASS                     |
| TC-17–24                   | `tests/unit/ci-pipeline.test.js`            | PASS                     |
| TC-25                      | `tests/integration/job-edge-cases.test.js`  | **FAIL**                 |
| TC-26                      | `tests/integration/auth-edge-cases.test.js` | **FAIL**                 |
| TC-27                      | `tests/integration/authorization.test.js`   | PASS                     |
| TC-28                      | `tests/integration/auth-edge-cases.test.js` | **FAIL** (1 of 3 checks) |
| TC-29                      | `tests/integration/auth-edge-cases.test.js` | PASS                     |
| TC-30–38                   | `tests/integration/job-edge-cases.test.js`  | PASS                     |
| TC-39                      | `tests/integration/authorization.test.js`   | PASS                     |
| TC-40                      | `tests/integration/auth-edge-cases.test.js` | PASS                     |
| TC-41                      | `tests/integration/pg-store.test.js`        | **NOT RUN** (6 todo)     |
| TC-42, TC-43, TC-50        | `tests/unit/web-parity.test.js`             | PASS                     |
| TC-44                      | `tests/unit/mailer-production.test.js`      | **FAIL**                 |
| TC-45, TC-46, TC-48, TC-49 | `tests/unit/job-rules-boundaries.test.js`   | PASS                     |
| TC-47                      | `tests/unit/job-rules-boundaries.test.js`   | **FAIL**                 |
| TC-51                      | `tests/e2e/app_smoke.robot`                 | PASS                     |
| TC-52, TC-58               | `tests/e2e/authentication.robot`            | PASS                     |
| TC-53                      | `tests/e2e/password_reset.robot`            | PASS                     |
| TC-54, TC-56               | `tests/e2e/booking_job.robot`               | PASS                     |
| TC-55                      | `tests/e2e/content_rendering.robot`         | PASS                     |
| TC-57                      | `tests/e2e/authentication.robot`            | **FAIL** (1 of 2 checks) |
| TC-59                      | `tests/e2e/app_smoke.robot`                 | **SKIPPED**              |
| (no TC) App Loads          | `tests/e2e/home.robot`                      | **FAIL**                 |

## Failure & Skip Analysis

### Setup for reproducing

From the project root:

1. `npm ci` (Node from `.nvmrc`).
2. For the E2E items: `pip install -r requirements.txt` and Google Chrome. If `robot` is not on your PATH, use `python -m robot` (on Windows with several Pythons, e.g. `py -3.15 -m robot`).
3. `npm run build` before any Robot run.

Each command below runs only the failing test, so the failure shows on its own.

### TC-25: the resident cannot cancel after the Manong has arrived

- **Error:** `AssertionError: expected [ 200, undefined ] to deeply equal [ 409, 'CANNOT_CANCEL' ]`
- **Why:** the rules disagree; this is not a plain bug. The server follows U13 as documented in `src/services/bookings.js` ("cancel only before In Progress", agreed with Team 2), and `src/server/store.js` deliberately treats "On the way" and "Arrived" as cancellable. The web app is stricter: `src/web/js/model.js` hides the cancel button once the Manong has any aide status. TC-25 expects the web rule. The team needs to pick one rule, then update either TC-25 or the code.
- **Reproduce:** `npx vitest run tests/integration/job-edge-cases.test.js -t "TC-25"`. By hand: book a job, have the mock aide offer and the resident accept, set the aide status to `arrived` (`PATCH /api/mock-aide/bookings/:id/progress`), then send `PATCH /api/bookings/:id/cancel` with the resident's token. It returns 200 instead of 409.

### TC-26: a login token issued before a password reset stops working

- **Error:** `AssertionError: expected 200 to be 401 // Object.is equality`
- **Why:** missing feature. `requireResident` in `src/server/app.js` only checks the token's signature, expiry and purpose (`verifyToken` in `src/services/auth.js`). Login tokens carry no password stamp (only reset tokens do), so a password change cannot revoke them; they stay valid for 7 days.
- **Reproduce:** `npx vitest run tests/integration/auth-edge-cases.test.js -t "TC-26"`. By hand: log in and keep the token, reset the password through the emailed link, then call `GET /api/me` with the old token. It returns 200 instead of 401.

### TC-28: a Google email in other letter case signs in the existing resident

- **Error:** `AssertionError: expected null to be truthy`
- **Why:** bug. The Google callback in `src/server/app.js` looks the email up exactly as Google sends it. The real store compares with `WHERE email = $1`, and `usr_residents.email` is `character varying` (case-sensitive), so `JUAN@Example.com` does not match `juan@example.com` and the resident is sent to sign-up. `/api/auth/google/register` also saves the email without lowercasing it. Google usually returns lowercase emails, so the real-world impact is likely low. The other two TC-28 checks pass.
- **Reproduce:** `npx vitest run tests/integration/auth-edge-cases.test.js -t "other letter case"`. The test registers `juan@example.com`, then makes the fake Google exchange return `JUAN@Example.com`; the callback redirects to `/#google_signup=...` instead of `/#google_token=...`.

### TC-44: console mail mode is refused in production

- **Error:** `AssertionError: expected { …(1) } to be null`
- **Why:** bug (security). `mailerFromEnv` in `src/server/mailer.js` returns a console mailer whenever `MAIL_MODE=console`, without checking `NODE_ENV`. Reset links would then be printed to production logs. The file's own comment warns against this, but nothing enforces it.
- **Reproduce:** `npx vitest run tests/unit/mailer-production.test.js -t "refuses console mode"`. By hand: `node -e "import('./src/server/mailer.js').then(m => console.log(m.mailerFromEnv({ MAIL_MODE: 'console', NODE_ENV: 'production' })))"` prints a mailer object instead of `null`.

### TC-47: availability refuses times that are not HH:MM on a 24-hour clock

- **Error:** `AssertionError: 12:60: expected undefined to be defined`
- **Why:** bug. `validateAvailability` in `src/services/offers.js` checks the `\d\d:\d\d` shape and the total minutes, but not that the minutes are below 60. `12:60` (780 minutes) passes; so would `23:75`.
- **Reproduce:** `npx vitest run tests/unit/job-rules-boundaries.test.js -t "TC-47"`. By hand: `node -e "import('./src/services/offers.js').then(m => console.log(m.validateAvailability({ on_demand: true, days: [1], from: '12:60', to: '17:00' })))"` prints a `value` instead of `fields`.

### TC-57: with Google not set up, the Google button keeps the resident in the app

- **Error:** `'http://localhost:4180/api/auth/google' does not start with 'http://localhost:4180/#'`
- **Why:** bug. The button in `src/web/js/actions.js` sends the browser straight to `/api/auth/google`, which answers `503 NOT_CONFIGURED`. The resident lands on a raw error page. The failed-sign-in message check in TC-57 passes.
- **Reproduce:** `robot --outputdir reports/e2e --test "TC-57 With Google*" tests/e2e/authentication.robot`. By hand: run `node tests/helpers/e2e-server.js` (no Google client id is set), open `http://localhost:4180/#/login` and press **Google**. The browser shows the JSON error from `/api/auth/google` instead of staying in the app.

### `home.robot` App Loads (no TC)

- **Error:** `WebDriverException: Message: unknown error: net::ERR_CONNECTION_REFUSED`
- **Why:** problem in the test setup, not the app. The suite starts `vite preview` and opens the browser right away, before the server is listening. It passes when the preview server is already running. Waiting for the URL before opening the browser would fix it.
- **Reproduce:** make sure nothing is listening on port 4173, then `robot --outputdir reports/e2e tests/e2e/home.robot`. It fails when the preview server starts slower than the browser; it is timing-dependent, so it may need a few runs. With `npx vite preview --port 4173` already running in another terminal, the same command passes.

### TC-59: Lighthouse scores on a phone-size screen (SKIPPED)

- **Message:** `Lighthouse is not a Robot library; it belongs in the CI e2e job (TC-18).`
- **Why:** not implemented. Lighthouse cannot run inside Robot Framework, and it has not been added to the `e2e` job yet.
- **Reproduce:** `robot --outputdir reports/e2e --test "TC-59*" tests/e2e/app_smoke.robot` reports it as SKIP.

### TC-41: API suites against the real Postgres store (NOT RUN)

- **Message:** 6 × `it.todo`
- **Why:** missing local/env dependency and harness. There is no test harness for the Postgres store yet, and Docker is not running locally. The `integration-pg` CI job only checks that the schema loads; that job has not been run anywhere yet.
- **Reproduce:** `npx vitest run tests/integration/pg-store.test.js` lists the six cases as todo.

## Update 2026-12-08: fixes after the first run, and a check against the live Supabase

All 253 unit and integration tests now pass (`npm run lint`, `npm run build` and `npm audit` are clean). The Robot suites were not run here.

| TC / item    | Fix                                                                                                                                               |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-44        | `mailerFromEnv` ignores `MAIL_MODE=console` when `NODE_ENV=production`.                                                                           |
| TC-47        | `validateAvailability` also checks hours up to 23 and minutes up to 59 (`24:00` stays valid as an end time).                                      |
| TC-25        | The resident can cancel while the Manong is on the way, not once he has arrived (store and the web `canCancel`). The test and the web now agree.  |
| TC-26        | Log-in tokens carry the password stamp and `requireResident` checks it, so a password reset signs out older logins.                               |
| TC-28        | Google emails are lower-cased and `findResidentForLogin` compares `lower(email)`, so a different letter case still finds the account.             |
| TC-57        | In a browser, `/api/auth/google` without Google set up redirects to `/#google_error=failed` instead of a JSON 503 page.                           |
| `home.robot` | Waits until the preview server answers before opening the browser.                                                                                |
| (new)        | `skipRating` no longer returns a 500 on a database without migration 015's `rating_skipped_at`; the app already remembers the skip on the device. |

### Live Supabase check (read-only report, 2026-12-08)

Matches the app: every table, view, constraint, index, trigger and function the code uses exists, and all 32 data-health checks are 0 (the database holds no bookings or residents yet). Not matching, none fixable in code:

- Migration 015 is not applied: `usr_bookings.preferred_aide_id` and `rating_skipped_at` are missing. The app copes (see above), but "Book this again" does not tell Team 2 which Manong, and "Skip for now" is per device.
- `user_side` has no policy on `usr_payments` (migrations 011 and 013 are not applied there), so residents always see "not paid yet" and the mock aide cannot mark a job paid (it answers 503).
- Migration 014 is not applied: `anon` can still `SELECT` from `usr_bookings_v`, a view that runs with its owner's rights, so anyone with the public anon key can read every booking.
- All 3 Manongs are inactive with no accredited condo, so no request can be accepted yet.

## Update 2026-12-08 (evening): re-check of the six failures, live and local

Branch `fix/qa-failed-tcs` = `main` + `fix/qa-failures-and-live-db` (the dev's fixes above, which were **not yet in `main`**) + the two fixes below.

### Live Render (https://mangjuan-userside.onrender.com)

- **Render uses the test Supabase project.** Counter check with `pg_stat_statements`: the `/api/condos` query had run 55 times on test and 68 on main. After 7 requests to the live `/api/condos`, test read 62 (+7) and main stayed at 68. Both projects list the same one condo, so the condo list alone doesn't tell them apart. Test holds 5 residents and 2 bookings, main 0 and 0.
- **Render still serves the code from before these fixes** (its `/js/model.js` has the old `canCancel`), so TC-25, TC-26, TC-28, TC-44 and TC-47 still fail there until this branch is merged to `main` and deployed. TC-57 can't be reproduced live, because Google sign-in is set up on Render (`/api/auth/google` redirects to Google).
- Only checks that need no login were run live. The checks that need a login or the mock aide key (TC-25, TC-26, TC-28, TC-47) were run locally instead.

### Two more fixes

| TC    | Problem                                                                                                                                                                    | Fix                                                                                     |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| TC-57 | The server fix was not enough. The app sent `#google_error` to `#/home`, and the signed-out gate turned that into the welcome screen, so the resident lost the login form. | `src/web/js/actions.js`: `#google_error` now opens `#/login`, with the same message.    |
| TC-51 | Test bug. The welcome buttons rise in after a 0.45 s entrance animation, and the test checked that they were visible straight away.                                        | `tests/e2e/app_smoke.robot`: wait until the buttons are visible, like the other suites. |

### Local results on this branch

- Vitest: 253 passed, 6 todo (TC-41). This includes TC-25, TC-26, TC-28, TC-44 and TC-47.
- Robot, all suites: 15 passed, 1 skipped (TC-59, Lighthouse). TC-57 passes both checks.
- ESLint and Prettier are clean on `src/` and `tests/`.

### CI diagnosis (not fixed yet)

1. **`unit` fails on `main`** (TC-44, TC-47), because the dev's fixes never reached `main`. Merging this branch fixes it, and `integration` (TC-25, TC-26, TC-28) will also pass after that.
2. **`e2e`: TC-54, TC-55 and TC-56 ("no cancel once arrived") fail only on GitHub's Linux runner.** The error is `ElementClickInterceptedException` on the offer's **Accept** button at (230, 639). The click lands on the `<span>Cancel Request</span>` in the fixed `.f5cta` footer (`src/web/js/screens/booking.js`, `finding()`). Selenium scrolls the button to the bottom edge of the `.scroll` list, right under that footer. The window size on the runner puts the button there, but the local Windows window size doesn't. Possible fixes: add `scroll-padding-bottom` to `.f5find` so anything scrolled into view clears the footer (this also helps keyboard users), or scroll the button to the centre in the `Tap` keyword before clicking.
3. **`integration-pg`: the schema fails to load.** The error is `psql:db/schema.sql:1423: ERROR: missing FROM-clause entry for table "usr_booking_charges"`. The policy "Aides can delete their own service Categories" on `aide_aides_service_categories` got the body of `usr_booking_charges`'s delete policy. On main it is `USING ((auth.uid() = aide_id))` (checked read-only in main's `pg_policies`). The job is skipped on `feature/**` pushes and `main` never got past `unit`, so no other run has shown this yet. It will fail on `main` once `unit` passes.
4. TC-51 and TC-57 also failed on CI, for the same reasons as locally. They are fixed above.

### CI fixes (`ci.yml` unchanged)

- **`integration-pg`:** in `db/schema.sql`, the DELETE policies "Aides can delete their own service Categories" and "Aides can delete own booking charges" had swapped bodies. Both now match main's `pg_policies`. Checked locally by loading `schema.sql`, then 011 and 013, into an empty Postgres (PGlite, with Supabase's `auth` and `storage` stubbed): all three load. The old file gives CI's exact error.
- **`e2e` (TC-54, TC-55, TC-56):** reproduced with a 704 px tall window. The fixed bars covered buttons that were on screen, so Selenium clicked the bar instead.
  - `Tap` in `tests/e2e/resident_app.resource` now scrolls the button to the middle of its list before clicking.
  - App bug found the same way: on phones shorter than about 700 px, the tracking sheet's top (the Manong card, Chat and Call) slid under the 144 px header. The sheet's height is now capped below the header (`booking.js` and the `a-found` rule in `flow5.css`).
  - The four tests pass at 600, 704 and 844 px.
- **`integration-pg`, second error:** `unrecognized privilege type "maintain"` at `schema.sql:1535`. Main runs Postgres 17.11, but the CI image is Postgres 15, and `MAINTAIN` only exists from Postgres 17. The 82 `GRANT MAINTAIN …` lines are removed from `schema.sql`. They were Supabase's default grants to `anon`, `authenticated` and `service_role`, and the app never uses them. `ci.yml` is left as it is.
  - Checked on Postgres 16 (PGlite 0.2): the previous file gives CI's error, and the new one loads with 011 and 013.
  - `schema.sql` now differs from main by these grants. If CI moves to a Postgres 17 image, they can go back in.
- **`integration-pg`, third error:** `must be member of role "user_side"` at the `ALTER TABLE … OWNER TO user_side` lines. CI loads as `postgres`, which is not a superuser in the Supabase image. Two changes at the top of `schema.sql`:
  - The role block makes the loading user a member of `user_side` if it isn't one already. Postgres 15 doesn't do this for a role's creator.
  - It also grants main's schema rights: `USAGE, CREATE` on `public` to `user_side` (main's ACL shows `user_side=UC`), and `USAGE` to `admin_side` and `aide_side`. These are no-ops on main and the test project.
  - Checked by loading as a non-superuser with only `CREATEROLE` on Postgres 16: the file loads with 011 and 013, and the old file gives the same ownership error. Postgres 15 itself could not be run here, so the next CI run is the real check.
- **`integration-pg`, fourth error:** `schema.sql` now loads in CI. Migration 011 then failed with `relation "storage.buckets" does not exist`: the bare Supabase Postgres image has no Storage tables, since the Storage service creates them. The bucket insert now runs only when `storage.buckets` exists, so every Supabase project still gets the bucket. Checked both ways on Postgres 16 as a non-superuser: without `storage` it loads, and with `storage` the `chat-images` bucket is created.
