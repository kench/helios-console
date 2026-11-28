#!/bin/sh
# Packs the built console (build/client, from `npm run build`) as the Debian package
# helios-console, for Helios's web module to serve on the boards (LLD 13, section 8):
# Architecture all, the site in /usr/share/helios-console/.
#
# Usage: build-deb.sh OUT_DIR
# The version is package.json's. Writes OUT_DIR/helios-console_<version>_all.deb and prints its
# path. Needs dpkg-deb and node.
set -eu

if [ $# -ne 1 ]; then
    echo "usage: $0 OUT_DIR" >&2
    exit 2
fi
out=$1
version=$(node -p 'require("./package.json").version')
[ -f build/client/index.html ] || { echo "no build/client/index.html: run npm run build first" >&2; exit 1; }

stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
site=$stage/usr/share/helios-console
mkdir -p "$site" "$stage/DEBIAN" "$stage/usr/share/doc/helios-console"
cp -R build/client/. "$site/"
# The board's web module answers /config.json itself; a dev copy must never ship.
rm -f "$site/config.json"
cp LICENSE "$stage/usr/share/doc/helios-console/copyright"
size=$(du -sk "$stage/usr" | cut -f1)

cat >"$stage/DEBIAN/control" <<CONTROL
Package: helios-console
Version: $version
Architecture: all
Maintainer: Kenley <kench@users.noreply.github.com>
Section: web
Priority: optional
Installed-Size: $size
Homepage: https://github.com/kench/helios-console
Description: Helios console, served by a Helios board
 The web UI for the Helios Control API, as static files for Helios's web
 module ([modules.web]), which serves it on the board's local network with
 the board's own Control API and device password.
CONTROL

mkdir -p "$out"
deb=$out/helios-console_${version}_all.deb
# Files owned by root, whoever builds it.
dpkg-deb --root-owner-group -Zxz --build "$stage" "$deb" >/dev/null
echo "$deb"
