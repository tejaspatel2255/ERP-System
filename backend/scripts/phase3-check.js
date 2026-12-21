/**
 * Phase 3 Inventory, GRN, Stock & Production Acceptance Checks
 * Run against a local server: node backend/scripts/phase3-check.js
 */
const BASE_URL = process.env.BASE_URL || `http://localhost:${process.env.PORT || 10000}`;

const api = async (endpoint, options = {}) => {
  const res = await fetch(`${BASE_URL}${endpoint}`, options);
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  return { status: res.status, body };
};

const run = async () => {
  const adminEmail = process.env.ADMIN_EMAIL || 'admin@erp.com';
  const adminPassword = process.env.ADMIN_PASSWORD || process.env.SEED_ADMIN_PASSWORD;
  if (!adminPassword) {
    console.log('Set ADMIN_EMAIL and ADMIN_PASSWORD to run Phase 3 checks.');
    return;
  }

  const loginRes = await api('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: adminEmail, password: adminPassword })
  });
  const token = loginRes.body?.accessToken;
  if (!token) {
    console.log('Admin login failed.');
    return;
  }
  const auth = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

  // 1. POST /store/items with valid data returns 201 with right unit
  const code = `P3-${Date.now()}`;
  const itemRes = await api('/api/store/items', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ item_code: code, name: 'Phase3 Item', unit: 'kg', reorder_level: 5, item_type: 'Raw Material' })
  });
  console.log(`${itemRes.status === 201 && itemRes.body?.item?.unit === 'kg' ? 'PASS' : 'FAIL'} - 1. createItem returns 201 with right unit`);
  const itemId = itemRes.body?.item?.id;
  if (!itemId) return;

  // 2. Adjust stock to 50, fire 10 parallel issues of 6 units -> 8 succeed, stock ends at 2
  await api('/api/store/adjustments', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ item_id: itemId, new_qty: 50, reason: 'Phase3 concurrency test' })
  });
  const issues = await Promise.all(
    Array.from({ length: 10 }, () =>
      api('/api/store/issue', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ items: [{ item_id: itemId, qty: 6 }] })
      })
    )
  );
  const okCount = issues.filter((r) => r.status === 201).length;
  const itemAfter = await api(`/api/store/items/${itemId}`, { headers: auth });
  const finalStock = parseFloat(itemAfter.body?.item?.current_stock);
  console.log(`${okCount === 8 && finalStock === 2 ? 'PASS' : 'FAIL'} - 2. 10 parallel issues of 6 against 50 (ok=${okCount}, stock=${finalStock})`);

  // 7. Ledger with startDate shows opening_balance
  const ledgerRes = await api(`/api/store/ledger/${itemId}?startDate=2099-01-01`, { headers: auth });
  console.log(`${ledgerRes.status === 200 && ledgerRes.body?.opening_balance === 2 ? 'PASS' : 'FAIL'} - 7. Ledger with startDate shows opening_balance`);
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
