CREATE TABLE IF NOT EXISTS telemetry_rate_limits (
  rate_key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_telemetry_rate_limits_window ON telemetry_rate_limits(window_start);
