// Builds and deploys SEREIN to Netlify from this pnpm monorepo.
//
// Netlify CLI's workspace picker does not accept the repository root as a project, so this
// script builds everything first, stages the publish folder and functions in a standalone
// directory, and deploys that with the CLI (no monorepo prompt).
//
// Usage:
//   NETLIFY_SITE_ID=<site-id> pnpm deploy:netlify
// Uses the Netlify CLI login already stored on this machine (npx netlify-cli login once).
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const siteId = process.env.NETLIFY_SITE_ID ?? 'cc5b03ec-b816-49c8-a1a3-626ae4b2c784';
const siteUrl = process.env.NUXT_PUBLIC_SITE_URL ?? 'https://serein-studio.netlify.app';
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', cwd: root, shell: process.platform === 'win32', ...options });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

console.log('1/3 Building API, Netlify function bundle and static SPA...');
run('pnpm', ['build:netlify'], { env: { ...process.env, NUXT_SPA: 'true', NUXT_PUBLIC_SITE_URL: siteUrl } });

const publishDir = resolve(root, 'apps/web/.output/public');
const functionsDir = resolve(root, 'netlify/functions-dist');
if (!existsSync(resolve(publishDir, 'index.html'))) {
  console.error('Missing apps/web/.output/public/index.html. The web generate step did not produce a SPA shell.');
  process.exit(1);
}

console.log('2/3 Staging deploy files...');
// Staged outside the repository so Netlify CLI does not treat the parent git repo as the site root.
const staging = join(tmpdir(), 'serein-netlify-staging');
rmSync(staging, { recursive: true, force: true });
mkdirSync(staging, { recursive: true });
cpSync(publishDir, resolve(staging, 'dist'), { recursive: true });
cpSync(functionsDir, resolve(staging, 'functions'), { recursive: true });
const netlifyToml = readFileSync(resolve(root, 'netlify.toml'), 'utf8')
  .replace('publish = "apps/web/.output/public"', 'publish = "dist"')
  .replace('directory = "netlify/functions-dist"', 'directory = "functions"');
writeFileSync(resolve(staging, 'netlify.toml'), netlifyToml);

console.log('3/3 Deploying to Netlify...');
run(
  npx,
  [
    '--yes',
    'netlify-cli@latest',
    'deploy',
    '--prod',
    '--no-build',
    '--site',
    siteId,
    '--dir',
    resolve(staging, 'dist'),
    '--functions',
    resolve(staging, 'functions'),
    '--message',
    `CLI deploy ${new Date().toISOString()}`,
  ],
  { cwd: staging },
);
