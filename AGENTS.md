# AGENTS.md: helios-console

The web UI for the Helios Control API (`README.md`). The workspace's `AGENTS.md` (one level up,
in `~/workspace/helios`) has the shared rules; these are this repository's own.

## Layout

```
app/            React Router 8 app, server rendering off (react-router.config.ts)
app/routes/     one file per page; app/routes.ts lists them
public/         copied as-is into build/client
sbom.cdx.json   the CycloneDX SBOM, from .github/scripts/sbom.sh (checked by sbom.yml)
```

## Check your work

```sh
npm ci && npm run typecheck && npm run build && npm audit
```

CI runs these on every PR, plus a Conventional Commits check on the title and commits.

## Rules

- Agents work on the `claude` branch (owner, 2026-11-27) and open PRs from it; never commit to
  `main` directly. Commits and PRs have the owner's standing OK (2026-12-19); merging stays with
  the owner.
- SBOM: `sbom.cdx.json` (CycloneDX) lists the console and every npm package in
  `package-lock.json`. A PR that changes `package.json` or `package-lock.json` (a version bump
  too) regenerates it with `.github/scripts/sbom.sh` (needs npm and `jq`); the SBOM workflow fails
  otherwise. On
  Dependabot PRs the workflow commits it itself.
- Conventional Commits for commits and PR titles; squash merges.
- A static site only: no server rendering and no secrets in the bundle. Everything in
  `build/client` is public.
- Sign-in goes through the identity-provider (Cognito, managed login, PKCE). Access tokens stay
  in memory or session storage, are never logged, and never go in a URL.
- Passphrases (Wi-Fi, SRT destinations) show as `***` unless the operator reveals them, as in
  heliosctl, and are never logged.
- No third-party requests from the page (fonts, analytics, CDNs): everything is served from the
  console's own origin, so its content security policy can stay `'self'`.
