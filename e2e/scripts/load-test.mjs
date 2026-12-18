// Read-only load test against a running or deployed SEREIN site.
// Usage: node e2e/scripts/load-test.mjs https://serein-studio.netlify.app [--requests 200] [--concurrency 8]
// Measures latency percentiles and status mix for public read endpoints only. No writes, no logins.
const args = process.argv.slice(2);
const base = (args.find((a) => !a.startsWith('--')) ?? 'http://localhost:3000').replace(/\/$/, '');
function flag(name, fallback) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? Number(args[i + 1]) : fallback;
}
const totalRequests = flag('requests', 200);
const concurrency = flag('concurrency', 8);

const paths = [
  '/api/v1/public/products?limit=12',
  '/api/v1/public/services',
  '/api/v1/public/business',
  '/api/v1/public/product-categories',
  '/',
];

let issued = 0;
const latencies = [];
const statuses = new Map();
const failures = [];
const started = performance.now();

async function worker() {
  while (issued < totalRequests) {
    const id = issued++;
    const path = paths[id % paths.length];
    const t0 = performance.now();
    try {
      const res = await fetch(`${base}${path}`, { headers: { 'user-agent': 'serein-load-test/1.0' } });
      await res.arrayBuffer();
      latencies.push(performance.now() - t0);
      statuses.set(res.status, (statuses.get(res.status) ?? 0) + 1);
      if (res.status >= 400) failures.push(`${res.status} ${path}`);
    } catch (error) {
      latencies.push(performance.now() - t0);
      statuses.set('network-error', (statuses.get('network-error') ?? 0) + 1);
      failures.push(`${path}: ${error.message}`);
    }
  }
}

await Promise.all(Array.from({ length: concurrency }, () => worker()));
const elapsed = (performance.now() - started) / 1000;
latencies.sort((a, b) => a - b);
const pct = (p) => latencies[Math.min(latencies.length - 1, Math.floor((p / 100) * latencies.length))] ?? 0;
const total = latencies.length;
const failuresCount = statuses.get('network-error') ?? 0;

console.log(`target      ${base}`);
console.log(`requests    ${total} (concurrency ${concurrency}) in ${elapsed.toFixed(2)} s = ${(total / elapsed).toFixed(1)} req/s`);
console.log(`latency ms  p50 ${pct(50).toFixed(0)} · p90 ${pct(90).toFixed(0)} · p95 ${pct(95).toFixed(0)} · p99 ${pct(99).toFixed(0)} · max ${pct(100).toFixed(0)}`);
console.log(`statuses    ${[...statuses.entries()].map(([k, v]) => `${k}=${v}`).join(' ')}`);
const ok = [...statuses.entries()].filter(([k]) => k === 200).reduce((n, [, v]) => n + v, 0);
console.log(`ok 200      ${ok}/${total} (${((ok / total) * 100).toFixed(1)}%)`);
if (failures.length) console.log('sample failures:', failures.slice(0, 5).join(' | '));
process.exit(ok / total >= 0.95 ? 0 : 1);
