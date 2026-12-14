# Backup and restore runbook

Spec §20 (operations): daily database backups, evidence storage that survives the
loss of a server, and a tested way back. This page is for whoever runs WorkProof in
staging or production.

## What must be backed up

| Data                        | Where it lives                               | How it is protected                                       |
| --------------------------- | -------------------------------------------- | --------------------------------------------------------- |
| Companies, jobs, money, log | PostgreSQL                                   | Nightly `pg_dump` + the provider's point-in-time recovery |
| Evidence files              | S3-compatible bucket (`S3_BUCKET`)           | Bucket versioning + a replica bucket in another region    |
| Settings and secrets        | The hosting provider's secret store (`.env`) | Kept in the team password manager, never in git           |
| Redis (queues, rate limits) | Redis                                        | Not backed up: jobs are rebuilt from the database outbox  |

The database and the evidence bucket must be restored **to the same moment**:
an evidence row without its file shows as "missing" on the job, and a file without
a row is never shown to anyone.

## Targets

- **RPO** (data you may lose): at most 24 hours with nightly dumps; minutes with
  point-in-time recovery switched on at the database provider (recommended).
- **RTO** (time to be back): 8 hours for a full restore during the pilot, as the
  spec sets; aim for 2 hours once restores have been practised.

These are the pilot targets. The owner confirms them before the pilot (spec §25).

## Nightly database backup

Run as the database owner role (it can read every company; the app role cannot,
because of row-level security). Use `DIRECT_URL`, not the pooled URL.

```bash
STAMP=$(date -u +%Y%m%dT%H%MZ)
pg_dump --format=custom --no-owner --no-privileges \
  --dbname="$DIRECT_URL" --file="workproof-$STAMP.dump"
# Encrypt before it leaves the server, then upload to the backup bucket.
gpg --batch --yes --recipient backups@your-company --encrypt "workproof-$STAMP.dump"
aws s3 cp "workproof-$STAMP.dump.gpg" "s3://$BACKUP_BUCKET/db/" --storage-class STANDARD_IA
rm "workproof-$STAMP.dump" "workproof-$STAMP.dump.gpg"
```

Keep 30 daily, 12 monthly. Use a lifecycle rule on the backup bucket to expire older ones.

## Evidence storage

1. Switch on **versioning** on the evidence bucket, so a deleted or overwritten file
   can be brought back.
2. Switch on **replication** to a bucket in another region.
3. Keep "delete" rights away from the app's storage key where the provider allows
   it. Evidence deletion in WorkProof is a soft delete with an approval (spec §8).

## Restore (practise this before the pilot, then every 3 months)

1. Put the site in maintenance: stop the `api` and `worker` services.
2. Create an empty database and apply the schema owner roles:
   `infra/postgres/init` (roles) must exist before the restore.
3. Restore:
   ```bash
   gpg --decrypt workproof-<stamp>.dump.gpg > restore.dump
   pg_restore --no-owner --role=workproof --dbname="$DIRECT_URL" --clean --if-exists restore.dump
   pnpm --filter @workproof/db exec prisma migrate deploy   # applies anything newer
   ```
4. If the evidence bucket must go back too, restore object versions to the same
   timestamp as the dump.
5. Check the copy before anyone is let in (as the owner login):
   ```bash
   DATABASE_URL="$DIRECT_URL" pnpm --filter @workproof/db verify-restore
   ```
   It checks every migration is applied, every company table is under row-level
   security, the app role cannot bypass it, and prints row counts to compare with
   the source (run it on the source too, before the backup).
6. Start `api` and `worker`. Check:
   - `GET /api/v1/health` answers `ok`;
   - sign in as a test company and open a job with photos;
   - the company activity log shows the last changes before the backup;
   - the RLS check: `pnpm --filter @workproof/db test` against the restored copy
     (a staging copy, never production).
7. Write down how long it took and anything that went wrong in the drill record
   below. Update this page.

## Restoring one company only

Do not restore a whole dump over production for one company. Restore the dump into
a separate database, export that company's rows with the support tooling, and
import them after the company owner agrees in writing. Every step is recorded in
the company's activity log by the platform admin's support access (spec §16).

## Monitoring that backups work

- An alert when no new file arrives in `s3://$BACKUP_BUCKET/db/` for 26 hours.
- `GET /metrics` (with `METRICS_TOKEN`) for API error rates and latency.
- Sentry (or the chosen error tracker) for exceptions.

## Drill record

Practise on staging before the pilot, then every 3 months. A drill is done when the
restored copy passes `verify-restore` and the checks in step 6.

| Date        | Who       | Backup used (time)                             | Time to restore | verify-restore                                                  | Problems and fixes                                                                                                                                                                                                           |
| ----------- | --------- | ---------------------------------------------- | --------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 14 Dec 2026 | developer | local test database (no pg_dump on the laptop) | n/a             | PASS: 15 migrations, 36 company tables under RLS, app role safe | The check first flagged 5 tables outside RLS; all are the documented exceptions (looked up before a company is known, or platform-only) and were added to its list. A real dump-and-restore drill is still to do on staging. |
|             |           |                                                |                 |                                                                 |                                                                                                                                                                                                                              |
