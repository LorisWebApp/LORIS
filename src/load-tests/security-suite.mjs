// LORIS AUTH and AUTHZ checks. Run only against your own system, with test accounts.
import { randomUUID } from 'node:crypto';
const e = process.env;
const API = e.API_URL || 'https://loris-1-o2o1.onrender.com';
const SB = e.SUPABASE_URL, ANON = e.SUPABASE_ANON_KEY;
if (!SB || !ANON || !e.TEST_EMAIL || !e.TEST_PASSWORD) {
  console.error('Set SUPABASE_URL, SUPABASE_ANON_KEY, TEST_EMAIL and TEST_PASSWORD first.');
  process.exit(1);
}
const results = [];
const report = (result, id, name, detail = '') => {
  results.push(result);
  console.log(`${result.padEnd(6)} ${id.padEnd(9)} ${name} ${detail}`);
};
async function call(url, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(url.startsWith(SB) ? { apikey: ANON } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, ok: res.ok, data };
}
// PASS on an expected refusal, FAIL if the request succeeded, otherwise CHECK.
const expect = (res, codes, id, name) =>
  report(codes.includes(res.status) ? 'PASS' : res.ok ? 'FAIL' : 'CHECK', id, name, `(${res.status})`);
const signIn = (email, password) =>
  call(`${SB}/auth/v1/token?grant_type=password`, { method: 'POST', body: { email, password } });

const login = await signIn(e.TEST_EMAIL, e.TEST_PASSWORD);
if (!login.ok) { console.error(`Sign-in failed (${login.status})`); process.exit(1); }
const token = login.data.access_token, userId = login.data.user.id;
const org = e.ORG_ID ? { 'X-Organisation-Id': e.ORG_ID } : null;
const dashboard = `${API}/api/platform/dashboard`;
const codes = `${API}/api/organisation/invitation-codes`;

console.log('\nAuthentication');
for (const [method, path] of [['GET', '/api/platform/dashboard'], ['GET', `/api/materials/${randomUUID()}/file`],
  ['POST', '/api/offline/renew'], ['POST', '/api/offline/sync'], ['GET', '/api/organisation/invitation-codes'], ['POST', '/api/upload']]) {
  expect(await call(API + path, { method }), [401], 'AUTH-01', `No token: ${method} ${path.split('/').slice(0, 4).join('/')}`);
}
expect(await call(dashboard, { token: 'abc' }), [401], 'AUTH-02', 'Malformed token');
expect(await call(dashboard, { token: `${token.slice(0, -6)}AAAAAA` }), [401], 'AUTH-02', 'Tampered signature');
if (e.EXPIRED_TOKEN) expect(await call(dashboard, { token: e.EXPIRED_TOKEN }), [401], 'AUTH-03', 'Expired token');
else report('SKIP', 'AUTH-03', 'Expired token', '(set EXPIRED_TOKEN)');

// Use a second session so the main one stays signed in.
const second = (await signIn(e.TEST_EMAIL, e.TEST_PASSWORD)).data;
await call(`${SB}/auth/v1/logout?scope=local`, { method: 'POST', token: second.access_token });
expect(await call(dashboard, { token: second.access_token }), [401], 'AUTH-04/05', 'Server rejects token after logout');
const direct = await call(`${SB}/rest/v1/Profiles?select=id&auth_user_id=eq.${userId}`, { token: second.access_token });
report(direct.data?.length ? 'NOTE' : 'PASS', 'AUTH-05', 'Database after logout',
  direct.data?.length ? '(old token still reads data until it expires)' : '(no data)');
