#!/usr/bin/env bash
# Runs install.sh against locally built programs: install.test.sh BUILD_DIR
set -euo pipefail
cd "$(dirname "$0")/.."
built=$(cd "$1" && pwd)
work=$(mktemp -d)
server=''
trap 'if [ -n "$server" ]; then kill "$server"; fi; rm -rf "$work"' EXIT

# The same layout as GitHub releases.
mkdir -p "$work/site/latest/download" "$work/site/download/v0.0.1"
cp "$built"/*.tar.* "$work/site/latest/download"
cp "$built"/*.tar.* "$work/site/download/v0.0.1"
sums() { (cd "$1" && if command -v sha256sum >/dev/null; then sha256sum -- *.tar.*; else shasum -a 256 -- *.tar.*; fi >SHA256SUMS); }
sums "$work/site/latest/download"
sums "$work/site/download/v0.0.1"
python3 -u -m http.server 0 --bind 127.0.0.1 --directory "$work/site" >"$work/log" 2>&1 &
server=$!
port=''
# Python looks up the host name first, which can take many seconds on macOS.
for _ in $(seq 600); do
  port=$(sed -n 's/.* port \([0-9]*\).*/\1/p' "$work/log" | head -n 1)
  [ -z "$port" ] || break
  sleep 0.1
done
if [ -z "$port" ]; then
  echo 'The test server did not start'
  cat "$work/log"
  exit 1
fi

home="$work/home with space"
mkdir "$home"
run() {
  env -i HOME="$home" SHELL=/bin/bash PATH=/usr/bin:/bin:/usr/sbin:/sbin \
    POLYMORFA_INSTALL_BASE_URL="http://127.0.0.1:$port" /bin/bash -s -- "$@" <install.sh
}
refuses() {
  local expected=$1
  shift
  if run "$@" >"$work/out" 2>&1; then
    echo "expected a failure: $expected"
    exit 1
  fi
  grep -qF "$expected" "$work/out" || { cat "$work/out"; exit 1; }
}
command="$home/.local/bin/polymorfa"
starts() { env -i HOME="$home" PATH=/nonexistent "$command" --version; }

run
starts
run --version 0.0.1
test "$(cat "$home"/.bash* | grep -c '\.local/bin')" = 1

refuses 'version 9.9.9 does not exist' --version 9.9.9
refuses 'not a version' --version https://example.com
sed -i.bak 's/^......../00000000/' "$work/site/latest/download/SHA256SUMS"
refuses 'does not match its checksum'
starts

run --uninstall
test ! -e "$command"
test "$(find "$home/.local/share" | wc -l)" -eq 1

# The first version of this script left a small script and its own Node.js.
mkdir -p "$home/.local/share/polymorfa-cli/node-v24.24.0-x"
printf '#!/usr/bin/env bash\n# Installed by the Polymorfa CLI installer\n' >"$command"
run --version 0.0.1
starts
test ! -e "$home/.local/share/polymorfa-cli/node-v24.24.0-x"
run --uninstall

echo mine >"$command"
refuses 'was not created by this script'
refuses 'was not created by this script' --uninstall
test "$(cat "$command")" = mine
echo 'Install script checks passed'
