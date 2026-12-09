// k6 version of the lunch-rush test, for running against a deployed API.
//   k6 run -e API=https://api.example.com -e TOKENS=tokens.json tools/k6/samosa-rush.js
// tokens.json: an array of diner access tokens; ITEM: the samosa item id.
import http from 'k6/http';
import { check } from 'k6';
import { SharedArray } from 'k6/data';

const tokens = new SharedArray('tokens', () => JSON.parse(open(__ENV.TOKENS)));

export const options = {
  scenarios: {
    rush: { executor: 'per-vu-iterations', vus: tokens.length, iterations: 1, maxDuration: '30s' },
  },
  thresholds: { checks: ['rate==1'] },
};

export default function () {
  const res = http.post(
    `${__ENV.API}/cart/items`,
    JSON.stringify({ itemId: __ENV.ITEM, qty: 1, optionIds: ['mint'] }),
    { headers: { 'content-type': 'application/json', authorization: `Bearer ${tokens[__VU - 1]}` } },
  );
  check(res, { 'held or cleanly sold out': (r) => r.status === 200 || (r.status === 409 && r.json('error') === 'sold_out') });
}
