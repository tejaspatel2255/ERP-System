-- Migration: Security and Auth Hardening (Phase 1)
-- Date: 2026-12-22

-- 1. Add must_change_password to users
ALTER TABLE users
ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;

-- 2. Hash refresh tokens instead of storing plaintext
ALTER TABLE refresh_tokens
ADD COLUMN IF NOT EXISTS token_hash TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_refresh_tokens_token_hash
ON refresh_tokens(token_hash)
WHERE token_hash IS NOT NULL;

ALTER TABLE refresh_tokens
ALTER COLUMN token DROP NOT NULL;

-- Revoke all existing unhashed refresh tokens on deploy
UPDATE refresh_tokens
SET revoked_at = NOW()
WHERE revoked_at IS NULL AND token_hash IS NULL;

-- 3. Introduce 'roles' permission module
INSERT INTO permissions (module_name, action) VALUES
('roles', 'view'), ('roles', 'create'), ('roles', 'edit'), ('roles', 'delete')
ON CONFLICT (module_name, action) DO NOTHING;

-- Link new roles permissions to Admin role
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.name = 'Admin' AND p.module_name = 'roles'
ON CONFLICT (role_id, permission_id) DO NOTHING;
