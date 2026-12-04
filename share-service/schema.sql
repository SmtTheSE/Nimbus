-- Shared report pages. One row per link; deleting the row turns the link off.
CREATE TABLE IF NOT EXISTS pages (
  slug TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  html TEXT NOT NULL,
  delete_hash TEXT NOT NULL,   -- sha256 of the delete token; the token itself is only on the sharer's computer
  install_hash TEXT NOT NULL,  -- sha256 of the Nimbus install key, for the per-install daily limit
  ip_hash TEXT NOT NULL,       -- sha256 of the uploader's IP, for the per-network daily limit
  created_at INTEGER NOT NULL  -- unix ms
);
CREATE INDEX IF NOT EXISTS pages_install_time ON pages (install_hash, created_at);
CREATE INDEX IF NOT EXISTS pages_ip_time ON pages (ip_hash, created_at);
