// Node 22+, from the repository root, with the local demo catalogue seeded.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';

const origin = 'http://127.0.0.1:8080';
const compose = (...args) => execFileSync('docker', ['compose', ...args], { encoding: 'utf8' });
const email = randomUUID() + '@example.invalid';
const password = randomUUID();
const list = '/api/products?probe=' + randomUUID();

async function request(path, options = {}, expected = 200) {
  const res = await fetch(origin + path, { signal: AbortSignal.timeout(5000), ...options });
  assert.equal(res.status, expected, path + ' returned ' + res.status);
  return res;
}

async function replicas() {
  const seen = new Set();
  for (let i = 0; i < 40 && seen.size < 2; i++) {
    seen.add((await (await request('/health')).json()).instance);
    await wait(200);
  }
  assert.deepEqual(seen, new Set(['api1', 'api2']));
  console.log('Serving:', ...seen);
}

async function storefront() {
  const html = await (await request('/')).text();
  assert.equal(await (await request('/products')).text(), html);
  const asset = html.match(/src="(\/assets\/[^"]+\.js)"/)[1];
  assert.equal((await request(asset)).headers.get('content-encoding'), 'gzip');
  assert.ok((await (await request(list)).json()).length > 0, 'Run db:seed first');
}

async function login() {
  const res = await request('/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json', origin },
    body: JSON.stringify({ email, password }),
  });
  assert.equal((await res.json()).user.role, 'ADMIN');
  return res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
}

await replicas();
await request('/metrics', {}, 404);
await request('/api/auth/login', { method: 'POST', body: 'x'.repeat(102401) }, 413);
assert.equal((await (await request('/ready')).json()).redis.status, 'ok');

// Correlate requests with API logs, even if a health probe changes rotation.
const servers = new Set();
let remaining;
for (let i = 0; i < 8 && servers.size < 2; i++) {
  const id = randomUUID();
  const res = await request(list, { headers: { 'X-Request-Id': id, 'X-Forwarded-For': '192.0.2.' + i } });
  assert.equal(res.headers.get('x-cache'), i ? 'HIT' : 'MISS');
  const current = Number(res.headers.get('ratelimit-remaining'));
  if (i) assert.equal(current, remaining - 1);
  remaining = current;
  const line = compose('logs', '--tail=30', 'api1', 'api2').split('\n').find(l => l.includes(id));
  const server = line.match(/api[12]/)[0];
  servers.add(server);
  console.log(server, res.headers.get('x-cache'), remaining);
}
assert.equal(servers.size, 2);
// A fresh email gets one shared ten-attempt window, even with forged IPs.
const missing = randomUUID() + '@example.invalid';
for (let i = 0; i <= 10; i++) {
  await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '192.0.2.' + i },
    body: JSON.stringify({ email: missing, password }),
  }, i < 10 ? 401 : 429);
}
console.log('Shared auth limit: attempt 11 blocked');
await storefront();

// Scope the temporary fixture and its cleanup to the local Compose database.
process.env.PROBE_EMAIL = email;
process.env.PROBE_PASSWORD = password;
const fixture = (operation) => compose('exec', '-T', '-e', 'PROBE_EMAIL', '-e', 'PROBE_PASSWORD', 'api2', 'node', '--input-type=module', '-e', `
  import { PrismaClient } from '@prisma/client';
  import bcrypt from 'bcryptjs';
  const url = new URL(process.env.DATABASE_URL);
  if (url.hostname !== 'postgres' || url.pathname !== '/crag') throw Error('Local demo DB required');
  const db = new PrismaClient();
  const email = process.env.PROBE_EMAIL;
  ${operation}
  await db.$disconnect();
`);
fixture("await db.user.create({data:{email,role:'ADMIN',passwordHash:await bcrypt.hash(process.env.PROBE_PASSWORD,10)}})");
try {
  const cookie = await login();
  try {
    compose('stop', 'api1');
    assert.equal((await (await request('/health')).json()).instance, 'api2');
    await storefront();
    await request('/api/admin/stats', { headers: { cookie } });
    await request('/api/admin/stats', { headers: { cookie: await login() } });
    console.log('api2 alone: SPA, products, existing session and new admin login passed');
  } finally {
    compose('start', 'api1');
  }
  await replicas();
  await request('/api/admin/stats', { headers: { cookie } });
} finally {
  fixture('await db.user.delete({where:{email}})');
}
