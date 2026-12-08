// MCO4 test plan, continued: TC-41, the API suites against the real Postgres store.
// Not runnable yet: there is no local Postgres or CI service container (ICM open item 30, and the
// commented-out Phase 5 job in .github/workflows/ci.yml). These stay as todos until one exists.
import { describe, it } from 'vitest';

describe('TC-41: real database store', () => {
  it.todo('TC-41: the API suites pass unchanged against the Postgres store as well as memoryStore');
  it.todo('TC-41: a status change writes a status history row (a trigger; memoryStore returns [])');
  it.todo('TC-41: the clean sweep keeps admin disbursements (memoryStore always reports kept: 0)');
  it.todo('TC-41: two registrations racing for one email or mobile: exactly one succeeds');
  it.todo('TC-41: two units made default at once: exactly one default unit remains');
  it.todo('TC-41: two offers accepted at once: exactly one wins (row lock)');
});
