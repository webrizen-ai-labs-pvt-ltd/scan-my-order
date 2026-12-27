-- Licences of the Windows edition, in a section of their own: nothing here touches the restaurant tables, and
-- Prisma doesn't manage it. Only modules/windows-app reads or writes it.
SET lock_timeout = '3s';

CREATE SCHEMA IF NOT EXISTS windows_app;
CREATE TABLE IF NOT EXISTS windows_app.licences (
  id TEXT PRIMARY KEY,
  tenant_id TEXT UNIQUE, -- the brand whose subscription pays for it; none for licences made by our team
  name TEXT NOT NULL,
  contact TEXT,
  plan TEXT NOT NULL DEFAULT 'Standard',
  features JSONB,
  max_stores INT NOT NULL DEFAULT 1,
  link TEXT UNIQUE NOT NULL,
  paid_until TIMESTAMPTZ,
  stopped_at TIMESTAMPTZ,
  code_hash TEXT UNIQUE,
  device_key TEXT,
  device_name TEXT,
  app_version TEXT,
  last_check TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS windows_app.events (
  id BIGSERIAL PRIMARY KEY,
  licence_id TEXT NOT NULL REFERENCES windows_app.licences(id),
  at TIMESTAMPTZ NOT NULL DEFAULT now(),
  what TEXT NOT NULL,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS events_licence ON windows_app.events(licence_id, id DESC);
CREATE TABLE IF NOT EXISTS windows_app.used_requests (id TEXT PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS windows_app.updates (
  version TEXT PRIMARY KEY,
  paper TEXT NOT NULL,
  at TIMESTAMPTZ NOT NULL DEFAULT now(),
  live BOOLEAN NOT NULL DEFAULT true
);

-- Supabase can offer tables over its own web address. This keeps them closed; the owner, our server, is not affected
ALTER TABLE windows_app.licences ENABLE ROW LEVEL SECURITY;
ALTER TABLE windows_app.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE windows_app.used_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE windows_app.updates ENABLE ROW LEVEL SECURITY;