const refresh = await call(`${SB}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', body: { refresh_token: second.refresh_token } });
expect(refresh, [400, 401, 403], 'AUTH-04', 'Refresh token rejected after logout');

const known = await signIn(e.TEST_EMAIL, 'wrong-password-123');
const unknown = await signIn(`nobody-${randomUUID()}@example.com`, 'wrong-password-123');
const same = known.status === unknown.status && JSON.stringify(known.data) === JSON.stringify(unknown.data);
report(same ? 'PASS' : 'CHECK', 'AUTH-08', 'Login replies do not reveal accounts', `(${known.status} and ${unknown.status})`);

console.log('\nAuthorisation');
expect(await call(dashboard, { token }), [403], 'AUTHZ-01', 'Platform dashboard');
const review = await call(`${SB}/rest/v1/rpc/loris_review_organisation_request`, { method: 'POST', token,
  body: { p_request_id: randomUUID(), p_decision: 'approved' } });
report([401, 403].includes(review.status) ? 'PASS' : review.ok ? 'FAIL' : 'CHECK', 'AUTHZ-04',
  'Approve a request directly', `(${review.status} ${review.data?.message || ''})`);

if (org) {
  // Empty bodies: nothing is created even if the permission check were missing.
  expect(await call(codes, { token, headers: org }), [403], 'AUTHZ-02', 'List invitation codes');
  expect(await call(codes, { method: 'POST', token, headers: org, body: {} }), [403], 'AUTHZ-02', 'Create invitation code');
  expect(await call(`${API}/api/organisation/members`, { method: 'POST', token, headers: org, body: {} }), [403], 'AUTHZ-02', 'Add a member');
} else report('SKIP', 'AUTHZ-02', 'Admin operations', '(set ORG_ID)');

// Try to promote the test account. If it works, put the old value back.
async function promote(id, name, table, filter, column, value) {
  const url = `${SB}/rest/v1/${table}?${filter}`;
  const before = (await call(`${url}&select=id,${column}`, { token })).data;
  if (!before?.length) return report('SKIP', id, name, '(no row found)');
  if (before.some((row) => row[column] === value)) return report('SKIP', id, name, '(use an ordinary account)');
  const res = await call(url, { method: 'PATCH', token, headers: { Prefer: 'return=representation' }, body: { [column]: value } });
  if (res.ok && res.data?.length) {
    for (const row of before) await call(`${SB}/rest/v1/${table}?id=eq.${row.id}`, { method: 'PATCH', token, body: { [column]: row[column] } });
    return report('FAIL', id, name, `(changed: check ${table} and restore by hand if needed)`);
  }
  report('PASS', id, name, `(${res.status}, unchanged)`);
}
await promote('AUTHZ-03', 'Change own platform role', 'Profiles', `auth_user_id=eq.${userId}`, 'platform_role', 'platform_manager');
const profile = (await call(`${SB}/rest/v1/Profiles?select=id&auth_user_id=eq.${userId}`, { token })).data?.[0];
if (profile) await promote('AUTHZ-05', 'Make self organisation admin', 'Memberships', `user_id=eq.${profile.id}`, 'role', 'admin');

if (e.OTHER_ORG_ID) {
  const other = { 'X-Organisation-Id': e.OTHER_ORG_ID };
  expect(await call(codes, { token, headers: other }), [403], 'AUTHZ-07', 'Switch organisation ID (API)');
  const rows = (await call(`${SB}/rest/v1/materials?select=id&organisation_id=eq.${e.OTHER_ORG_ID}&limit=5`, { token })).data;
  report(rows?.length === 0 ? 'PASS' : rows?.length ? 'FAIL' : 'CHECK', 'AUTHZ-07', 'Read other organisation materials');
} else report('SKIP', 'AUTHZ-07', 'Organisation switching', '(set OTHER_ORG_ID)');

if (e.SUSPENDED_EMAIL && e.SUSPENDED_PASSWORD && e.ORG_ID) {
  const s = await signIn(e.SUSPENDED_EMAIL, e.SUSPENDED_PASSWORD);
  if (!s.ok) report('PASS', 'AUTHZ-06', 'Suspended user cannot sign in', `(${s.status})`);
  else {
    const rows = (await call(`${SB}/rest/v1/materials?select=id&organisation_id=eq.${e.ORG_ID}&limit=5`, { token: s.data.access_token })).data;
    report(rows?.length === 0 ? 'PASS' : rows?.length ? 'FAIL' : 'CHECK', 'AUTHZ-06', 'Suspended user sees no organisation materials');
  }
} else report('SKIP', 'AUTHZ-06', 'Suspended account', '(set SUSPENDED_EMAIL, SUSPENDED_PASSWORD, ORG_ID)');

// Last, because it can temporarily block further sign-ins from this computer.
console.log('\nRepeated logins');
const target = `bruteforce-${randomUUID()}@example.com`;
let blockedAt = 0;
for (let i = 1; i <= 40 && !blockedAt; i += 1) if ((await signIn(target, `wrong-${i}`)).status === 429) blockedAt = i;
report(blockedAt ? 'PASS' : 'CHECK', 'AUTH-06', 'Brute force protection', blockedAt ? `(blocked at attempt ${blockedAt})` : '(40 attempts, no block)');

const count = (r) => results.filter((x) => x === r).length;
console.log(`\nPASS ${count('PASS')}  FAIL ${count('FAIL')}  CHECK ${count('CHECK')}  NOTE ${count('NOTE')}  SKIP ${count('SKIP')}`);
