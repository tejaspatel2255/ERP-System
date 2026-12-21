-- Migration: Database Indexes and Supabase RLS Deny-All (Phase 7)
-- Date: 2026-12-27

-- 1. Missing performance indexes for foreign keys and filters
CREATE INDEX IF NOT EXISTS idx_stock_transactions_item_date ON stock_transactions(item_id, date);
CREATE INDEX IF NOT EXISTS idx_grn_items_grn_item ON grn_items(grn_id, item_id);
CREATE INDEX IF NOT EXISTS idx_material_consumption_wo_item ON material_consumption(work_order_id, item_id);
CREATE INDEX IF NOT EXISTS idx_payments_invoice_id ON payments(invoice_id);
CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at ON activity_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_token_hash ON refresh_tokens(token_hash);

-- 2. Enable RLS deny-all on all public tables (server connects via postgres/service role)
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN (
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
  ) LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', r.tablename);
  END LOOP;
END $$;
