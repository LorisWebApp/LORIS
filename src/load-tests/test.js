import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = { vus: 25, duration: '60s' };

export default function () {
  const res = http.get('https://loris-1-o2o1.onrender.com/health'); // your address
  check(res, { 'status is 200': (r) => r.status === 200 });
  if (res.status !== 200 && __ITER === 0) console.log(`Got status ${res.status}`);
  sleep(1);
}