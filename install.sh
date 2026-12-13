#!/usr/bin/env bash
# Installs the Polymorfa CLI for the current user on macOS or Linux.
#
#   curl -fsSL https://raw.githubusercontent.com/polymorfa/cli/main/install.sh | bash
#
# The CLI and its own copy of Node.js go in ~/.local/share/polymorfa-cli, and the
# `polymorfa` command in ~/.local/bin. It never uses sudo. Run it again to update.

# Everything is in functions, so a partly downloaded script does nothing.
set -euo pipefail

NODE_VERSION=24.24.0
MARKER='# Installed by the Polymorfa CLI installer'

usage() {
  cat <<'USAGE'
Install the Polymorfa CLI.

  --version VERSION   Install this version or npm tag instead of the latest
  --no-modify-path    Do not add the install folder to your shell profile
  --uninstall         Remove the CLI. Saved profiles and credentials stay
  --help              Show this help

With curl, put options after "bash -s --":
  curl -fsSL https://raw.githubusercontent.com/polymorfa/cli/main/install.sh | bash -s -- --version 0.1.0
USAGE
}

say() { printf '%s\n' "$*"; }
fail() {
  printf 'polymorfa install: %s\n' "$*" >&2
  exit 1
}
need() { command -v "$1" >/dev/null 2>&1 || fail "$1 is required but not installed."; }

# Sets `platform` and the pinned checksum of its Node.js archive.
detect_platform() {
  local os arch
  case "$(uname -s)" in
    Darwin) os=darwin ;;
    Linux) os=linux ;;
    *) fail 'this script supports macOS and Linux. On Windows, install Node.js 22 or later and run: npm install -g @polymorfa/cli' ;;
  esac
  case "$(uname -m)" in
    x86_64 | amd64) arch=x64 ;;
    arm64 | aarch64) arch=arm64 ;;
    *) fail "unsupported processor: $(uname -m)." ;;
  esac
  # A shell running under Rosetta reports x86_64 on an Apple silicon Mac.
  if [ "$os" = darwin ] && [ "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" = 1 ]; then
    arch=arm64
  fi
  if [ "$os" = linux ] && [ -n "$(ls /lib/ld-musl-* 2>/dev/null || true)" ]; then
    fail 'Alpine and other musl systems need their own Node.js. Install Node.js 22 or later and run: npm install -g @polymorfa/cli'
  fi
  platform="$os-$arch"
  case "$platform" in
    darwin-arm64) node_sha256=a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14 ;;
    darwin-x64) node_sha256=584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272 ;;
    linux-arm64) node_sha256=b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8 ;;
    linux-x64) node_sha256=dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937 ;;
  esac
}

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  else
    need shasum
    shasum -a 256 "$1" | cut -d' ' -f1
  fi
}

install_node() {
  node_dir="$root/node-v$NODE_VERSION-$platform"
  [ -x "$node_dir/bin/node" ] && return
  local name="node-v$NODE_VERSION-$platform" archive="$work/node.tar.gz"
  local progress=--silent
  [ ! -t 2 ] || progress=--progress-bar
  say "Downloading Node.js $NODE_VERSION (about 50 MB)"
  # A stalled download stops after a minute and is tried again.
  curl -fSL "$progress" --retry 3 --connect-timeout 20 --speed-limit 1024 --speed-time 60 -o "$archive" "https://nodejs.org/dist/v$NODE_VERSION/$name.tar.gz" ||
    fail 'could not download Node.js from nodejs.org. Check your connection and try again.'
  [ "$(sha256 "$archive")" = "$node_sha256" ] ||
    fail 'the Node.js download does not match its expected checksum. Nothing was installed.'
  tar -xzf "$archive" -C "$work"
  rm -rf "$node_dir"
  mv "$work/$name" "$node_dir"
}

