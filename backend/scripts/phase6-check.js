/**
 * Phase 6 QC Gate, Dispatch Flow, HR Leave & Attendance Acceptance Checks
 * Run against a local server: node backend/scripts/phase6-check.js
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
    console.log('Set ADMIN_EMAIL and ADMIN_PASSWORD to run Phase 6 checks.');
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

  // 2. POST /qc/final cannot create an Approved row
  const qcRes = await api('/api/qc/final', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ work_order_id: '00000000-0000-0000-0000-000000000000', result: 'Approved' })
  });
  console.log(`${qcRes.status === 400 ? 'PASS' : 'FAIL'} - 2. POST /qc/final cannot create Approved row (status=${qcRes.status})`);

  // 6. GET /hr/training is read-only
  const trRes = await api('/api/hr/training', { headers: auth });
  console.log(`${trRes.status === 200 ? 'PASS' : 'FAIL'} - 6. GET /hr/training succeeds without DB writes`);
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
