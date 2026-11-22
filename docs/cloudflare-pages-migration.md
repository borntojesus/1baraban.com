# Cloudflare Pages migration (prepared 2026-11-21)

Why: Netlify credits ran out on 2026-11-18 and paused the team. Pages free plan has unlimited static requests.
Checklist: `~/github/personal/AAA/cf-pages-migration-checklist.md`. Same build works on Netlify and Pages.

## What changed in the repo

- No `netlify.toml` rules to port: the site has no Netlify Forms, functions, edge functions, plugins or build env vars
  (only `NODE_VERSION=22`, set the same on Pages if it builds there; we deploy prebuilt).
- The `nitro:init` hook in `web/nuxt.config.ts` post-processes `web/dist`:
  - `_redirects`: the preset's `/* /404.html 404` rule is dropped (Pages does not accept a 404 status in
    `_redirects`; a root `404.html` is served with HTTP 404 on both hosts). Left: 5 `/go/<slug>` rules, all with
    an explicit `302` (affiliate links, no splats).
  - `_headers`: the SEO module's `X-Robots-Tag: noindex` on `/_nuxt` is removed (fleet rule: no noindex).
    Cache headers kept as generated.
  - `404.html` / `200.html`: the `noindex, nofollow` meta is removed (404 is just the HTTP code).
- Local checks on `web/dist` (43 prerendered routes, 0 link errors): all 19 sitemap URLs exist as files, canonicals
  all `https://1baraban.com/...`, 0 noindex in meta, `_headers`, `robots.txt`.

## Contact form (not on main)

Main has no form. The branch `feat/contact-form` (not merged) already posts to `https://forms.antonyuk.org/contact`
and its `sitekeys.json` has `1baraban.com`. If it is merged, HL-AGENTGW must list `1baraban.com` in `CONTACT_SITES`
and the Turnstile widget must allow the hostname `1baraban.com`. Form can only be tested on the real domain
(Origin and Turnstile hostname checks fail on `*.pages.dev` by design).

## Verified Cloudflare account and public baseline (2026-11-22)

Read-only Cloudflare `GET /zones?name=1baraban.com` confirmed active zone `bd42aef9a6ae5067b49e5bb79271f208`
under `borntojesus` (`6bdf0f7918b89392f43859b4d6aec9a8`, Howard/Stella), superseding the historical owner note in `DEPLOY.md`.
`1baraban-com` was not found. Netlify apex serves `200`, www sends `301` preserving path/query, and both CNAMEs are
DNS-only. Migadu MX remain unchanged; `contact@1baraban.com` is outside the migration. The live sitemap has 18 URLs.
Live `/ask` is `200` with `noindex, nofollow` and absent from that sitemap. Five live `/go/<slug>` paths currently
return `404`, not the `302` intended by the app. Preview restores the configured `302`s; confirm that change
explicitly with Dmytro before starting production.

## Build and operate

From the repo root, first build the pinned static source (`81deddf` was +1/−0 against freshly fetched main):

```sh
(cd web && pnpm install --frozen-lockfile --ignore-scripts && NUXT_TELEMETRY_DISABLED=1 DO_NOT_TRACK=1 pnpm run generate)
node --test deploy/pages-run.test.mjs                # fake op/fetch/deploy only; no network
/opt/homebrew/bin/node deploy/pages-run.mjs preview  # authorized operator only
```

Do not upload raw `web/dist`: `deploy/pages-bundle.mjs` assembles a copy with flat `.html` routes to preserve
slash-less canonicals, root `404.html` without the SPA fallback, and intentional `/ask` noindex and sitemap exclusion.
Production has 107 files (largest 244,436 bytes), five static affiliate rules and no Worker, Functions, or sitewide
noindex. Preview strips GTM, applies a restrictive CSP and adds noindex to HTML, assets, 302s and 404s via a
preview-only Worker. It deliberately does not block crawling in `robots.txt` so crawlers can see the noindex header.
Neither bundle includes the separate `feat/contact-form` branch. Wrangler locally verified 18/18 sitemap URLs as `200`,
exact `302` Locations without following partners, genuine custom `404`s, CSS MIME, and `/ask` and robots parity.
A Chrome loopback test also verified that the `/ask` reply renders without contacting any external service after
repairing the chat message component import. A Vue hydration warning remains, without blocking the chat.

