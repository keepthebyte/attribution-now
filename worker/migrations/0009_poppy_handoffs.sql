-- Poppy handoff lab (Dec 2026): every link our Poppy services hand to a personal agent carries a
-- random id (?poppy_ref= and #poppy_ref=); this table maps the id to the call that produced it.
-- `request_text` is what the agent asked (the user's request, as on poppy_log.text).
CREATE TABLE poppy_handoffs (
  ref TEXT PRIMARY KEY,
  ts TEXT NOT NULL,
  hit TEXT,
  source TEXT NOT NULL,
  path TEXT NOT NULL,
  url TEXT NOT NULL,
  client_id TEXT,
  sid TEXT,
  verified INTEGER NOT NULL DEFAULT 0,
  conversation_id TEXT,
  request_text TEXT
);
CREATE INDEX poppy_handoffs_ts ON poppy_handoffs (ts);

-- Does a personal agent send its Poppy session on page fetches? (unverified sid claim)
ALTER TABLE hits ADD COLUMN poppy_session INTEGER NOT NULL DEFAULT 0;
ALTER TABLE hits ADD COLUMN poppy_sid TEXT;
