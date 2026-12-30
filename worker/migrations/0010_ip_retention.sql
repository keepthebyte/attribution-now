-- Full client addresses are removed after 30 days by the daily cron (limits.mjs, clearOldAddresses);
-- ip_family and ip_prefix stay. The index holds only rows that still have an address.
CREATE INDEX hits_ip_ts ON hits (ts) WHERE ip IS NOT NULL;
