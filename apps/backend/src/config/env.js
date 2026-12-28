const path = require("node:path");
const dns = require("node:dns");
const dotenv = require("dotenv");

// Prioritize IPv4 DNS resolution to avoid flaky NAT64/IPv6 tunnels to cloud databases
if (dns.setDefaultResultOrder) {
  dns.setDefaultResultOrder("ipv4first");
}

dotenv.config({
  path: path.resolve(__dirname, "..", "..", ".env"),
  quiet: true
});

const requiredEnvNames = [
  "DATABASE_URL",
  "DIRECT_URL",
  "JWT_SECRET",
  "GOOGLE_CLIENT_ID",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USER",
  "SMTP_PASS",
  "EMAIL_FROM",
  "ENCRYPTION_KEY"
];

function readEnv(name, fallback) {
  const value = process.env[name] || fallback;

  if (value === undefined || value === "") {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

for (const name of requiredEnvNames) {
  readEnv(name);
}

const env = {
  isDevelopment: process.env.NODE_ENV !== "production",
  encryptionKey: readEnv("ENCRYPTION_KEY"),
  server: {
    port: Number(process.env.PORT || 8000),
    nodeEnv: process.env.NODE_ENV || "development",
    origin: process.env.ORIGIN || "http://localhost:5173"
  },
  database: {
    url: readEnv("DATABASE_URL"),
    directUrl: readEnv("DIRECT_URL"),
    // Database connections per backend process (Prisma pool). Supabase caps session-mode clients,
    // so keep (instances × this) under the project's pool size.
    connectionLimit: parseInt(process.env.DB_CONNECTION_LIMIT || "5", 10) || 5
  },
  supabase: {
    url: process.env.SUPABASE_URL,
    publishableKey: process.env.SUPABASE_PUBLISHABLE_KEY,
    secretKey: process.env.SUPABASE_SECRET_KEY,
    jwksUrl: process.env.SUPABASE_JWKS_URL
  },
  auth: {
    jwtSecret: readEnv("JWT_SECRET"),
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || "7d",
    googleClientId: readEnv("GOOGLE_CLIENT_ID"),
    rpId: process.env.RP_ID || "localhost",
    rpName: process.env.RP_NAME || "Scan My Order",
    // Extra origins allowed for passkeys, comma separated. The mobile app signs passkeys with
    // "https://<RP_ID>" on iOS and "android:apk-key-hash:<hash>" on Android.
    passkeyExtraOrigins: (process.env.PASSKEY_EXTRA_ORIGINS || "")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean)
  },
  email: {
    host: readEnv("SMTP_HOST"),
    port: Number(readEnv("SMTP_PORT")),
    user: readEnv("SMTP_USER"),
    pass: readEnv("SMTP_PASS"),
    from: readEnv("EMAIL_FROM"),
    // Set on the live server: emails go through apps/email-helper, because Render's free plan blocks SMTP
    helperUrl: process.env.EMAIL_HELPER_URL,
    helperSecret: process.env.EMAIL_HELPER_SECRET
  },
  phonePe: {
    host: process.env.PHONEPE_HOST,
    merchantId: process.env.PHONEPE_MERCHANT_ID,
    saltKey: process.env.PHONEPE_SALT_KEY,
    saltIndex: process.env.PHONEPE_SALT_INDEX,
    redirectUrl: process.env.PHONEPE_REDIRECT_URL
  },
  // Chronon (Webrizen's API platform) serves the dish catalog behind the Smart Menu Builder.
  // Optional: without a key the builder's search reports it isn't configured.
  chronon: {
    baseUrl: (process.env.CHRONON_API_URL || "https://chronon.webrizen.com").replace(/\/+$/, ""),
    apiKey: process.env.CHRONON_API_KEY
  },
  jobs: {
    // Cron jobs run where background jobs run (production server, or BACKGROUND_JOBS=on; see
    // lib/background-jobs). RUN_SCHEDULED_JOBS=false still switches them off. Manual runs still work.
    enabled: String(process.env.RUN_SCHEDULED_JOBS ?? 'true').toLowerCase() !== 'false'
      && require("../lib/background-jobs").backgroundJobsEnabled()
  },
  // The Windows edition: licences, updates and its guests' link. Off without the keys.
  windowsApp: {
    licenceKeys: process.env.OS_LICENCE_KEYS,
    adminPassword: process.env.OS_ADMIN_PASSWORD,
    releasesToken: process.env.OS_RELEASES_TOKEN
  },
  apps: {
    apiUrl: process.env.API_URL || "http://localhost:8000",
    adminUrl: process.env.ADMIN_APP_URL,
    marketingUrl: process.env.MARKETING_APP_URL,
    menuUrl: process.env.MENU_APP_URL,
    operationsUrl: process.env.OPERATIONS_APP_URL
  }
};

module.exports = {
  env
};
