-- Migration: Inventory, GRN, Stock, and Production Consumption Integrity (Phase 3)
-- Date: 2026-12-23

-- 1. Items: non-negative stock, is_active, avg_cost
ALTER TABLE items
ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE items
ADD COLUMN IF NOT EXISTS avg_cost NUMERIC(15,4) NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'items_stock_nonneg'
  ) THEN
    ALTER TABLE items ADD CONSTRAINT items_stock_nonneg CHECK (current_stock >= 0);
  END IF;
END $$;

-- 2. Stock transactions: qty > 0
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'stock_transactions_qty_pos'
  ) THEN
    ALTER TABLE stock_transactions ADD CONSTRAINT stock_transactions_qty_pos CHECK (qty > 0);
  END IF;
END $$;

-- 3. Stock Issues header & items tables
CREATE TABLE IF NOT EXISTS stock_issues (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    issue_no VARCHAR(50) UNIQUE NOT NULL,
    issue_date DATE NOT NULL DEFAULT CURRENT_DATE,
    issued_to VARCHAR(255),
    reference_type VARCHAR(50),
    reference_id UUID,
    notes TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stock_issue_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    issue_id UUID NOT NULL REFERENCES stock_issues(id) ON DELETE CASCADE,
    item_id UUID NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
    qty NUMERIC(15,4) NOT NULL CHECK (qty > 0),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Partial unique index on grn_items so one (grn_id, item_id) pair cannot repeat
CREATE UNIQUE INDEX IF NOT EXISTS idx_grn_items_unique_pair
ON grn_items(grn_id, item_id);

-- 5. Store unit_cost on material_consumption at issue time
ALTER TABLE material_consumption
ADD COLUMN IF NOT EXISTS unit_cost NUMERIC(15,4) NOT NULL DEFAULT 0;
