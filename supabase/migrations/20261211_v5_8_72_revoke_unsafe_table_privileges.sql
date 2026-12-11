-- V5.8.72: remove table privileges that bypass RLS or let API roles
-- attach triggers / foreign keys to application tables.

REVOKE TRUNCATE, REFERENCES, TRIGGER
ON ALL TABLES IN SCHEMA public
FROM anon, authenticated;
