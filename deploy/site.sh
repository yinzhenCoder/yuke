#!/usr/bin/env bash
set -euo pipefail
: "${SITE_HOST:?}" "${SITE_USER:?}" "${SITE_SSH_KEY:?}" "${SITE_KNOWN_HOSTS:?}"
port=${SITE_PORT:-22}
[[ "$SITE_HOST" =~ ^[A-Za-z0-9][A-Za-z0-9.-]*$ && "$SITE_USER" =~ ^[a-z_][a-z0-9_-]*$ && "$SITE_USER" != root ]]
[[ "$port" =~ ^[0-9]{1,5}$ && "$port" -gt 0 && "$port" -le 65535 ]]
name="${GITHUB_SHA:?}-${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}"
[[ "$name" =~ ^[a-f0-9]{40}-[0-9]+-[0-9]+$ ]]
umask 077
sshdir=$(mktemp -d)
trap 'rm -f "$sshdir/key" "$sshdir/hosts"; rmdir "$sshdir"' EXIT
printf '%s\n' "$SITE_SSH_KEY" > "$sshdir/key"
printf '%s\n' "$SITE_KNOWN_HOSTS" > "$sshdir/hosts"
unset SITE_SSH_KEY SITE_KNOWN_HOSTS
umask 022
run_remote() {
  ssh -T -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes \
    -o "UserKnownHostsFile=$sshdir/hosts" -i "$sshdir/key" -p "$port" "$SITE_USER@$SITE_HOST" "$1"
}
if [[ "${1:-}" == downloads ]]; then
  tag=${YUKE_TAG:?}
  [[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]
  npm run release:stage
  # Keep each version immutable. An interrupted run may resume with identical files.
  tar -cf - -C dist/downloads/reset "lite/$tag" latest.json | run_remote "set -eu
    cd /srv/yuke
    umask 022
    mkdir -p downloads/reset/lite
    mkdir upload-$name
    cd upload-$name
    tar -xf - --no-same-owner
    chmod 755 lite/$tag
    chmod 644 lite/$tag/* latest.json
    (cd lite/$tag && sha256sum -c SHA256SUMS.txt)
    if test -d ../downloads/reset/lite/$tag; then
      cmp lite/$tag/SHA256SUMS.txt ../downloads/reset/lite/$tag/SHA256SUMS.txt
    else
      mv -T lite/$tag ../downloads/reset/lite/$tag
    fi"
  node deploy/release.cjs verify
  # Compare numeric versions under a lock immediately before swapping the pointer.
  run_remote "set -eu
    cd /srv/yuke
    exec 9>.downloads.lock
    flock -x 9
    if test -e downloads/reset/latest.json; then
      python3 -c 'import json,sys
old=json.load(open(\"downloads/reset/latest.json\"))[\"version\"]
sys.exit(tuple(map(int,old.split(\".\"))) >= tuple(map(int,\"${tag#v}\".split(\".\"))))'
    fi
    mv -Tf upload-$name/latest.json downloads/reset/latest.json"
  exit 0
fi
[[ "${1:-}" == website ]]
site=dist/site
test -s "$site/index.html" && test -s "$site/guide/start.html" || exit 1
# A failed unpack leaves the live symlink untouched. Keep prior versions for rollback.
remote="set -eu
cd /srv/yuke
umask 022
mkdir -p releases
mkdir releases/$name
tar -xzf - --no-same-owner -C releases/$name
chmod -R u=rwX,go=rX releases/$name
test -s releases/$name/index.html
test -s releases/$name/guide/start.html
ln -s releases/$name next-$name
mv -Tf next-$name current"
tar -czf - -C "$site" . | run_remote "$remote"
