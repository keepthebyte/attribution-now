-- Hard cap on logged requests (limits.mjs, reserveLog): one counter per minute and one per day (UTC).
-- Old counters are removed by the daily cron.
CREATE TABLE log_budget (
  bucket TEXT PRIMARY KEY,
  n INTEGER NOT NULL
);
