/** The licence tables (schema "windows_app"), on a small set of connections of their own so they can't hold up orders. */
const { Pool } = require("pg");

function openDb(address) {
  const url = new URL(address);
  const local = /^(localhost|127\.0\.0\.1)$/.test(url.hostname);
  url.searchParams.delete("sslmode"); // it would win over `ssl` below, and Supabase signs its own certificate
  const pool = new Pool({ connectionString: url.toString(), max: 3, idleTimeoutMillis: 10000, connectionTimeoutMillis: 8000, ...(!local && { ssl: { rejectUnauthorized: false } }) });
  pool.on("error", (error) => console.warn("[Windows app] database:", error.message));
  return {
    q: async (text, values) => (await pool.query(text, values)).rows,
    /** Everything in `work` is saved together or not at all */
    async all(work) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work(async (text, values) => (await client.query(text, values)).rows);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
      } finally { client.release(); }
    },
    close: () => pool.end()
  };
}

module.exports = { openDb };