install_cli() {
  say "Installing @polymorfa/cli@$version"
  mkdir "$work/cli"
  printf '{"private":true}\n' >"$work/cli/package.json"
  PATH="$node_dir/bin:$PATH" "$node_dir/bin/node" "$node_dir/lib/node_modules/npm/bin/npm-cli.js" \
    install --prefix "$work/cli" --global=false --ignore-scripts --omit=dev --no-audit --no-fund \
    --loglevel=error --no-update-notifier --no-progress "@polymorfa/cli@$version" </dev/null ||
    fail "could not install @polymorfa/cli@$version from npm."
  # Prove that it starts before it replaces a working version.
  installed=$("$node_dir/bin/node" "$work/cli/node_modules/@polymorfa/cli/bin/run.js" --version </dev/null) ||
    fail 'the downloaded CLI does not start. Your current version was not changed.'
  rm -rf "$root/cli.old"
  [ ! -e "$root/cli" ] || mv "$root/cli" "$root/cli.old"
  mv "$work/cli" "$root/cli"
  rm -rf "$root/cli.old"
}

write_command() {
  mkdir -p "$bin"
  # %q keeps a home folder with spaces or quotes safe.
  {
    printf '#!/usr/bin/env bash\n%s\n' "$MARKER"
    printf 'exec %q %q "$@"\n' "$node_dir/bin/node" "$root/cli/node_modules/@polymorfa/cli/bin/run.js"
  } >"$work/polymorfa"
  chmod 755 "$work/polymorfa"
  mv -f "$work/polymorfa" "$bin/polymorfa"
  # Node.js versions that earlier installs left behind.
  local old
  for old in "$root"/node-v*; do
    [ "$old" = "$node_dir" ] || rm -rf "$old"
  done
}

add_to_path() {
  case ":$PATH:" in
    *":$bin:"*)
      local found
      found=$(command -v polymorfa || true)
      if [ -n "$found" ] && [ "$found" != "$bin/polymorfa" ]; then
        say "Note: $found comes first on your PATH. Remove it to use this version."
      fi
      return
      ;;
  esac
  # shellcheck disable=SC2016 # The profile expands $HOME, not this script.
  local profile line='export PATH="$HOME/.local/bin:$PATH"'
  case "${SHELL##*/}" in
    zsh) profile="${ZDOTDIR:-$HOME}/.zshrc" ;;
    bash) if [ "$(uname -s)" = Darwin ]; then profile="$HOME/.bash_profile"; else profile="$HOME/.bashrc"; fi ;;
    *) profile='' ;;
  esac
  if [ "$modify_path" = no ] || [ -z "$profile" ]; then
    say "Add $bin to your PATH to run polymorfa."
    return
  fi
  if ! grep -qsF "$line" "$profile"; then
    printf '\n%s\n%s\n' "$MARKER" "$line" >>"$profile"
    say "Added $bin to your PATH in $profile."
  fi
  say 'Open a new terminal to use polymorfa.'
}

uninstall() {
  [ ! -e "$bin/polymorfa" ] || ours || fail "$bin/polymorfa was not created by this script, so it was not removed."
  rm -f "$bin/polymorfa"
  rm -rf "$root"
  say 'Removed the Polymorfa CLI. Saved profiles and credentials were kept.'
}

ours() { grep -qsF "$MARKER" "$bin/polymorfa"; }

main() {
  local action=install
  version=latest
  modify_path=yes
  while [ $# -gt 0 ]; do
    case "$1" in
      --version)
        [ $# -ge 2 ] || fail '--version needs a value.'
        version=$2
        shift
        ;;
      --no-modify-path) modify_path=no ;;
      --uninstall) action=uninstall ;;
      --help | -h)
        usage
        return
        ;;
      *) fail "unknown option: $1. Run with --help to see the options." ;;
    esac
    shift
  done
  # A version or tag only, never a URL, path or other npm package.
  case "$version" in
    '' | *[!A-Za-z0-9.-]*) fail "not a version: $version" ;;
  esac
  [ -n "${HOME:-}" ] || fail 'HOME is not set.'
  root="$HOME/.local/share/polymorfa-cli"
  bin="$HOME/.local/bin"
  if [ "$action" = uninstall ]; then
    uninstall
    return
  fi

  need curl
  need tar
  detect_platform
  if [ -e "$bin/polymorfa" ] || [ -L "$bin/polymorfa" ]; then
    ours || fail "$bin/polymorfa already exists and was not created by this script. Remove it and try again."
  fi
  mkdir -p "$root"
  # Inside `root`, so each move is a rename on one disk.
  work=$(mktemp -d "$root/install.XXXXXX")
  trap 'rm -rf "$work"' EXIT
  install_node
  install_cli
  write_command
  say "Installed $installed"
  add_to_path
}

main "$@"
