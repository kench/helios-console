# helios-console

The web UI for the Helios Control API: devices, their streams and Wi-Fi, for operators. A
single-page app (React Router 8 with server rendering off, Vite, Tailwind), served as static files
from S3 through CloudFront by helios-cloud's `ConsoleStack`.

It started from the files of
[kench/soba-services-website](https://github.com/kench/soba-services-website) at `0ba90c3`.

## How it works

- **Settings:** `/config.json`, which helios-cloud writes beside the site at deploy time: the
  Control API for browsers (`apiUrl`) and the sign-in client (`auth`). See
  `config.example.json`.
- **On a board** (Helios's web module, LLD 13): the board serves this site and its own
  `/config.json`, `{"apiUrl": "", "auth": {"kind": "device"}, "name": "<board>"}`. The console then
  asks for the board's device password instead of Google or Twitch, and calls the board's local
  Control API (same paths and JSON, one device) with its HttpOnly session cookie; every change
  carries `X-Helios-Request: 1`. The board's console is plain HTTP, and the sign-in form says so.
- **Sign-in** (`app/auth.ts`): kench/identity-provider's managed login (Google or Twitch), with
  OAuth 2.0's authorization code grant and PKCE. Each sign-in asks for the Control API as RFC
  8707's `resource`, so the access token is for that API only. Tokens stay in this tab's session
  storage; the refresh token is revoked on sign-out.
- **API** (`app/api/client.ts`): the Control API for browsers with the access token. Its types
  (`app/api/schema.d.ts`) are generated from the contract's `api/HeliosControl.openapi.json`
  (helios-contract's release asset) with `npm run api:types`; CI checks they match.
- **Pages:** devices (`/`), a device's streams (`/devices/<id>`), a stream's metrics
  (`/devices/<id>/streams/<stream>/metrics`, LLD 15: charts drawn with uPlot), and the sign-in
  callback (`/auth/callback`).

## Develop

```sh
npm ci
cp config.example.json public/config.json   # fill in from helios-cloud's and identity-provider's outputs
npm run dev        # http://localhost:5173 (allowed by the API's CORS and the sign-in client)
npm run typecheck
npm run build      # the site, in build/client
```

To update the API, replace `api/HeliosControl.openapi.json` with a newer contract release's and
run `npm run api:types`.

Needs Node.js 24 or newer.

## Deploying

helios-cloud has this repository as a submodule, builds it in its deploy workflow and uploads
`build/client`. To ship a change: merge it here, bump the submodule in helios-cloud, then deploy
helios-cloud.

## On the boards: the helios-console package

The boards serve the console from the Debian package `helios-console` (`Architecture: all`, the
site in `/usr/share/helios-console/`), which Helios's web module serves (LLD 13).
`.github/scripts/build-deb.sh` packs `build/client` at `package.json`'s version; CI builds it on
every PR.

To release: bump `version` in `package.json` (and `package-lock.json`, `npm version <v>
--no-git-tag-version`) and regenerate the SBOM (`sbom.cdx.json`, with `.github/scripts/sbom.sh`)
in a PR, merge it, then push the tag `v<version>` on its merge commit.
`release.yml` builds the package, attaches it to a GitHub release, and publishes it to the
`console` suite of the Helios APT repository once the repository's settings name helios-cloud's
publisher role (see the workflow's header). The boards' source:

```
deb [arch=arm64 signed-by=/usr/share/keyrings/helios-console-archive-keyring.gpg] https://<apt>/ console main
```
