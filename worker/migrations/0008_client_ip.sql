-- Client address per hit (lab, Dec 12, 2026): to see which network route an agent takes per request
-- (e.g. Meta Muse's IPv6 pool 2606:54c1:1::/48 vs IPv4), and whether the route predicts Web Bot Auth signing.
ALTER TABLE hits ADD COLUMN ip TEXT;
ALTER TABLE hits ADD COLUMN ip_family INTEGER;
ALTER TABLE hits ADD COLUMN ip_prefix TEXT;
