const nodemailer = require("nodemailer");
const { env } = require("../config/env");

let transporter;

function getMailer() {
  if (!transporter) {
    const port = Number(env.email.port) || 465;
    transporter = nodemailer.createTransport({
      host: env.email.host,
      port,
      secure: port === 465,
      // Force IPv4 to prevent ENETUNREACH errors on platforms without IPv6 outbound routing (Render, Docker, etc.)
      family: 4,
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 10000,
      auth: {
        user: env.email.user,
        pass: env.email.pass
      }
    });
  }

  return transporter;
}

/** Hands one email to apps/email-helper, which sends it from EMAIL_FROM. Fails when the mail server didn't take it. */
async function sendWithHelper({ to, subject, text, html, replyTo, ...others }) {
  const unknown = Object.keys(others);
  if (unknown.length) throw new Error(`The email helper doesn't support: ${unknown.join(", ")}`);

  const reply = await fetch(new URL("/api/send-email", env.email.helperUrl), {
    method: "POST",
    headers: { Authorization: `Bearer ${env.email.helperSecret}`, "Content-Type": "application/json" },
    body: JSON.stringify({ to, subject, text, html, replyTo }),
    signal: AbortSignal.timeout(25000)
  });
  const result = await reply.json().catch(() => ({}));
  if (!reply.ok || !result.messageId) throw new Error(`Email helper ${reply.status}: ${result.error || "no reason given"}`);
  return result;
}

function sendMail({ from = env.email.from, to, subject, text, html, ...options }) {
  if (env.email.helperUrl) return sendWithHelper({ to, subject, text, html, ...options });

  if (!env.email.host || !env.email.user) {
    console.warn("[Mailer] Skipping email: SMTP_HOST or SMTP_USER is not configured.");
    return Promise.resolve(null);
  }

  return getMailer().sendMail({
    from,
    to,
    subject,
    text,
    html,
    ...options
  });
}

module.exports = {
  getMailer,
  sendMail
};

