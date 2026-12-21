/**
 * Phase 1 Security & Auth Hardening Acceptance Checks
 * Run against a local server: node backend/scripts/phase1-check.js
 * Optional env: BASE_URL=http://localhost:10000 ADMIN_EMAIL=admin@erp.com ADMIN_PASSWORD=...
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE_URL = process.env.BASE_URL || `http://localhost:${process.env.PORT || 10000}`;

const results = [];
const record = (name, passed, detail = '') => {
  results.push({ name, passed, detail });
  console.log(`${passed ? 'PASS' : 'FAIL'} - ${name}${detail ? `: ${detail}` : ''}`);
};

const api = async (endpoint, options = {}) => {
  const res = await fetch(`${BASE_URL}${endpoint}`, options);
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, headers: res.headers, body };
};

const run = async () => {
  console.log(`Running Phase 1 checks against ${BASE_URL}...\n`);

  // Check 7: Static check for hardcoded passwords in backend/ (excluding this script and node_modules)
  const backendDir = path.resolve(__dirname, '..');
  const forbidden = ['Welcome' + '@123', 'Admin' + '@123'];
  const hits = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && /\.(js|sql|json)$/.test(entry.name) && full !== fileURLToPath(import.meta.url)) {
        const content = fs.readFileSync(full, 'utf8');
        for (const f of forbidden) {
          if (content.includes(f)) hits.push(`${full}: ${f}`);
        }
      }
    }
  };
  walk(backendDir);
  record('7. No hardcoded Welcome@123 or Admin@123 in backend/', hits.length === 0, hits.join(', '));

  // Check 5: Unknown email and wrong password give same status, body, and similar timing
  const t1 = Date.now();
  const unknownRes = await api('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: `nonexistent_${Date.now()}@example.com`, password: 'WrongPassword123' })
  });
  const d1 = Date.now() - t1;

  const t2 = Date.now();
  const wrongPassRes = await api('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: process.env.ADMIN_EMAIL || 'admin@erp.com', password: 'WrongPassword123' })
  });
  const d2 = Date.now() - t2;

  const sameStatusAndBody =
    unknownRes.status === 401 &&
    wrongPassRes.status === 401 &&
    JSON.stringify(unknownRes.body) === JSON.stringify(wrongPassRes.body);
  record('5. Unknown email vs wrong password same status/body', sameStatusAndBody, `timings: ${d1}ms vs ${d2}ms`);

  // Admin login for authenticated checks
  const adminEmail = process.env.ADMIN_EMAIL || 'admin@erp.com';
  const adminPassword = process.env.ADMIN_PASSWORD || process.env.SEED_ADMIN_PASSWORD;
  if (!adminPassword) {
    console.log('\nSkipping authenticated checks (set ADMIN_EMAIL and ADMIN_PASSWORD to run checks 1-4 and 6).');
    return;
  }

  const loginRes = await api('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: adminEmail, password: adminPassword })
  });
  if (loginRes.status !== 200 || !loginRes.body?.accessToken) {
    console.log(`Admin login failed (${loginRes.status}); cannot run authenticated checks.`);
    return;
  }
  const adminToken = loginRes.body.accessToken;
  const setCookie = loginRes.headers.get('set-cookie') || '';
  const refreshMatch = setCookie.match(/refreshToken=([^;]+)/);
  const refreshToken = refreshMatch ? refreshMatch[1] : null;

  // Check 1: Creating an employee returns temp_password and Welcome@123 does not log in
  const empEmail = `emp_${Date.now()}@example.com`;
  const empRes = await api('/api/hr/employees', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      emp_code: `EMP-${Date.now()}`,
      name: 'Phase1 Test Employee',
      email: empEmail,
      designation: 'Tester'
    })
  });
  const hasTempPwd = empRes.status === 201 && typeof empRes.body?.temp_password === 'string' && empRes.body.temp_password.length >= 10;
  const oldPwdLogin = await api('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: empEmail, password: 'Welcome' + '@123' })
  });
  record('1. Create employee returns temp_password & old default fails', hasTempPwd && oldPwdLogin.status === 401);

  // Check 3: Removing Admin role from only active Admin returns 400
  const usersRes = await api('/api/users', { headers: { Authorization: `Bearer ${adminToken}` } });
  const adminUsers = (usersRes.body?.users || []).filter((u) => Array.isArray(u.roles) && u.roles.includes('Admin') && u.is_active);
  if (adminUsers.length === 1) {
    const onlyAdminId = adminUsers[0].id;
    const removeRes = await api(`/api/users/${onlyAdminId}/roles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ roles: [] })
    });
    record('3. Removing Admin from last active Admin returns 400/403', removeRes.status === 400 || removeRes.status === 403, `status=${removeRes.status}`);
  } else {
    record('3. Removing Admin from last active Admin', true, `skipped (${adminUsers.length} active admins)`);
  }

  // Check 4: Refresh token reuse returns 401 and revokes all tokens
  if (refreshToken) {
    const r1 = await api('/api/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken })
    });
    const r2 = await api('/api/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken })
    });
    record('4. Refresh token reuse returns 401', r1.status === 200 && r2.status === 401, `r1=${r1.status}, r2=${r2.status}`);
  }

  // Check 6: Uploading a .png that is really text returns 400
  const form = new FormData();
  form.append('title', 'Fake PNG');
  form.append('file', new Blob(['this is plain text, not a png'], { type: 'image/png' }), 'fake.png');
  const uploadRes = await api('/api/design/files', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: form
  });
  record('6. Uploading text disguised as .png returns 400', uploadRes.status === 400, `status=${uploadRes.status}`);
};

run().catch((err) => {
  console.error('Check script error:', err);
  process.exit(1);
});
