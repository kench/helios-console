#!/bin/sh
# Writes sbom.cdx.json: the CycloneDX SBOM of the console and every npm package in
# package-lock.json (dependencies and the build's devDependencies). Run it from the repository's
# root after changing package.json or package-lock.json, and commit the result; the SBOM workflow
# checks it is current.
#
# Needs npm and jq; it runs @cyclonedx/cyclonedx-npm at the version below with npx. It reads only
# the lock file (not node_modules), and the output is reproducible: no serial number or timestamp,
# and the npm version that ran it is left out, so any npm gives the same file.
set -eu

CYCLONEDX_NPM_VERSION=7.0.1

npx --yes "@cyclonedx/cyclonedx-npm@$CYCLONEDX_NPM_VERSION" --package-lock-only \
    --spec-version 1.6 --output-reproducible --output-format JSON -o sbom.cdx.tmp.json
trap 'rm -f sbom.cdx.tmp.json' EXIT
jq 'del(.metadata.tools.components[] | select(.type == "application" and .name == "npm"))' \
    sbom.cdx.tmp.json >sbom.cdx.json
if grep -qF "$(pwd)" sbom.cdx.json; then
    echo "sbom.cdx.json still names this checkout's path" >&2
    exit 1
fi
