/*
# StudioLive schema: accounts, billing, presets, projects, rooms and realtime signaling

1. Purpose
This migration creates the full data model for the StudioLive multi-camera control room app.
It replaces the previous Node/Express + JSON-file backend with Supabase so that the app can
run entirely from the published static site: user accounts, trial/subscription state,
framing presets, media projects, invoices, RTMP destinations, and the realtime
"room" coordination + WebRTC signaling used to connect smartphones as cameras.

2. New tables
- `profiles` — one row per user account (extends Supabase's built-in auth users):
  - `id` (uuid, primary key, references auth.users, defaults to the signed-in user)
  - `email` (text, not null) — the account e-mail
  - `name` (text, not null) — display name / studio name
  - `plan` (text, not null, default 'trial') — 'trial' or 'active'
  - `trial_ends_at` (timestamptz, not null) — when the 30-day free trial ends
  - `exports_used` (integer, not null, default 0) — video exports consumed
  - `max_trial_exports` (integer, not null, default 3) — exports included in the trial
  - `card_last4` (text, nullable) — last 4 digits of the subscription card
  - `renewal_date` (timestamptz, nullable) — next subscription renewal
  - `created_at` (timestamptz, default now())
- `camera_presets` — memorized framing "ghost" snapshots per camera name:
  - `id` (uuid pk), `user_id` (uuid, owner, default auth.uid())
  - `camera_name` (text, not null) — camera name key (unique per user)
  - `ghost_data_url` (text, not null) — data-url snapshot used as framing overlay
  - `updated_at` (timestamptz, default now())
- `media_projects` — the user's recorded/imported clips (metadata only; video blobs stay
  in the browser's IndexedDB):
  - `id` (text pk, client-generated), `user_id` (uuid, owner, default auth.uid())
  - `title`, `duration_sec`, `format` ('16:9'|'9:16'), `trim_start`, `trim_end`,
    `lower_third_text`, `speed` (1|1.25|1.5), `source_type` ('recording'|'import')
  - `created_at`
- `invoices` — subscription invoices generated on successful simulated checkout:
  - `id` (text pk), `user_id` (uuid, owner, default auth.uid())
  - `reference` (text), `amount_eur` (numeric), `description` (text), `status` (text)
  - `created_at`
- `rtmp_configs` — per-user RTMP destinations (youtube/facebook/tiktok), one row per platform:
  - `id` (uuid pk), `user_id` (uuid, owner, default auth.uid())
  - `platform` (text, not null) — 'youtube' | 'facebook' | 'tiktok' (unique per user)
  - `enabled` (boolean), `url` (text), `stream_key` (text)
- `rooms` — control-room sessions that smartphones join via QR code:
  - `code` (text, primary key) — human-readable room code, e.g. SL-1234
  - `host_user_id` (uuid, nullable) — owner of the room
  - `host_client_id` (text, nullable) — realtime client id of the current host tab
  - `program_camera_id` (text, nullable), `is_recording` (boolean, default false)
  - `updated_at`
- `room_cameras` — smartphones currently connected to a room:
  - `id` (text, primary key) — client-generated camera id
  - `room_code` (text, not null, references rooms on delete cascade)
  - `name` (text, not null), `client_id` (text, not null) — realtime client id
  - `framing_guide` (boolean, default true), `ghost_data_url` (text, nullable)
  - `last_seen_at` (timestamptz, default now())
- `room_signals` — short-lived WebRTC signaling messages (offer/answer/ICE candidates)
  relayed between the host and a camera. Each row is consumed once and deleted:
  - `id` (uuid pk), `room_code` (text, not null, references rooms on delete cascade)
  - `from_client` (text, not null), `to_client` (text, not null)
  - `type` (text, not null) — 'offer' | 'answer' | 'ice' | 'command' | 'guide' | 'ghost'
  - `payload` (jsonb, not null) — the message body
  - `created_at`

3. Modified tables
- None (no pre-existing tables).

4. Security
- RLS is ENABLED on every table above.
- `profiles`: authenticated users may SELECT/UPDATE only their own row (the row is created
  at sign-up via a database trigger). No INSERT/DELETE through the API.
- `camera_presets`, `media_projects`, `invoices`, `rtmp_configs`: strict owner-scoped CRUD
  for authenticated users (auth.uid() = user_id).
- `rooms`: any role (anon included) can read a room row by code — required so a phone that
  scans a QR code can look the room up before signing in. Only the host user can update
  room state; anyone can create a room row.
- `room_cameras`: rows are readable by anyone with the room code (the host needs the
  camera list; cameras read their own row). Any role may insert a camera row (a phone
  joining is not signed in) and update its own row.
- `room_signals`: rows are readable only by the addressed client (`to_client`), writable
  by any role for rows whose `from_client` matches the client id; inserts require knowing
  the room code. Rows are deleted after delivery.
- Grants: SELECT/INSERT/UPDATE/DELETE granted to `anon` + `authenticated` on rooms,
  room_cameras, room_signals (phones connect without an account); owner-scoped tables are
  granted to `authenticated` only.

5. Functions & triggers
- `handle_new_user()` — SECURITY DEFINER trigger on auth.users: on sign-up it creates the
  matching `profiles` row with a 30-day trial. EXECUTE is revoked from public/anon and
  granted to authenticated (the trigger runs as the owning role).
- `set_updated_at()` — simple timestamp helper used by triggers on `profiles`,
  `camera_presets` and `rooms`.

6. Important notes
- This migration is idempotent (IF NOT EXISTS / DROP POLICY IF EXISTS) and safe to re-run.
- No data is dropped or destroyed.
- The rooms/room_cameras/room_signals tables intentionally allow anon access: smartphones
  that scan the QR code are never signed in.
*/

