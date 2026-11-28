#!/bin/sh
# Builds helios-console's suite of the Helios APT repository in REPO_DIR, from the packages
# already published there (REPO_DIR/pool/console, synced from S3) and the new .deb files, and
# signs it with the GPG key KEY_ID. Adapted from kench/helios-packages' script.
#
# Usage: build-apt-repo.sh REPO_DIR KEY_ID DEB...
#
# Layout (helios-console owns everything under its suite):
#   pool/console/main/h/helios-console/helios-console_<version>_all.deb   never changed once published
#   dists/console/main/binary-arm64/Packages[.gz]                          every package in the pool
#   dists/console/{Release,Release.gpg,InRelease}                          the signed release file
#   keys/helios-console-archive-keyring.asc                                the public key (signed-by)
#
# The package is Architecture: all, listed under binary-arm64 (the boards' architecture) so the
# boards' `[arch=arm64]` source finds it; the Release file doesn't list "all", so apt doesn't
# look for binary-all. Origin "Helios", Label "Helios console", for unattended-upgrades' origin
# patterns. Needs apt-ftparchive (apt-utils), gpg, gzip and dpkg-deb. Publishing order (packages
# first, InRelease last) is the caller's job.
set -eu

suite=console
component=main
archs=arm64

if [ $# -lt 3 ]; then
    echo "usage: $0 REPO_DIR KEY_ID DEB..." >&2
    exit 2
fi
repo=$1
key=$2
shift 2

for file in "$@"; do
    name=$(basename "$file")
    case $name in
        *.deb) package=$(dpkg-deb -f "$file" Package) ;;
        *) echo "$name: not a .deb" >&2; exit 1 ;;
    esac
    [ "${name%%_*}" = "$package" ] || { echo "$name isn't named after its package $package" >&2; exit 1; }
    dir=$repo/pool/$suite/$component/$(printf '%.1s' "$package")/$package
    mkdir -p "$dir"
    if [ -e "$dir/$name" ] && ! cmp -s "$file" "$dir/$name"; then
        echo "$name is already published with different contents; bump the version" >&2
        exit 1
    fi
    cp "$file" "$dir/$name"
done

cd "$repo"
mkdir -p keys
rm -rf "dists/$suite"
for arch in $archs; do
    out=dists/$suite/$component/binary-$arch
    mkdir -p "$out"
    # apt-ftparchive --arch lists that architecture's packages and the "all" ones.
    apt-ftparchive --arch "$arch" packages "pool/$suite/$component" >"$out/Packages"
    gzip -9 -n -k "$out/Packages"
done

apt-ftparchive \
    -o APT::FTPArchive::Release::Origin=Helios \
    -o "APT::FTPArchive::Release::Label=Helios console" \
    -o "APT::FTPArchive::Release::Suite=$suite" \
    -o "APT::FTPArchive::Release::Codename=$suite" \
    -o "APT::FTPArchive::Release::Architectures=$archs" \
    -o "APT::FTPArchive::Release::Components=$component" \
    -o "APT::FTPArchive::Release::Description=The Helios console for Helios boards" \
    release "dists/$suite" >"dists/$suite/Release.new"
mv "dists/$suite/Release.new" "dists/$suite/Release"

gpg --batch --yes --local-user "$key" --armor --detach-sign \
    --output "dists/$suite/Release.gpg" "dists/$suite/Release"
gpg --batch --yes --local-user "$key" --clearsign \
    --output "dists/$suite/InRelease" "dists/$suite/Release"
gpg --batch --yes --armor --export "$key" >keys/helios-console-archive-keyring.asc

echo "built $repo: suite $suite, component $component, architectures $archs"
