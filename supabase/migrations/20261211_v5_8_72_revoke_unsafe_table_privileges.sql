-- V5.8.72: remove non-application table privileges that bypass RLS
-- or allow clients to create schema-level database objects.

REVOKE TRUNCATE, REFERENCES, TRIGGER
ON ALL TABLES IN SCHEMA public
FROM anon, authenticated;

-- Prevent the same unsafe privileges from being granted automatically
-- to future public tables created by either migration owner.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM anon, authenticated;
