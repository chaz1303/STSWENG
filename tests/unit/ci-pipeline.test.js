// MCO4 test plan, continued: TC-17 to TC-24, the CI pipeline. These read .github/workflows/ci.yml
// (and dist/ for the bundle budget) and fail while a planned job is still a commented-out stub.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
// Only what runs: commented-out lines and trailing comments removed.
const live = read('.github/workflows/ci.yml')
  .split('\n')
  .filter((line) => !line.trim().startsWith('#'))
  .map((line) => line.replace(/\s+#.*$/, ''))
  .join('\n');
// The body of a top-level job, or '' if there is no live job by that name.
const job = (name) =>
  live.match(new RegExp(`^  ${name}:[^\\n]*\\n((?:(?: {4}.*)?\\n)*)`, 'm'))?.[1] ?? '';

describe('CI pipeline (.github/workflows/ci.yml)', () => {
  it('TC-17: an integration job runs tests/integration after the unit job', () => {
    const integration = job('integration');
    expect(integration).toContain('vitest run tests/integration');
    expect(integration).toMatch(/needs:.*unit/);
  });

  it('TC-18: an e2e job installs Robot Framework, runs the suites and keeps the reports', () => {
    const e2e = job('e2e');
    expect(e2e).toContain('actions/setup-python');
    expect(e2e).toContain('requirements.txt');
    expect(e2e).toContain('test:e2e');
    expect(e2e).toContain('actions/upload-artifact');
  });

  it('TC-19: coverage has a threshold, and the report is kept as an artifact', () => {
    expect(read('vitest.config.js')).toMatch(/thresholds:\s*\{[^}]*lines:\s*\d+/);
    expect(job('unit')).toContain('--coverage');
    expect(job('unit')).toMatch(/upload-artifact[\s\S]*coverage/);
  });

  it('TC-20: a job runs the integration suite against a Postgres service container', () => {
    expect(live).toMatch(/services:\s*\n\s+postgres:/);
  });

  it('TC-21: the nightly run does more than a push', () => {
    expect(live).toContain("github.event_name == 'schedule'");
  });

  it.skipIf(!existsSync(new URL('../../dist/assets', import.meta.url)))(
    'TC-22: the built JavaScript stays within the bundle budget',
    () => {
      // shortcut: 250 KB raw is a placeholder; CI plan §4.4 has no budget yet. Set the real one here.
      const BUDGET_KB = 250;
      const dir = new URL('../../dist/assets/', import.meta.url);
      const kb =
        readdirSync(dir)
          .filter((f) => f.endsWith('.js'))
          .reduce((sum, f) => sum + statSync(new URL(f, dir)).size, 0) / 1024;
      expect(kb).toBeLessThanOrEqual(BUDGET_KB);
    },
  );

  it("TC-23: a contract job checks the shared contract against Team 2's", () => {
    expect(job('contract')).toMatch(/runs-on:/);
  });

  it('TC-24: deploys wait for e2e, production needs approval, and both smoke-test the health checks', () => {
    for (const name of ['deploy-staging', 'deploy-production']) {
      expect(job(name), name).toMatch(/needs:.*e2e/);
      expect(job(name), name).toContain('/api/health');
    }
    expect(job('deploy-production')).toMatch(/environment:\s*production/);
  });
});
