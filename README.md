# helios-console

The web UI for the Helios Control API: devices, their streams and Wi-Fi, for operators. A
single-page app (React Router 7 with server rendering off, Vite, Tailwind), served as static files
from S3 through CloudFront by helios-cloud's `ConsoleStack`.

It started from the files of
[kench/soba-services-website](https://github.com/kench/soba-services-website) at `0ba90c3`.

## Develop

```sh
npm ci
npm run dev        # http://localhost:5173
npm run typecheck
npm run build      # the site, in build/client
```

Needs Node.js 24 or newer.

## Deploying

helios-cloud has this repository as a submodule, builds it in its deploy workflow and uploads
`build/client`. To ship a change: merge it here, bump the submodule in helios-cloud, then deploy
helios-cloud.
