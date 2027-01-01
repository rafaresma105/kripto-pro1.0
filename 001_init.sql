-- Kripto Pro V9 PostgreSQL Şeması
CREATE TABLE IF NOT EXISTS api_credentials (
  id SERIAL PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  encrypted_api_key TEXT NOT NULL,
  encrypted_api_secret TEXT NOT NULL,
  withdrawal_disabled_verified BOOLEAN NOT NULL DEFAULT FALSE,
  ip_restricted_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  idempotency_key VARCHAR(128) UNIQUE NOT NULL,
  symbol VARCHAR(24) NOT NULL,
  side VARCHAR(8) NOT NULL CHECK (side IN ('BUY','SELL')),
  trading_mode VARCHAR(24) NOT NULL CHECK (trading_mode IN ('PAPER_TRADING','LIVE_TRADING')),
  requested_qty NUMERIC(24,10) NOT NULL,
  filled_qty NUMERIC(24,10) NOT NULL DEFAULT 0,
  avg_fill_price NUMERIC(24,10),
  status VARCHAR(32) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS positions (
  id SERIAL PRIMARY KEY,
  symbol VARCHAR(24) NOT NULL,
  trading_mode VARCHAR(24) NOT NULL,
  qty NUMERIC(24,10) NOT NULL,
  entry_price NUMERIC(24,10) NOT NULL,
  stop_loss NUMERIC(24,10),
  tp1 NUMERIC(24,10),
  tp2 NUMERIC(24,10),
  realized_pnl NUMERIC(24,10) NOT NULL DEFAULT 0,
  status VARCHAR(16) NOT NULL CHECK (status IN ('OPEN','CLOSED')),
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor VARCHAR(64) NOT NULL,
  action VARCHAR(64) NOT NULL,
  details JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
