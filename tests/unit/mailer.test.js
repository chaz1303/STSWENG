import { describe, expect, it, vi } from 'vitest';
import {
  RESET_SUBJECT,
  consoleMailer,
  mailerFromEnv,
  resendMailer,
  resetHtml,
  resetText,
} from '../../src/server/mailer.js';

const msg = { to: 'juan@example.com', name: 'Juan', link: 'https://app.test/#reset=abc.def.ghi' };

describe('resendMailer', () => {
  it('posts the reset email to the provider with the key and the link', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true });
    await resendMailer({
      apiKey: 'key-1',
      from: 'Mang Juan <no-reply@mj.test>',
      fetchImpl,
    }).sendPasswordReset(msg);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer key-1');
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({
      from: 'Mang Juan <no-reply@mj.test>',
      to: ['juan@example.com'],
      subject: RESET_SUBJECT,
    });
    expect(body.text).toContain(msg.link);
    expect(body.html).toContain(msg.link);
  });

  it('throws when the provider refuses, so the route can log it', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 422 });
    await expect(
      resendMailer({ apiKey: 'k', from: 'f', fetchImpl }).sendPasswordReset(msg),
    ).rejects.toThrow('422');
  });
});

describe('email body', () => {
  it('escapes the name and link in the HTML so a name cannot inject markup', () => {
    const html = resetHtml('<script>alert(1)</script>', 'https://a.test/?x="1"&y=2');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&quot;1&quot;&amp;y=2');
  });

  it('says the link lasts 30 minutes, and what to do if it was not them', () => {
    expect(resetText('Juan', msg.link)).toMatch(/30 minutes/);
    expect(resetText('Juan', msg.link)).toMatch(/ignore this email/i);
  });
});

describe('mailerFromEnv', () => {
  it('is null by default, so nothing is printed or sent by accident', () => {
    expect(mailerFromEnv({})).toBeNull();
    expect(mailerFromEnv({ NODE_ENV: 'production' })).toBeNull();
  });

  it('needs both the key and the sender before it sends', () => {
    expect(mailerFromEnv({ RESEND_API_KEY: 'k' })).toBeNull();
    expect(mailerFromEnv({ MAIL_FROM: 'a@b.co' })).toBeNull();
    expect(
      mailerFromEnv({ RESEND_API_KEY: 'k', MAIL_FROM: 'a@b.co' }).sendPasswordReset,
    ).toBeTypeOf('function');
  });

  it('prints to the log only when MAIL_MODE=console is set on purpose', async () => {
    const log = vi.fn();
    await consoleMailer(log).sendPasswordReset(msg);
    expect(log).toHaveBeenCalledWith(expect.stringContaining(msg.link));
    expect(mailerFromEnv({ MAIL_MODE: 'console' })).not.toBeNull();
  });
});