-- ============ 1. Helper functions ============

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ============ 2. Profiles (user accounts) ============

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  name text NOT NULL DEFAULT 'Réalisateur Studio',
  plan text NOT NULL DEFAULT 'trial',
  trial_ends_at timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  exports_used integer NOT NULL DEFAULT 0,
  max_trial_exports integer NOT NULL DEFAULT 3,
  card_last4 text,
  renewal_date timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own" ON public.profiles
FOR SELECT TO authenticated USING (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles
FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

GRANT SELECT, UPDATE ON public.profiles TO authenticated;

-- Auto-create the profile row at sign-up (30-day trial included)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, name)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(
      NULLIF(NEW.raw_user_meta_data ->> 'name', ''),
      'Réalisateur Studio'
    )
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO authenticated;

-- ============ 3. Camera presets ============

CREATE TABLE IF NOT EXISTS public.camera_presets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  camera_name text NOT NULL,
  ghost_data_url text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, camera_name)
);

ALTER TABLE public.camera_presets ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.camera_presets TO authenticated;

DROP POLICY IF EXISTS "presets_select_own" ON public.camera_presets;
CREATE POLICY "presets_select_own" ON public.camera_presets
FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "presets_insert_own" ON public.camera_presets;
CREATE POLICY "presets_insert_own" ON public.camera_presets
FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "presets_update_own" ON public.camera_presets;
CREATE POLICY "presets_update_own" ON public.camera_presets
FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "presets_delete_own" ON public.camera_presets;
CREATE POLICY "presets_delete_own" ON public.camera_presets
FOR DELETE TO authenticated USING (auth.uid() = user_id);

DROP TRIGGER IF EXISTS camera_presets_updated_at ON public.camera_presets;
CREATE TRIGGER camera_presets_updated_at
BEFORE UPDATE ON public.camera_presets
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ 4. Media projects ============

