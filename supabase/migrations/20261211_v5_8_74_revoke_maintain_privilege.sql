-- Remove PostgreSQL MAINTAIN from API roles; application clients do not
-- need VACUUM/ANALYZE/CLUSTER/REINDEX privileges on public tables.
REVOKE MAINTAIN ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
REVOKE MAINTAIN ON TABLES FROM anon, authenticated;
