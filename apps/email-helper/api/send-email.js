import { createHash, timingSafeEqual } from 'node:crypto';
import nodemailer from 'nodemailer';

const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, EMAIL_FROM, EMAIL_HELPER_SECRET } = process.env;
const port = Number(SMTP_PORT) || 465;

const transporter = nodemailer.createTransport({
  host: SMTP_HOST,
  port,
  secure: port === 465,
  connectionTimeout: 8000,
  greetingTimeout: 8000,
  socketTimeout: 10000,
  auth: { user: SMTP_USER, pass: SMTP_PASS },
});

const hash = (text) => createHash('sha256').update(text).digest();
const allowed = (request) => Boolean(EMAIL_HELPER_SECRET)
  && timingSafeEqual(hash(request.headers.get('authorization') || ''), hash(`Bearer ${EMAIL_HELPER_SECRET}`));

/** POST { to, subject, text?, html?, replyTo? }, only for the backend. The sender is always EMAIL_FROM. */
export async function POST(request) {
  if (!allowed(request)) return Response.json({ error: 'Wrong or missing secret' }, { status: 401 });

  const { to, subject, text, html, replyTo } = await request.json().catch(() => null) || {};
  if (!to || !subject || !(text || html)) return Response.json({ error: 'to, subject and text or html are needed' }, { status: 400 });

  try {
    const { messageId } = await transporter.sendMail({ from: EMAIL_FROM, to, subject, text, html, replyTo });
    return Response.json({ messageId });
  } catch (error) {
    console.error('Could not send an email:', error.message);
    return Response.json({ error: error.message }, { status: 502 });
  }
}
