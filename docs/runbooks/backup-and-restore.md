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

## The pilot set-up (Neon + GitHub)

Two layers protect the pilot database:

1. **Neon point-in-time restore.** Neon can make a copy of the database as it was
   at any moment in its restore window: **6 hours on the free plan** (longer on paid
   plans). Use it for mistakes noticed the same day. To restore, create a branch from
   a past time and point the API at it (see the drill record below for the commands).
2. **Nightly backup** (`.github/workflows/backup.yml`, runs at 02:11 Sri Lanka time).
   It dumps the whole database, encrypts the file with the owner's public key, and
   keeps it in GitHub: daily copies for 30 days, the copy from the 1st of each month
   for a year. GitHub is a different company from Neon, so the backups survive a
   problem at Neon. GitHub cannot open them; only the private key can.

### Switching on the nightly backup

It does nothing until the deploy repo has both of these (GitHub → the repo →
Settings → Secrets and variables → Actions):

| Kind     | Name                    | Value                                                                                       |
| -------- | ----------------------- | ------------------------------------------------------------------------------------------- |
| Secret   | `BACKUP_DATABASE_URL`   | A login that can read every row: the read-only `workproof_backup` role (below), direct host |
| Variable | `BACKUP_GPG_PUBLIC_KEY` | The whole text of `workproof-backup-public-key.asc`, from `-----BEGIN` to `-----END`        |

The read-only backup role is made once, as the database owner:

```sql
CREATE ROLE workproof_backup LOGIN BYPASSRLS PASSWORD '<long random password>';
GRANT pg_read_all_data TO workproof_backup;
```

It can read every company's rows (a backup needs that, so it passes row-level
security) but cannot change or delete anything. Its address is the direct
(non-pooler) host with `?sslmode=require`.

**The private key** (`workproof-backup-PRIVATE-key.asc`) is the only way to open a
backup. Keep it in the team password manager and on an offline USB drive, never in
git or on a server. If it is lost, every backup is unreadable: make a new key pair
and replace the variable.

### Getting a backup back

1. GitHub → the deploy repo → **Actions** → **Nightly backup** → the run you want →
   **Artifacts** → download `db-backup-<time>`. Unzip it to get
   `workproof-<time>.dump.gpg`.
2. Import the private key once: `gpg --import workproof-backup-PRIVATE-key.asc`.
3. Follow **Restore** below from step 3 (`gpg --decrypt ...`).

### Without GitHub (any server with pg_dump)

Run as a login that can read every company (the owner, or `workproof_backup`; the
app role cannot, because of row-level security). Use `DIRECT_URL`, not the pooled URL.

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

| Date        | Who       | Backup used (time)                                                                                           | Time to restore | verify-restore                                                                                                            | Problems and fixes                                                                                                                                                                                                                                                                                                                                                                            |
| ----------- | --------- | ------------------------------------------------------------------------------------------------------------ | --------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 14 Dec 2026 | developer | local test database (no pg_dump on the laptop)                                                               | n/a             | PASS: 15 migrations, 36 company tables under RLS, app role safe                                                           | The check first flagged 5 tables outside RLS; all are the documented exceptions (looked up before a company is known, or platform-only) and were added to its list. A real dump-and-restore drill is still to do on staging.                                                                                                                                                                  |
| 29 Dec 2026 | developer | Neon point-in-time copy of production as it was 3 hours earlier (2026-12-29 04:14 UTC), on a separate branch | about 1 minute  | PASS: 17 migrations, 36 company tables under RLS, app role safe; row counts and the newest activity time match production | None. The free plan's restore window is only 6 hours, so the nightly backup (above) was added for older points. The test branch was deleted afterwards. Commands: `neon branches create --project-id <id> --name restore-drill --parent <UTC time>`, then `neon connection-string <branch> --role-name neondb_owner`, then `verify-restore` against it, then `neon branches delete <branch>`. |
|             |           |                                                                                                              |                 |                                                                                                                           |                                                                                                                                                                                                                                                                                                                                                                                               |
