# Backup and Restore

## What must be backed up

| Asset | Why | Criticality |
| --- | --- | --- |
| MySQL database (`serein`) | Source of truth for users, orders, appointments, payments, inventory, loyalty, audit logs, settings | Critical |
| Payment slips in `UPLOAD_DIR` (default `apps/api/uploads`, Docker volume/persistent path in production) | Proof attached to payments; records reference files by relative path | High (must stay consistent with DB) |
| Environment/secrets (`.env`, injected secrets) | Needed to restore the service; store in a secret manager, not alongside public backups | Critical, restricted access |
| Redis | Cache and BullMQ job schedule. Rebuilt automatically; no business truth should live only in Redis | Not required (optional RDB/AOF) |
| Source configuration (`infra/`, `docs/`) | Deployment reproducibility | Already in git |

Ordering: take the database dump and uploads snapshot at approximately the same time. Payments created after the dump may reference slips not in the uploads snapshot; restoring both to the same timestamp avoids broken links. Orphaned slip files are harmless.

## Backup procedures

### MySQL logical backup

Use `mysqldump` from MySQL 8.4 (or a matching client) with consistent-snapshot options:

```bash
mysqldump \
  --single-transaction --quick --routines --triggers --events \
  --set-gtid-purged=OFF \
  --default-character-set=utf8mb4 \
  -h <host> -P 3306 -u <backup-user> -p \
  serein | gzip > serein-$(date +%Y%m%d-%H%M%S).sql.gz
```

- `--single-transaction` gives a consistent InnoDB snapshot without blocking writes.
- The backup user needs `SELECT`, `SHOW VIEW`, `TRIGGER`, `EVENT`, `LOCK TABLES` (for triggers during dump in some versions) and `RELOAD`/`PROCESS` if using those options; in a managed MySQL service use the provider's automated backup instead.
- For Docker Compose:

```bash
docker compose -f infra/docker/docker-compose.yml exec -T mysql \
  mysqldump -uroot -p"${MYSQL_ROOT_PASSWORD:-serein_root_dev}" --single-transaction --quick --routines --triggers --events --set-gtid-purged=OFF serein \
  | gzip > serein-$(date +%Y%m%d-%H%M%S).sql.gz
```

### Uploads backup

```bash
# Local/native
tar -czf serein-uploads-$(date +%Y%m%d-%H%M%S).tar.gz -C /var/lib/serein uploads

# Docker named volume (adjust volume name from `docker volume ls`)
docker run --rm -v serein_serein_mysql_data:/unused -v "$PWD":/backup alpine \
  tar -czf /backup/uploads.tar.gz -C /path/inside/container uploads
```

For containers, prefer a bind-mounted host directory for `UPLOAD_DIR` in production so standard file backups apply.

### Recommended schedule (single-studio release)

| Frequency | Retention | Notes |
| --- | --- | --- |
| Automated daily full logical dump | 30 days | Run off-peak (Asia/Bangkok night), encrypt at rest, copy to a second location/region. |
| Uploads snapshot daily | 30 days | Encrypted, same retention as the DB dump. |
| Pre-deployment / pre-migration dump | Until the next release is verified | Mandatory before applying new migrations. |
| Monthly restore test | Keep the test record | A backup that has never been restored is unverified. |

Encrypt backups (age, GPG, KMS or encrypted bucket) because they contain personal data and password hashes. Restrict access to operations staff.

## Restore procedures

> **Destructive.** Restoring replaces the target database. Confirm the target host and database name, stop write traffic (stop API/web or put the site in maintenance) and take a safety dump of the current state first.

### 1. Create/verify an empty target database

```sql
CREATE DATABASE IF NOT EXISTS serein CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
```

### 2. Restore the MySQL dump

```bash
gunzip -c serein-YYYYMMDD-HHMMSS.sql.gz | mysql -h <host> -P 3306 -u <admin-user> -p serein
```

Docker example:

```bash
gunzip -c serein-YYYYMMDD-HHMMSS.sql.gz | \
  docker compose -f infra/docker/docker-compose.yml exec -T mysql \
  mysql -uroot -p"${MYSQL_ROOT_PASSWORD:-serein_root_dev}" serein
```

The dump includes the `__drizzle_migrations` table, so migration history is restored with the data.

### 3. Restore uploads

```bash
tar -xzf serein-uploads-YYYYMMDD-HHMMSS.tar.gz -C /var/lib/serein
```

Ensure ownership/permissions allow the API process to read/write the directory.

### 4. Reconcile configuration and Redis

- Restore the matching environment/secrets for the deployment.
- Redis is rebuilt as needed; flush stale cached data after restoring an older database so the public business cache cannot serve newer settings:

```bash
redis-cli -u "$REDIS_URL" FLUSHDB
```

(BullMQ repeatable job keys are registered again when the API starts.)

### 5. Run migrations only if the backup predates the current code

```bash
pnpm --filter @serein/api exec tsx src/db/migrate.ts
```

This is safe and idempotent; do not run `db:reset` or `db:seed` on restored production data.

### 6. Start services and verify

```bash
curl -fsS https://<host>/api/v1/health/ready
```

Check:
- A known customer can sign in; recent orders/appointments appear.
- Admin dashboard totals match expectations for the restored timestamp.
- A payment with a slip displays its slip in the admin payment drawer.
- New checkout/booking operations succeed (DB user grants, Redis connectivity, uploads writable).
- Test one sandbox slip upload to confirm `UPLOAD_DIR` is writable.

### 7. Record the restore

Note the backup file, restore time, operator, checks performed and any data gap between the backup and the incident. If orders/payments were created after the backup and before the incident, capture them from gateway/provider reports or audit exports before re-enabling writes.

## Restore drill (recommended monthly, or before launch)

1. Spin up a disposable MySQL 8.4 instance/schema (`serein_restore_test`) and a temporary uploads directory.
2. Restore the latest DB dump and uploads archive into it.
3. Point a non-production API instance at the restored schema/uploads, with Redis DB 2 and `ENABLE_JOBS=false`.
4. Run the health check and smoke-test login, admin dashboard, one order, one appointment and one slip view.
5. Compare row counts for key tables (`users`, `orders`, `payments`, `appointments`) with the source monitoring snapshot if available.
6. Destroy the disposable environment and record the result and restore duration (feeds the RTO/RPO assumptions).

## Docker volume notes

- Compose volumes: `serein_serein_mysql_data` and `serein_serein_redis_data` (actual prefix follows the Compose project name, `serein_`). Named volumes survive `docker compose down` but are removed by `docker compose down -v` — never use `-v` without a verified backup.
- Production containers should store uploads on a host bind mount or object storage rather than an anonymous volume.

## Point-in-time recovery and high availability

The provided design (single MySQL instance, daily logical dumps) has an RPO of up to one day unless binary logging and point-in-time recovery are configured. For commercial launch, use a managed MySQL 8.4 service with automated backups, point-in-time recovery and a documented RTO/RPO; managed Redis with persistence for the queue; and versioned/encrypted object storage for slips.
