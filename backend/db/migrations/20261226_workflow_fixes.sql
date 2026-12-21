-- Migration: QC Gate, Dispatch Flow, HR Leave & Attendance (Phase 6)
-- Date: 2026-12-26

-- 1. Seed qc:approve permission
INSERT INTO permissions (module_name, action) VALUES ('qc', 'approve')
ON CONFLICT (module_name, action) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.name = 'Admin' AND p.module_name = 'qc' AND p.action = 'approve'
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- 2. Partial unique index: one open (Pending) qc_final row per work order
CREATE UNIQUE INDEX IF NOT EXISTS idx_qc_final_one_pending_per_wo
ON qc_final(work_order_id)
WHERE result = 'Pending';

-- 3. Unique index: one POD per challan
CREATE UNIQUE INDEX IF NOT EXISTS idx_pod_one_per_challan
ON proof_of_delivery(challan_id);

-- 4. Holidays table for HR leave working-days calculation
CREATE TABLE IF NOT EXISTS holidays (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    date DATE UNIQUE NOT NULL,
    name VARCHAR(255) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. Weekly-off setting (comma-separated 0=Sun..6=Sat)
INSERT INTO settings (key, value) VALUES ('weekly_off_days', '0')
ON CONFLICT (key) DO NOTHING;
