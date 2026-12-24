/**
 * Whether this process runs background loops (cron jobs, waiter-call escalation, payment
 * reconciliation, auto-ready and auto-serve timers).
 *
 * Dev machines share the live database, so a laptop running `npm run dev` would otherwise run
 * every loop a second time against production data (double load, double notifications).
 *
 *   BACKGROUND_JOBS=on   run them here
 *   BACKGROUND_JOBS=off  never run them here
 *   (unset)              run them only on the production server: NODE_ENV=production, or on Render
 *                        (Render sets RENDER=true on every service), so a missing NODE_ENV on the
 *                        server can't silently switch escalations and payment checks off.
 *
 * A job may also have its own flag (e.g. AUTO_READY_TIMER=on/off) which wins over BACKGROUND_JOBS.
 */

function readFlag(name) {
  const value = String(process.env[name] || '').trim().toLowerCase();
  if (['on', 'true', '1', 'yes'].includes(value)) return true;
  if (['off', 'false', '0', 'no'].includes(value)) return false;
  return null;
}

function isProductionServer() {
  return process.env.NODE_ENV === 'production' || String(process.env.RENDER || '').toLowerCase() === 'true';
}

function backgroundJobsEnabled() {
  const flag = readFlag('BACKGROUND_JOBS');
  return flag === null ? isProductionServer() : flag;
}

/** A job's own flag (if set) wins; otherwise BACKGROUND_JOBS / production default. */
function jobEnabled(ownFlagName) {
  const own = ownFlagName ? readFlag(ownFlagName) : null;
  return own === null ? backgroundJobsEnabled() : own;
}

module.exports = {
  backgroundJobsEnabled,
  jobEnabled,
  isProductionServer
};
