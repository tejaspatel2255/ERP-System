-- Migration: Sales, Invoicing, Payments, and Money Handling (Phase 4)
-- Date: 2026-12-24

-- 1. Line item tax_amount and HSN code
ALTER TABLE quotation_items ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(15,2) NOT NULL DEFAULT 0;
ALTER TABLE sales_order_items ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(15,2) NOT NULL DEFAULT 0;
ALTER TABLE invoice_items ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(15,2) NOT NULL DEFAULT 0;
ALTER TABLE items ADD COLUMN IF NOT EXISTS hsn_code VARCHAR(20);

-- 2. Customers payment_terms_days
ALTER TABLE customers ADD COLUMN IF NOT EXISTS payment_terms_days INT NOT NULL DEFAULT 30;

-- 3. Settings: app_timezone
INSERT INTO settings (key, value) VALUES ('app_timezone', 'Asia/Kolkata')
ON CONFLICT (key) DO NOTHING;

-- 4. Payments & Invoices constraints
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payments_amount_pos') THEN
    ALTER TABLE payments ADD CONSTRAINT payments_amount_pos CHECK (amount > 0 OR is_reversal = TRUE);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoices_paid_lte_total') THEN
    ALTER TABLE invoices ADD CONSTRAINT invoices_paid_lte_total CHECK (paid_amount <= total_amount);
  END IF;
END $$;

ALTER TABLE payments ADD COLUMN IF NOT EXISTS is_reversal BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS reversed_payment_id UUID REFERENCES payments(id) ON DELETE SET NULL;

-- 5. Partial unique indexes for duplicate/race protection
CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_order_active
ON invoices(order_id)
WHERE status <> 'Voided' AND order_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_orders_quotation_active
ON sales_orders(quotation_id)
WHERE status <> 'Cancelled' AND quotation_id IS NOT NULL;
