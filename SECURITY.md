# Security Policy

## Secret Management
- **Never commit secrets** (`.env`, API keys, database passwords, JWT secrets, or service role keys) to Git.
- Always keep `.env` files listed in `.gitignore`.

## Rotating Secrets

### 1. JWT Secrets (`JWT_SECRET`, `JWT_REFRESH_SECRET`)
1. Generate two new 64-byte random strings (e.g., `node -e "console.log(require('crypto').randomBytes(64).toString('base64'))"`).
2. Update `JWT_SECRET` and `JWT_REFRESH_SECRET` in your hosting environment (Render) and local `backend/.env`.
3. Restart the backend. Existing access tokens will expire within 15 minutes, and existing refresh tokens will be invalidated.

### 2. Database Password (`DATABASE_URL`)
1. Reset the database password in the Supabase Dashboard (**Project Settings -> Database**).
2. Update `DATABASE_URL` in Render and local `backend/.env`.
3. Restart the backend.

### 3. Supabase Keys (`SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`)
1. Rotate the keys in the Supabase Dashboard (**Project Settings -> API**).
2. Update `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_ANON_KEY` in Render and local `backend/.env`.
3. Restart the backend.