Run the preview from the signed-in GUI session. The runner uses only Personal `my.1password.eu`, verifies the
short-lived Pages Write scope, and revokes the new token on exit. It creates the direct-upload project only if absent
(`main` production branch), deploys only `preview`, makes no custom-domain or DNS changes, then smoke-tests
`https://preview.1baraban-com.pages.dev`. Real token creation and edge behavior first get tested at that point.

After a successful real preview, explicit Dmytro approval and confirmation of the affiliate change:

```sh
/opt/homebrew/bin/node deploy/pages-run.mjs prod --confirm=1baraban.com
/opt/homebrew/bin/node deploy/pages-run.mjs rollback --confirm=1baraban.com
```

`prod` deploys `main`, smokes `https://1baraban-com.pages.dev`, saves both old CNAMEs to
`.context/1baraban-dns-rollback.json` and logs them to `.context/1baraban-pages.log`, then attaches the two domains and
switches only those web CNAMEs. A zone Single Redirect preserves www→apex, path and query on proxied DNS, except
`/.well-known/` so Pages can validate and activate www. The script stops on unexpected DNS, existing redirect rules
or attachments, and rolls back if an API call fails while attaching domains or DNS. Once DNS points to Pages it waits
up to 15 minutes for domain activation, certificates and the live smoke, and never rolls back on its own: check the
live site, then run `rollback` only if production is actually broken.
Rollback removes the rule and the two Pages domain associations, and restores the exact two former Netlify CNAMEs.
The snapshot is written once and retained; archive it manually before reattempting `prod` after an operator review.
Keep the old Netlify site for at least seven days; neither script changes Netlify, mail, analytics or Search Console.

After the cutover, release code changes with the code-only mode. It mints a Pages Write token only, requires apex
and www to be attached already, deploys the current commit to `main`, smokes `pages.dev` and then the live apex, and
makes no DNS, domain or rule changes:

```sh
/opt/homebrew/bin/node deploy/pages-run.mjs deploy --confirm=1baraban.com
```

The smoke also fails if any page links straight to a partner URL instead of `/go/*`.

Production cutover ran on 22 Nov 2026 (10:21–10:24 UTC) and passed: both Pages domains active, apex and sitemap
URLs `200` from Cloudflare, `/ask` noindex, five `/go/*` `302` with exact Locations, www and `http://` `301` to the
apex with path/query, genuine `404`s, Migadu MX unchanged. The Netlify site stays untouched until at least 29 Nov.

## Future AI on Pages

Today `/ask` prerenders and its chat runs on a local client mock; there is no SSR, ISR, Strapi or model request at
runtime. Keep the rest of the site static when introducing real chat. A same-origin `/api/chat` Pages Function
can return streamed SSE (a standalone Pages Function, or a Nuxt/Nitro server route compiled using the
`cloudflare-pages` preset supported by Nitro 2.13). The Vercel AI SDK can run on Workers with compatible providers;
the provider key belongs in a Pages secret, never Nuxt public runtime config. Cloudflare AI Gateway can front
OpenAI/Anthropic for logging, caching and rate limits; Workers AI is an option. Don't log or cache private prompts
by default. Workers CPU is 10 ms on Free and defaults to 30 s on Paid; network wait on the model isn't CPU time.
Keep Strapi on its Node host and call it over HTTP. Before porting Nuxt server code, check native modules, Node APIs,
filesystem use, and DB drivers against Workers and `nodejs_compat`; a static preview does not prove SSR/ISR parity.
