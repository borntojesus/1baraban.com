import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { apex, generate, scratch, smoke } from './pages-bundle.mjs';
import { cutover, rollback } from './pages-cutover.mjs';

export const account = '6bdf0f7918b89392f43859b4d6aec9a8';
export const zone = 'bd42aef9a6ae5067b49e5bb79271f208';
const personal = 'my.1password.eu';
const mintItem = 'eerer7knz6nu55md2xstrzf2ze';
export const project = '1baraban-com';
export const subdomain = `${project}.pages.dev`;
const tokens = `/accounts/${account}/tokens`;
export const projectPath = `/accounts/${account}/pages/projects/${project}`;
const pagesWrite = '8d28297797f24fb8a0c332fe0866ec89';
const dnsWrite = '4755a26eedb94da69e1066d98aa820be';
const redirectWrite = '74e1036f577a48528b78d2413b40538d';
const root = fileURLToPath(new URL('../', import.meta.url));
// Commit recorded with the deployment.
const baseSha = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout?.trim();
const rollbackFile = join(scratch, '1baraban-dns-rollback.json');
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

const spawn = (bin, args, options = {}) => spawnSync(bin, args, {
  cwd: root, timeout: 20_000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options,
});

function readMint(op) {
  const result = op(['item', 'get', mintItem, '--account', personal, '--vault', 'Personal', '--fields', 'label=credential', '--reveal', '--format=json']);
  assert.equal(result.status, 0, '1Password Personal unavailable; run in signed-in GUI session');
  let field;
  try { field = JSON.parse(result.stdout); } catch { throw Error('Invalid Personal credential response'); }
  const text = (Array.isArray(field) ? field[0] : field)?.value?.trim();
  assert(typeof text === 'string' && text.length >= 20, 'Personal mint credential missing');
  return text;
}

