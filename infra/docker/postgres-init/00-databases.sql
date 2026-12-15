-- Runs once on first PostgreSQL container start.
-- POSTGRES_DB creates the primary `serein` database; this adds the isolated test database.
CREATE DATABASE serein_test OWNER serein;
