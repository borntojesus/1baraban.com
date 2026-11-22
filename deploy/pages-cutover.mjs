import assert from 'node:assert/strict';
import { apex, www } from './pages-bundle.mjs';

const zone = 'bd42aef9a6ae5067b49e5bb79271f208';
const account = '6bdf0f7918b89392f43859b4d6aec9a8';
const subdomain = '1baraban-com.pages.dev';
const domainsPath = `/accounts/${account}/pages/projects/1baraban-com/domains`;
const recordsPath = `/zones/${zone}/dns_records`;
const rulesetsPath = `/zones/${zone}/rulesets`;
const phase = 'http_request_dynamic_redirect';
const phasePath = `${rulesetsPath}/phases/${phase}/entrypoint`;
const ref = '1baraban_pages_www_to_apex';
const rule = {
  ref, enabled: true, description: '1baraban Pages: www to apex',
  // Leave ACME/DCV paths alone so Pages can validate and activate www.
  expression: `(http.host eq "${www}" and not starts_with(http.request.uri.path, "/.well-known/"))`, action: 'redirect',
  action_parameters: { from_value: { status_code: 301, preserve_query_string: true,
    target_url: { expression: `concat("https://${apex}", http.request.uri.path)` } } },
};
const expected = { [apex]: 'apex-loadbalancer.netlify.com', [www]: '1baraban.netlify.app' };
const pair = [apex, www];
const target = (r) => r?.type === 'CNAME' && r.content === subdomain;
const old = (r, host) => r?.type === 'CNAME' && r.content === expected[host] && r.proxied === false;
const mail = (records) => records.filter((r) => ['MX', 'TXT', 'CAA'].includes(r.type)).map(({ id, name, type, content, priority, ttl }) => ({ id, name, type, content, priority, ttl })).sort((a, b) => a.id.localeCompare(b.id));
const snapshotRecord = ({ id, name, type, content, proxied, ttl, comment, tags, settings }) => ({ id, name, type, content, proxied, ttl, comment, tags, settings });
const recordBody = ({ id: _id, ...body }) => body;
const ownedRule = (ruleResult) => ruleResult?.ref === ref && ruleResult.expression === rule.expression && ruleResult.action === 'redirect' &&
  ruleResult.action_parameters?.from_value?.target_url?.expression === rule.action_parameters.from_value.target_url.expression;

async function readDns(cf, host) {
  const rows = await cf(`${recordsPath}?name.exact=${encodeURIComponent(host)}&per_page=100`);
  assert(Array.isArray(rows) && rows.length < 100 && rows.every((r) => r.name === host), `Unexpected DNS response for ${host}`);
  const web = rows.filter((r) => ['A', 'AAAA', 'CNAME'].includes(r.type));
  assert(web.length < 2, `Multiple web DNS records at ${host}`);
  return { web: web[0], mail: mail(rows) };
}

