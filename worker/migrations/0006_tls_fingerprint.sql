-- TLS fingerprint per hit, to match agents against CDN logs (Fastly tls_client_ja4).
ALTER TABLE hits ADD COLUMN ja4 TEXT;
ALTER TABLE hits ADD COLUMN ja3 TEXT;
ALTER TABLE hits ADD COLUMN http_protocol TEXT;
ALTER TABLE hits ADD COLUMN tls_version TEXT;
ALTER TABLE hits ADD COLUMN tls_cipher TEXT;
ALTER TABLE hits ADD COLUMN tls_hello_len INTEGER;
ALTER TABLE hits ADD COLUMN tls_ciphers_sha1 TEXT;
ALTER TABLE hits ADD COLUMN tls_ext_sha1 TEXT;
