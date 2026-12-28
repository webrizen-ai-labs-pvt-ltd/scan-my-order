# Email helper

Render's free plan blocks the ports used to send email (465 and 587). The backend asks this small
Vercel app to send its emails instead, and the app sends them with Nodemailer.

- **Vercel:** a project with the root directory `apps/email-helper` and the settings in `.env.example`.
- **Render:** `EMAIL_HELPER_URL` (the project's `https://….vercel.app` address) and the same `EMAIL_HELPER_SECRET`.

On a paid Render plan it isn't needed: remove `EMAIL_HELPER_URL` there and the backend sends directly again.