const api = (fetcher, credential) => async (path, method = 'GET', body, absent) => {
  let r, x;
  try {
    r = await fetcher(`https://api.cloudflare.com/client/v4${path}`, {
      method, redirect: 'error', signal: AbortSignal.timeout(20_000),
      headers: { Authorization: `Bearer ${credential}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    x = await r.json();
  } catch { throw Error(`${method} ${path}: request/JSON failure`); }
  const codes = (x.errors ?? []).map(({ code }) => Number(code));
  if (r.status === 404 && absent && codes.includes(absent)) return null;
  if (!r.ok || x.success !== true) throw Error(`${method} ${path}: HTTP ${r.status}, CF ${codes.join(',')}`);
  return x.result;
};

export async function run(mode, { confirm, op = (args) => spawn('/opt/homebrew/bin/op', args), fetcher = fetch,
  deploy = (dir, branch, token) => {
    // Do not forward pre-existing global API keys, 1Password session env, or app secrets.
    const env = Object.fromEntries(['PATH', 'HOME', 'USER', 'TMPDIR', 'LANG'].filter((key) => process.env[key]).map((key) => [key, process.env[key]]));
    const child = spawn('/opt/homebrew/bin/npx', ['--yes', 'wrangler@4.166.0', 'pages', 'deploy', dir,
      '--project-name', project, '--branch', branch, '--commit-hash', baseSha, '--commit-dirty=true'], {
      timeout: 600_000, maxBuffer: 32 * 1024 * 1024, env: { ...env, CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token,
        WRANGLER_SEND_METRICS: 'false', WRANGLER_LOG: 'error', CI: '1' },
    });
    assert.equal(child.status, 0, 'Wrangler deploy failed (output withheld; verify Pages token capability, runtime and npm access)');
  }, build = generate, verify = smoke, sleep = delay,
  audit = (event) => {
    const line = JSON.stringify({ at: new Date().toISOString(), ...event });
    appendFileSync(join(scratch, '1baraban-pages.log'), `${line}\n`, { mode: 0o600 });
    console.log(line);
  }, save = (state) => writeFileSync(rollbackFile, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600, flag: 'wx', flush: true }),
  load = () => JSON.parse(readFileSync(rollbackFile, 'utf8')),
} = {}) {
  assert(['preview', 'deploy', 'prod', 'rollback'].includes(mode),
    'Usage: node deploy/pages-run.mjs preview | deploy|prod|rollback --confirm=1baraban.com');
  assert(mode === 'preview' ? !confirm : confirm === `--confirm=${apex}`, 'Owner authorization required for deploy, prod or rollback');
  const preview = mode === 'preview';
  // deploy: code-only release to main after cutover; Pages Write only, no DNS or domain changes.
  const pagesOnly = preview || mode === 'deploy';
  assert.match(baseSha ?? '', /^[0-9a-f]{40}$/, 'Cannot read the current commit');
  const snapshot = mode === 'rollback' ? load() : undefined;
  const bundle = mode === 'rollback' ? undefined : build(preview);
  if (bundle) audit({ step: 'bundle', mode, sha: baseSha, digest: bundle.digest, files: bundle.files, maxBytes: bundle.maxBytes });

  const mint = api(fetcher, readMint(op));
  // Guard against deleting yesterday's deployment or refreshing an unrelated token.
  const policies = [{ effect: 'allow', resources: { [`com.cloudflare.api.account.${account}`]: '*' },
    permission_groups: [{ id: pagesWrite }] }];
  if (!pagesOnly) policies.push({ effect: 'allow', resources: { [`com.cloudflare.api.account.zone.${zone}`]: '*' },
    permission_groups: [{ id: dnsWrite }, { id: redirectWrite }] });
  const exp = new Date(Date.now() + (pagesOnly ? 30 : 60) * 60_000).toISOString().replace(/\.\d+Z$/, 'Z');
  const created = await mint(tokens, 'POST', { name: `1baraban-${mode}-${randomUUID()}`, expires_on: exp, policies });
  const id = created?.id;
  assert(/^[0-9a-f]{32}$/.test(id ?? ''), 'Mint failed to return a valid new token ID');
  try {
    assert(typeof created.value === 'string' && created.value.length >= 20, 'Mint did not return a usable value');
    const tokenInfo = await mint(`${tokens}/${id}`);
    assert(tokenInfo.status === 'active' && Date.parse(tokenInfo.expires_on) === Date.parse(exp), 'Unexpected token lifetime');
    assert.equal(tokenInfo.policies?.length, policies.length, 'Unexpected policy count');
    for (const policy of policies) {
      const [resource] = Object.keys(policy.resources);
      const actual = tokenInfo.policies.find((p) => p.effect === 'allow' && p.resources?.[resource] === '*');
      assert.equal(Object.keys(actual?.resources ?? {}).length, 1, 'Unexpected token resources');
      assert.deepEqual(actual.permission_groups.map((g) => g.id).sort(), policy.permission_groups.map((g) => g.id).sort(), 'Unexpected token permissions');
    }
    const cf = api(fetcher, created.value);
    const active = await cf(`${tokens}/verify`);
    assert(active.status === 'active' && active.id === id, 'Fresh Pages token did not verify');
    audit({ step: 'scoped token verified', expires: exp });

    let p = await cf(projectPath, 'GET', undefined, 8000007);
    if (!p && preview) {
      await cf(`/accounts/${account}/pages/projects`, 'POST', { name: project, production_branch: 'main' });
      audit({ step: 'project created', name: project, productionBranch: 'main' });
      p = await cf(projectPath);
    }
    assert(p && p.name === project && p.production_branch === 'main' && p.subdomain === subdomain && p.source == null,
      'Expected the site’s direct-upload Pages project with production branch main');
    if (mode === 'rollback') return await rollback({ cf, snapshot, audit, fetcher });
    if (mode === 'deploy') {
      assert.deepEqual([...(p.domains ?? [])].sort(), [subdomain, apex, `www.${apex}`].sort(), 'deploy expects the completed cutover (apex and www attached)');
    } else {
      assert((p.domains ?? []).every((d) => d === subdomain), 'Custom domains already attached; stopping before deployment');
    }
    const branch = preview ? 'preview' : 'main';
    const url = `https://${preview ? 'preview.' : ''}${subdomain}`;
    await deploy(bundle.dir, branch, created.value);
    audit({ step: 'deployed', branch, url });
    for (let i = 0; ; i++) {
      try { await verify(url, bundle, { preview, fetcher }); break; }
      catch (e) { if (i >= 8) throw e; await sleep(5000); }
    }
    audit({ step: 'Pages smoke passed', branch, url, sitemap: bundle.sitemap.length, redirects: Object.keys(bundle.redirects).length });
    if (mode === 'prod') await cutover({ cf, audit, save, fetcher, sleep, verify, bundle });
    if (mode === 'deploy') {
      const live = `https://${apex}`;
      for (let i = 0; ; i++) {
        try { await verify(live, bundle, { live: true, fetcher }); break; }
        catch (e) { if (i >= 8) throw e; await sleep(10_000); }
      }
      audit({ step: 'live smoke passed', url: live });
    }
  } finally {
    // Even if revoke fails the verified token has a bounded lifetime.
    try { await mint(`${tokens}/${id}`, 'DELETE'); audit({ step: 'scoped token revoked' }); }
    catch { audit({ step: 'scoped token revoke failed; expires automatically', expires: exp }); }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , mode, confirm, ...extra] = process.argv;
  try {
    assert(!extra.length, 'Unexpected extra arguments');
    mkdirSync(scratch, { recursive: true });
    await run(mode, { confirm });
  } catch (error) {
    // Never print subprocess stderr, arbitrary response bodies, or the error cause.
    console.error(JSON.stringify({ ok: false, error: error.message }));
    process.exitCode = 1;
  }
}