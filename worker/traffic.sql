-- First-party traffic counting. Applied by worker-deploy.yml on every deploy
-- (CREATE ... IF NOT EXISTS), so a fresh database is ready before the worker
-- that writes to it is live.
--
-- One row per page view. No IP, no user agent, no cookie value, no referring URL:
-- only the path, the language, the classified source and a daily visitor hash.
CREATE TABLE IF NOT EXISTS hits (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  day    TEXT    NOT NULL,
  ts     INTEGER NOT NULL,
  vid    TEXT    NOT NULL,
  path   TEXT    NOT NULL,
  kind   TEXT    NOT NULL,
  lang   TEXT    NOT NULL,
  source TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS hits_day ON hits (day);
CREATE INDEX IF NOT EXISTS hits_day_vid_ts ON hits (day, vid, ts);

-- The daily salt that makes the visitor hash unlinkable across days. One row per
-- day, deleted after 48 hours.
CREATE TABLE IF NOT EXISTS salts (
  day  TEXT PRIMARY KEY,
  salt TEXT NOT NULL
);