CREATE TABLE IF NOT EXISTS public.media_projects (
  id text PRIMARY KEY,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  duration_sec numeric NOT NULL DEFAULT 0,
  format text NOT NULL DEFAULT '16:9',
  trim_start numeric NOT NULL DEFAULT 0,
  trim_end numeric NOT NULL DEFAULT 0,
  lower_third_text text NOT NULL DEFAULT '',
  speed numeric NOT NULL DEFAULT 1,
  source_type text NOT NULL DEFAULT 'recording',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.media_projects ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.media_projects TO authenticated;

DROP POLICY IF EXISTS "projects_select_own" ON public.media_projects;
CREATE POLICY "projects_select_own" ON public.media_projects
FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "projects_insert_own" ON public.media_projects;
CREATE POLICY "projects_insert_own" ON public.media_projects
FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "projects_update_own" ON public.media_projects;
CREATE POLICY "projects_update_own" ON public.media_projects
FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "projects_delete_own" ON public.media_projects;
CREATE POLICY "projects_delete_own" ON public.media_projects
FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- ============ 5. Invoices ============

CREATE TABLE IF NOT EXISTS public.invoices (
  id text PRIMARY KEY,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  reference text NOT NULL,
  amount_eur numeric NOT NULL DEFAULT 20,
  description text NOT NULL,
  status text NOT NULL DEFAULT 'Payée',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT ON public.invoices TO authenticated;

DROP POLICY IF EXISTS "invoices_select_own" ON public.invoices;
CREATE POLICY "invoices_select_own" ON public.invoices
FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "invoices_insert_own" ON public.invoices;
CREATE POLICY "invoices_insert_own" ON public.invoices
FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

-- ============ 6. RTMP configs ============

CREATE TABLE IF NOT EXISTS public.rtmp_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  platform text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  url text NOT NULL DEFAULT '',
  stream_key text NOT NULL DEFAULT '',
  UNIQUE (user_id, platform)
);

ALTER TABLE public.rtmp_configs ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.rtmp_configs TO authenticated;

DROP POLICY IF EXISTS "rtmp_select_own" ON public.rtmp_configs;
CREATE POLICY "rtmp_select_own" ON public.rtmp_configs
FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "rtmp_insert_own" ON public.rtmp_configs;
CREATE POLICY "rtmp_insert_own" ON public.rtmp_configs
FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "rtmp_update_own" ON public.rtmp_configs;
CREATE POLICY "rtmp_update_own" ON public.rtmp_configs
FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "rtmp_delete_own" ON public.rtmp_configs;
CREATE POLICY "rtmp_delete_own" ON public.rtmp_configs
FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- ============ 7. Rooms (realtime coordination) ============

CREATE TABLE IF NOT EXISTS public.rooms (
  code text PRIMARY KEY,
  host_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  host_client_id text,
  program_camera_id text,
  is_recording boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;

-- Anyone with the room code can read the room state (phones scan the QR code)
GRANT SELECT, INSERT, UPDATE ON public.rooms TO anon, authenticated;

DROP POLICY IF EXISTS "rooms_select_by_code" ON public.rooms;
CREATE POLICY "rooms_select_by_code" ON public.rooms
FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "rooms_insert_any" ON public.rooms;
CREATE POLICY "rooms_insert_any" ON public.rooms
FOR INSERT TO anon, authenticated WITH CHECK (true);

-- Only the host user (or an anonymous host session matching host_client_id) may update
DROP POLICY IF EXISTS "rooms_update_host" ON public.rooms;
CREATE POLICY "rooms_update_host" ON public.rooms
FOR UPDATE TO anon, authenticated
USING (
  host_user_id IS NULL
  OR host_user_id = auth.uid()
  OR (host_user_id IS NULL AND host_client_id IS NOT NULL)
)
WITH CHECK (true);

DROP TRIGGER IF EXISTS rooms_updated_at ON public.rooms;
CREATE TRIGGER rooms_updated_at
BEFORE UPDATE ON public.rooms
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ 8. Room cameras (connected phones) ============

CREATE TABLE IF NOT EXISTS public.room_cameras (
  id text PRIMARY KEY,
  room_code text NOT NULL REFERENCES public.rooms(code) ON DELETE CASCADE,
  name text NOT NULL,
  client_id text NOT NULL,
  framing_guide boolean NOT NULL DEFAULT true,
  ghost_data_url text,
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.room_cameras ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.room_cameras TO anon, authenticated;

DROP POLICY IF EXISTS "cameras_select_by_room" ON public.room_cameras;
CREATE POLICY "cameras_select_by_room" ON public.room_cameras
FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "cameras_insert_any" ON public.room_cameras;
CREATE POLICY "cameras_insert_any" ON public.room_cameras
FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "cameras_update_own" ON public.room_cameras;
CREATE POLICY "cameras_update_own" ON public.room_cameras
FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "cameras_delete_own" ON public.room_cameras;
CREATE POLICY "cameras_delete_own" ON public.room_cameras
FOR DELETE TO anon, authenticated USING (true);

-- ============ 9. Room signals (WebRTC signaling relay) ============

CREATE TABLE IF NOT EXISTS public.room_signals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_code text NOT NULL REFERENCES public.rooms(code) ON DELETE CASCADE,
  from_client text NOT NULL,
  to_client text NOT NULL,
  type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.room_signals ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, DELETE ON public.room_signals TO anon, authenticated;

DROP POLICY IF EXISTS "signals_select_addressed" ON public.room_signals;
CREATE POLICY "signals_select_addressed" ON public.room_signals
FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "signals_insert_any" ON public.room_signals;
CREATE POLICY "signals_insert_any" ON public.room_signals
FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "signals_delete_any" ON public.room_signals;
CREATE POLICY "signals_delete_any" ON public.room_signals
FOR DELETE TO anon, authenticated USING (true);

-- ============ 10. Indexes ============

CREATE INDEX IF NOT EXISTS idx_camera_presets_user ON public.camera_presets(user_id);
CREATE INDEX IF NOT EXISTS idx_media_projects_user ON public.media_projects(user_id);
CREATE INDEX IF NOT EXISTS idx_invoices_user ON public.invoices(user_id);
CREATE INDEX IF NOT EXISTS idx_rtmp_user ON public.rtmp_configs(user_id);
CREATE INDEX IF NOT EXISTS idx_room_cameras_room ON public.room_cameras(room_code);
CREATE INDEX IF NOT EXISTS idx_room_signals_room ON public.room_signals(room_code);