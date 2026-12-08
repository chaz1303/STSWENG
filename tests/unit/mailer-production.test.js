// MCO4 test plan, continued: TC-44, the mailer in production (src/server/mailer.js).
// A reset link printed to production logs lets anyone who can read the logs take over the account.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mailerFromEnv } from '../../src/server/mailer.js';

const msg = { to: 'juan@example.com', name: 'Juan', link: 'https://app.test/#reset=abc.def.ghi' };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('TC-44: mailerFromEnv in production', () => {
  it('TC-44: refuses console mode in production', () => {
    let mailer;
    try {
      mailer = mailerFromEnv({ MAIL_MODE: 'console', NODE_ENV: 'production' });
    } catch {
      mailer = null; // refusing loudly is fine too
    }
    expect(mailer).toBeNull();
  });

  it('TC-44: with a real provider set up, console mode never prints the link', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchImpl);
    const printed = [];
    for (const level of ['log', 'info', 'warn', 'error'])
      vi.spyOn(console, level).mockImplementation((...a) => printed.push(a.join(' ')));
    const mailer = mailerFromEnv({
      RESEND_API_KEY: 'k',
      MAIL_FROM: 'no-reply@mj.test',
      MAIL_MODE: 'console',
    });
    await mailer.sendPasswordReset(msg);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(printed.join('\n')).not.toContain(msg.link);
  });
});
