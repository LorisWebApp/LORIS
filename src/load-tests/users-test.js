// Simulates signed-in users browsing the catalogue and opening PDFs.
import http from 'k6/http';
import { check, sleep, fail } from 'k6';

const API = 'https://loris-1-o2o1.onrender.com';
const { SUPABASE_URL, SUPABASE_ANON_KEY, TEST_EMAIL, TEST_PASSWORD } = __ENV;

export const options = {
  stages: [
    { duration: '30s', target: 5 },
    { duration: '1m', target: 10 },
    { duration: '1m', target: 25 },
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{name:catalogue}': ['p(95)<2000'],
    'http_req_duration{name:open_pdf}': ['p(95)<2000'],
  },
};

const dbHeaders = (token) => ({ apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` });
const catalogueUrl = () =>
  `${SUPABASE_URL}/rest/v1/materials?select=id,title,organisation_id,file_url&status=eq.published&limit=50`;

// Runs once: sign in and find the PDFs this account can read.
export function setup() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !TEST_EMAIL || !TEST_PASSWORD) fail('Set the four variables first.');
  const login = http.post(
    `${SUPABASE_URL}/auth/v1/token?grant_type=password`,
    JSON.stringify({ email: TEST_EMAIL, password: TEST_PASSWORD }),
    { headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' } },
  );
  if (login.status !== 200) fail(`Sign-in failed: ${login.status} ${login.body}`);
  const token = login.json('access_token');

  const list = http.get(catalogueUrl(), { headers: dbHeaders(token) });
  if (list.status !== 200) fail(`Catalogue failed: ${list.status} ${list.body}`);
  const pdfs = list.json().filter((m) => /\.pdf($|\?)/i.test(m.file_url));
  if (!pdfs.length) fail('This account has no PDF materials to open.');
  return { token, pdfs };
}

// Each virtual user repeats this.
export default function ({ token, pdfs }) {
  const list = http.get(catalogueUrl(), { headers: dbHeaders(token), tags: { name: 'catalogue' } });
  check(list, { 'catalogue loaded': (r) => r.status === 200 });
  sleep(2 + Math.random() * 3); // the user looks through the list

  const material = pdfs[Math.floor(Math.random() * pdfs.length)];
  const headers = { Authorization: `Bearer ${token}`, Range: 'bytes=0-262143' }; // first piece of the PDF
  if (material.organisation_id !== null) headers['X-Organisation-Id'] = String(material.organisation_id);
  const file = http.get(`${API}/api/materials/${material.id}/file`, { headers, tags: { name: 'open_pdf' } });
  check(file, { 'PDF opened': (r) => r.status === 200 || r.status === 206 });
  if (file.status >= 400) console.log(`open_pdf got ${file.status}`);
  sleep(3 + Math.random() * 5); // the user reads
}
