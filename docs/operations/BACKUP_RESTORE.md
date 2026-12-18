# Backup and Restore

## What must be backed up

| Asset | Why | Criticality |
| --- | --- | --- |
| PostgreSQL database (`serein` locally, `neondb` on Neon) | Source of truth for users, orders, appointments, payments (including slip bytes), inventory, loyalty, audit logs and settings | Critical |
| Environment/secrets (Netlify environment variables, Neon connection string, `JWT_ACCESS_SECRET`, `MAINTENANCE_SECRET`) | Needed to restore the service; store in a secret manager, not alongside public backups | Critical, restricted access |
| Redis | Cache and BullMQ job schedule. Rebuilt automatically; no business truth lives only in Redis | Not required (optional) |
| Source configuration (`netlify.toml`, `infra/`, `scripts/`, `docs/`) | Deployment reproducibility | In git |

Payment slips are stored inside the database (`payments.slip_data`, `bytea`, 4 MB limit), so a database dump is a complete backup of payment evidence. There is no uploads directory to snapshot. Redis is not used in the hosted Netlify deployment.

## Backup procedures

### Hosted Neon database

The Neon resource was provisioned through the Vercel Marketplace (team `mindenrys-projects`, project `serein-infra`, resource `serein-db`). Neon keeps its own storage history, and the Neon console provides branches, snapshots and restore. For an independent logical backup you can download at any time:

```bash
# Unpooled URL for tools (pg_dump/psql); find it in the Neon/Vercel dashboard
pg_dump '<neon-unpooled-url>' --format=plain --no-owner --no-privileges \
  | gzip > serein-neon-$(date +%Y%m%d-%H%M%S).sql.gz
```

Before any migration or bulk restore, take a fresh dump. Review Neon's backup retention for the free plan; do not assume point-in-time recovery on the free tier.

### Self-hosted / local PostgreSQL

```bash
pg_dump \
  --format=plain --no-owner --no-privileges \
  -h <host> -p 5432 -U <backup-user> -d serein \
  | gzip > serein-$(date +%Y%m%d-%H%M%S).sql.gz
```

- `pg_dump` takes a consistent snapshot without blocking ordinary reads/writes.
- The backup user needs read access to all tables and sequences in the `public` and `drizzle` schemas; a managed PostgreSQL provider usually offers automated backups and PITR that should be preferred in production.

Docker Compose example:

```bash
docker compose -f infra/docker/docker-compose.yml exec -T postgres \
  pg_dump -U serein -d serein --no-owner --no-privileges \
  | gzip > serein-$(date +%Y%m%d-%H%M%S).sql.gz
```

### Recommended schedule

| Frequency | Retention | Notes |
| --- | --- | --- |
| Automated daily logical dump | 30 days | Off-peak (Asia/Bangkok night), encrypted at rest, copied off-site or into a separate Neon branch. |
| Pre-deployment / pre-migration dump | Until the next release is verified | Mandatory before applying new migrations or restoring seed data. |
| Monthly restore test | Keep the test record | A backup that has never been restored is unverified. |

Encrypt backups (age, GPG, KMS or an encrypted bucket) because they contain personal data and password hashes. Restrict access to operations staff.

## Restore procedures

> **Destructive.** Restoring replaces the target database. Confirm the target host and database name, pause writes (take the Netlify site offline or stop the local API), and take a safety dump of the current state first.

### 1. Restore into a clean schema

The dump includes table definitions, data, indexes, foreign keys and the `drizzle` migration history. Dropping and recreating the schemas ensures foreign keys do not reject the restore.

```bash
pg_dump '<target-unpooled-url>' --no-owner --no-privileges | gzip > safety-$(date +%Y%m%d-%H%M%S).sql.gz

psql '<target-unpooled-url>' -v ON_ERROR_STOP=1 \
  -c "DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;"

gunzip -c serein-YYYYMMDD-HHMMSS.sql.gz \
  | psql '<target-unpooled-url>' -v ON_ERROR_STOP=1
```

Local/Docker example:

```bash
psql "postgresql://serein:serein_dev@localhost:5432/serein" -v ON_ERROR_STOP=1 \
  -c "DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
gunzip -c serein-YYYYMMDD-HHMMSS.sql.gz \
  | psql "postgresql://serein:serein_dev@localhost:5432/serein" -v ON_ERROR_STOP=1
```

