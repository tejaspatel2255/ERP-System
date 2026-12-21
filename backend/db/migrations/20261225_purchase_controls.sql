-- Migration: Purchase Workflow, Approval Controls, and Vendor Invoices (Phase 5)
-- Date: 2026-12-25

-- 1. PO separation of duties & extra fields
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS payment_terms VARCHAR(100);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS delivery_address TEXT;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS threshold_used NUMERIC(15,2);

-- 2. PO transition history
CREATE TABLE IF NOT EXISTS purchase_order_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    po_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    from_status VARCHAR(50),
    to_status VARCHAR(50) NOT NULL,
    actor UUID REFERENCES users(id) ON DELETE SET NULL,
    note TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Vendor invoices: unique (vendor_id, invoice_no), due_date, tds_amount
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS due_date DATE;
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS tds_amount NUMERIC(15,2) NOT NULL DEFAULT 0;
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(15,2) NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'vendor_invoices_vendor_inv_unique'
  ) THEN
    ALTER TABLE vendor_invoices ADD CONSTRAINT vendor_invoices_vendor_inv_unique UNIQUE (vendor_id, invoice_no);
  END IF;
END $$;

-- 4. Vendor payments table
CREATE TABLE IF NOT EXISTS vendor_payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id UUID NOT NULL REFERENCES vendor_invoices(id) ON DELETE CASCADE,
    amount NUMERIC(15,2) NOT NULL CHECK (amount > 0),
    payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
    mode VARCHAR(50) NOT NULL,
    reference_no VARCHAR(100),
    notes TEXT,
    recorded_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. Default invoice_tolerance_pct setting
INSERT INTO settings (key, value) VALUES ('invoice_tolerance_pct', '2')
ON CONFLICT (key) DO NOTHING;
