-- Runs only when the production PostgreSQL volume is first initialized.
-- Password values are read from the container environment and safely quoted by psql.
\getenv migration_password MIGRATION_DB_PASSWORD
\getenv runtime_password RUNTIME_DB_PASSWORD
BEGIN;
CREATE EXTENSION IF NOT EXISTS vector;
CREATE ROLE doxai_migrate LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD :'migration_password';
CREATE ROLE doxai_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD :'runtime_password';
REVOKE CONNECT ON DATABASE doxai FROM PUBLIC;
GRANT CONNECT ON DATABASE doxai TO doxai_migrate, doxai_runtime;
GRANT CREATE ON DATABASE doxai TO doxai_migrate;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
ALTER SCHEMA public OWNER TO doxai_migrate;
GRANT USAGE ON SCHEMA public TO doxai_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE doxai_migrate IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO doxai_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE doxai_migrate IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO doxai_runtime;
COMMIT;