async function checkWWW(fetcher, after, proxied) {
  for (const path of ['/', '/about?pages_smoke=1']) {
    const r = await fetcher(`https://${www}${path}`, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
    assert.equal(r.status, 301, `www ${path} ${after}`);
    assert.equal(r.headers.get('location'), `https://${apex}${path}`, `www ${path} Location ${after}`);
    if (proxied) assert(r.headers.has('cf-ray') && !r.headers.has('x-nf-request-id'), 'www not canonicalized at Cloudflare');
    await r.body?.cancel();
  }
}

export async function cutover({ cf, audit, save, fetcher, sleep, verify, bundle }) {
  const existingDomains = await cf(domainsPath);
  assert(Array.isArray(existingDomains) && existingDomains.length === 0, 'Expected zero existing custom domains');
  const priorRuleset = await cf(phasePath, 'GET', undefined, 10003);
  assert(!priorRuleset?.rules?.length, 'Existing zone redirect rules need manual review before cutover');
  const byHost = Object.fromEntries(await Promise.all(pair.map(async (host) => [host, await readDns(cf, host)])));
  for (const host of pair) assert(old(byHost[host].web, host), `DNS at ${host} no longer matches Netlify baseline`);
  assert.deepEqual(byHost[apex].mail.filter((row) => row.type === 'MX').map((row) => row.content).sort(), ['aspmx1.migadu.com', 'aspmx2.migadu.com']);
  const snapshot = { zone, subdomain, domains: pair, previous: Object.fromEntries(pair.map((host) => [host,
    { web: snapshotRecord(byHost[host].web), mail: byHost[host].mail }])), priorRulesetId: priorRuleset?.id ?? null };
  // Create once, and flush before touching custom domains/DNS. Also write the
  // previous record state to the operator log for an independent manual recovery.
  save(snapshot);
  audit({ step: 'saved rollback snapshot', dns: Object.fromEntries(pair.map((host) => [host, snapshot.previous[host].web])) });
  try {
    for (const host of pair) {
      await cf(domainsPath, 'POST', { name: host });
      const record = (await readDns(cf, host)).web;
      // Pages may add the CNAME automatically. Otherwise replace only the old,
      // validated Netlify CNAME, never MX/TXT/DKIM or unrelated records.
      if (old(record, host) || (target(record) && !record.proxied)) {
        assert.equal(record.name, host);
        await cf(`${recordsPath}/${record.id}`, 'PATCH', { content: subdomain, proxied: true, ttl: 1 });
      } else if (!record) {
        await cf(recordsPath, 'POST', { type: 'CNAME', name: host, content: subdomain, proxied: true, ttl: 1 });
      } else {
        assert(target(record) && record.proxied, `Unexpected DNS during attach: ${host}`);
      }
      audit({ step: 'custom domain attached and DNS pointed to Pages', host });
    }
    if (priorRuleset) await cf(`${rulesetsPath}/${priorRuleset.id}/rules`, 'POST', rule);
    else await cf(rulesetsPath, 'POST', { name: '1baraban zone URL redirects', kind: 'zone', phase, rules: [rule] });
    audit({ step: 'www redirect rule added', ref });
  } catch (e) {
    audit({ step: 'cutover aborted; restoring Netlify', reason: e.message });
    await rollback({ cf, snapshot, audit });
    throw e;
  }
  // DNS now points to Pages. Domain activation and certificates can take a while:
  // wait up to 15 minutes and never roll back automatically from here. Check the
  // live site by hand before `rollback --confirm=1baraban.com`.
  for (let i = 0; ; i++) {
    try {
      for (const host of pair) {
        assert.equal((await cf(`${domainsPath}/${host}`)).status, 'active', `${host} Pages domain pending`);
        const live = await readDns(cf, host);
        assert(target(live.web) && live.web.proxied);
        assert.deepEqual(live.mail, snapshot.previous[host].mail);
      }
      await verify(`https://${apex}`, bundle, { live: true, fetcher });
      await checkWWW(fetcher, 'on Pages', true);
      break;
    } catch (e) {
      if (i >= 89) {
        audit({ step: 'production smoke not passing yet; no automatic rollback', reason: e.message });
        throw e;
      }
      await sleep(10_000);
    }
  }
  audit({ step: 'production smoke passed', url: `https://${apex}`, www: '301, path/query preserved', mail: 'unchanged' });
}

export async function rollback({ cf, snapshot, audit, fetcher }) {
  assert(snapshot?.zone === zone && snapshot.subdomain === subdomain);
  assert.deepEqual(snapshot.domains, pair);
  for (const host of pair) assert(old(snapshot.previous[host].web, host) && snapshot.previous[host].web.name === host);

  // Fail closed if DNS or mail changed independently after the snapshot.
  for (const host of pair) {
    const current = await readDns(cf, host);
    assert(!current.web || old(current.web, host) || target(current.web), `Unexpected current DNS at ${host}`);
    assert.deepEqual(current.mail, snapshot.previous[host].mail, `Mail/verification DNS at ${host} changed; review manually`);
  }
  const active = await cf(phasePath, 'GET', undefined, 10003);
  const special = (active?.rules ?? []).filter((r) => r.ref === ref);
  assert(special.length <= 1 && special.every(ownedRule), 'The www rule changed independently');
  if (special[0]) await cf(`${rulesetsPath}/${active.id}/rules/${special[0].id}`, 'DELETE');

  const links = await cf(domainsPath);
  for (const host of pair) {
    if (links.some((r) => r.name === host)) await cf(`${domainsPath}/${host}`, 'DELETE');
    const { web } = await readDns(cf, host);
    const original = snapshot.previous[host].web;
    if (!web) await cf(recordsPath, 'POST', recordBody(original));
    else {
      assert(old(web, host) || target(web), `Unknown record after detach: ${host}`);
      await cf(`${recordsPath}/${web.id}`, 'PATCH', recordBody(original));
    }
    const restored = await readDns(cf, host);
    assert(old(restored.web, host) && restored.web.ttl === original.ttl, `DNS not restored at ${host}`);
    assert.deepEqual(restored.mail, snapshot.previous[host].mail);
    audit({ step: 'restored Netlify DNS record', host, content: original.content, proxied: original.proxied, ttl: original.ttl });
  }
  if (fetcher) {
    const r = await fetcher(`https://${apex}/`, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
    const restored = r.status === 200 && r.headers.has('x-nf-request-id');
    await r.body?.cancel();
    if (restored) await checkWWW(fetcher, 'after rollback', false);
    else audit({ step: 'DNS restored; HTTP propagation not yet confirmed' });
  }
}