If restoring into an empty database that has never been migrated, `pg_dump` from a migrated database already contains all tables; alternatively run `pnpm db:migrate` to create the schema first.

### 2. Reconcile configuration and Redis

- Restore the matching Netlify environment variables / `.env` secrets.
- If Redis is used (self-hosted), flush stale cached data after restoring an older database so the public business cache cannot serve newer settings:

```bash
redis-cli -u "$REDIS_URL" FLUSHDB
```

BullMQ repeatable job keys are registered again when the API starts.

### 3. Run migrations only if the backup predates the current code

```bash
DATABASE_URL='<target-url>' pnpm --filter @serein/api exec tsx src/db/migrate.ts
```

Do not run `db:reset` or `db:seed` on restored production data.

### 4. Start services and verify

```bash
curl -fsS https://<host>/api/v1/health/ready
```

Check:
- A known customer can sign in; recent orders/appointments appear.
- Admin dashboard totals match expectations for the restored timestamp.
- A payment with a slip displays its slip in the admin payment drawer (bytes restored with the row).
- New checkout/booking operations succeed.
- On Netlify, redeploy if environment variables changed; the function connects to the restored database on its next cold start.

### 5. Record the restore

Note the backup file, restore time, operator, checks performed and any data gap between the backup and the incident. If orders/payments were created after the backup and before the incident, capture them from gateway/provider reports or audit exports before re-enabling writes.

## Restore drill (recommended monthly, or before launch)

1. Create a disposable PostgreSQL schema/database (`serein_restore_test`) or a Neon branch.
2. Restore the latest dump into it with the commands above.
3. Point a non-production API instance at it (Redis DB 2 if Redis is used, `ENABLE_JOBS=false`).
4. Run the health check and smoke-test login, admin dashboard, one order, one appointment and one slip view.
5. Compare row counts for key tables (`users`, `orders`, `payments`, `appointments`) with the source snapshot if available.
6. Destroy the disposable environment and record the result and restore duration (feeds the RTO/RPO assumptions).

## Docker volume notes

- Compose volumes: `serein_serein_postgres_data` and `serein_serein_redis_data` (prefix follows the Compose project name). Named volumes survive `docker compose down` but are removed by `docker compose down -v`; never use `-v` without a verified backup.
- The Docker `postgres-init` script only runs on first initialization of an empty data volume.

## Point-in-time recovery and high availability

The free Neon plan and a single local PostgreSQL instance give an RPO bounded by your dump frequency (Neon's built-in history may be shorter). For commercial launch, use a managed PostgreSQL plan with automated backups, point-in-time recovery and a documented RTO/RPO; keep slip backups with the database; and run Redis with persistence if BullMQ is used.

## Rehearsal record — 18 December 2026

- **Source:** production Neon database (pooled TLS URL read from the Netlify production environment variables; never written to disk or the repository).
- **Tooling:** `pg_dump` / `psql` 18.6 on the local machine; restore target was a fresh local PostgreSQL 18.6 database `serein_restore_drill` (Docker unavailable).
- **Backup:** `pg_dump --format=plain --no-owner --no-privileges --file=…` took **30.2 s** and produced **902 KB** covering **40 tables / 475 columns** (including `reviews` and `payments.slip_data`).
- **Restore:** `psql --single-transaction -v ON_ERROR_STOP=1` into the empty database took **0.24 s**.
- **Compatibility note:** the Neon dump carries 478 `ALTER TABLE ONLY … ALTER COLUMN … SET (pg_attver = …)` statements (Neon runs a newer minor version; local 18.6 dumps contain none and the 18.6 server rejects that parameter). The drill restored a copy with those statements stripped. A Neon branch restore (same/newer minor) does not need that step; for older targets use a matching client version or strip the lines. Keep this in mind before restoring into an older server.
- **Verification after restore:** table list identical (40 tables); public columns 475 = 475; row counts matched — users 48, products 28, product_variants 30, orders 60, order_items 60, appointments 236, payments 217, reviews 6, coupons 6, testimonials 4, audit_logs 23.
- **Cleanup:** disposable database dropped and both dump files deleted.
- **RPO / RTO:** RPO = time since the latest dump (take a fresh dump before every migration or restore). Measured RTO for this demo dataset is under a second of SQL restore plus ~30 s to pull the dump from Neon over the network; expect restore time to grow with dump size, and rehearse against a Neon branch for a production-scale RTO.
