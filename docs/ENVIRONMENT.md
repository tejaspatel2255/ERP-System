# Environment Variables

## Backend (`backend/.env` / Render)
| Variable | Required | Example | Description |
|---|---|---|---|
| `PORT` | No | `10000` | HTTP server port (default `5000`) |
| `CLIENT_URL` | Yes | `https://app.example.com` | Allowed CORS origin |
| `TRUST_PROXY` | No | `1` | Express `trust proxy` setting (`1` in prod, `false` in dev) |
| `DATABASE_URL` | Yes | `postgresql://...` | PostgreSQL / Supabase pooler connection string |
| `DB_SSL_REJECT_UNAUTHORIZED` | No | `true` | TLS verification (`true` by default) |
| `DB_SSL_CA` | No | `-----BEGIN CERTIFICATE-----...` | Optional PEM CA certificate |
| `JWT_SECRET` | Yes | `<random-64-bytes>` | Access token signing secret |
| `JWT_REFRESH_SECRET` | Yes | `<random-64-bytes>` | Refresh token signing secret |
| `SUPABASE_URL` | Yes | `https://<ref>.supabase.co` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | `<service-role-jwt>` | Supabase service role key |
| `GRN_OVER_RECEIPT_PCT` | No | `5` | Over-receipt tolerance percentage |
| `PO_APPROVAL_THRESHOLD` | No | `10000` | Fallback PO approval threshold |

## Frontend (`frontend/.env` / Vercel)
| Variable | Required | Example | Description |
|---|---|---|---|
| `VITE_API_URL` | Yes (prod) | `https://api.example.com/api` | Backend API base URL |
