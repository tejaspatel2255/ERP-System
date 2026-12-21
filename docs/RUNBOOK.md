# Operations Runbook

## Uptime & Monitoring
- **Health Endpoint**: `GET /health` and `GET /ready` return `{ "status": "ok" }` (200) or `{ "status": "error" }` (500).
- **UptimeRobot**: Poll `/health` every 5 minutes; alert after 2 consecutive failures.
- **Render Logs**: Structured JSON logs via `pino` with `X-Request-Id` correlation.

## Database Backups & Restore
- **Supabase PITR / Daily Backups**: Enable Point-in-Time Recovery or schedule daily `pg_dump` to private storage.
- **Restore Drill**:
  1. Create a scratch database.
  2. Restore latest dump (`pg_restore` / `psql`).
  3. Run `npm run migrate --prefix backend` and `GET /health`.
  4. Record restore duration.

## Running Migrations in Production
```bash
npm run migrate --prefix backend
```

## Activity Logs Retention
- Archive or delete `activity_logs` older than 18 months:
  ```sql
  DELETE FROM activity_logs WHERE created_at < NOW() - INTERVAL '18 months';
  ```

## Secret Rotation
See [SECURITY.md](../SECURITY.md).
