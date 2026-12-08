// Sends the password reset email. The provider is Resend (https://resend.com), called over HTTPS with
// fetch, so there is no new dependency. To use another provider, replace sendPasswordReset below and
// keep its shape: ({ to, name, link }) => Promise. Nothing else in the app knows about the provider.
//
//   RESEND_API_KEY  the provider's API key (server only)
//   MAIL_FROM       a sender on a domain verified with the provider, e.g. Mang Juan <no-reply@mangjuan.ph>
//   MAIL_MODE=console  development only: prints the link to the server log instead of sending it.
//                      Never set in production, because anyone who can read the log could take the account.
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

export const RESET_SUBJECT = 'Reset your Manong password';
export const resetText = (name, link) =>
  `Hi ${name},\n\nSomeone asked to reset the password for your Manong account. Open this link within 30 minutes to choose a new one:\n\n${link}\n\nIf this wasn't you, ignore this email. Your password stays the same.\n\nManong`;
export const resetHtml = (name, link) =>
  `<p>Hi ${esc(name)},</p><p>Someone asked to reset the password for your Manong account. Use the button within 30 minutes to choose a new one.</p>` +
  `<p><a href="${esc(link)}" style="display:inline-block;padding:12px 20px;background:#f5a623;color:#111;text-decoration:none;border-radius:8px;font-weight:600">Choose a new password</a></p>` +
  `<p>If the button doesn't work, paste this link into your browser:<br>${esc(link)}</p>` +
  `<p>If this wasn't you, ignore this email. Your password stays the same.</p>`;

export function resendMailer({ apiKey, from, fetchImpl = fetch }) {
  return {
    async sendPasswordReset({ to, name, link }) {
      const r = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from,
          to: [to],
          subject: RESET_SUBJECT,
          text: resetText(name, link),
          html: resetHtml(name, link),
        }),
      });
      if (!r.ok) throw new Error(`email provider answered ${r.status}`);
    },
  };
}

export function consoleMailer(log = console.log) {
  return {
    async sendPasswordReset({ to, link }) {
      log(`[mail:console] password reset for ${to}: ${link}`);
    },
  };
}

// null when nothing is configured: the reset route then still answers the same, and logs the gap.
export function mailerFromEnv(env = process.env, fetchImpl = fetch) {
  if (env.RESEND_API_KEY && env.MAIL_FROM)
    return resendMailer({ apiKey: env.RESEND_API_KEY, from: env.MAIL_FROM, fetchImpl });
  // Console mode prints the reset link, which anyone who can read the log could use to take the
  // account, so it is never honoured in production.
  if (env.MAIL_MODE === 'console' && env.NODE_ENV !== 'production') return consoleMailer();
  return null;
}
