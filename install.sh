#!/usr/bin/env bash
# Installs the Polymorfa CLI for the current user on macOS or Linux.
#
#   curl -fsSL https://raw.githubusercontent.com/polymorfa/cli/main/install.sh | bash
#
# Downloads one program from the GitHub releases of polymorfa/cli. It goes in
# ~/.local/share/polymorfa-cli, with a link in ~/.local/bin. Node.js is not
# needed and sudo is never used. Run it again to update.

# Everything is in functions, so a partly downloaded script does nothing.
set -euo pipefail

MARKER='# Installed by the Polymorfa CLI installer'

usage() {
  cat <<'USAGE'
Install the Polymorfa CLI.

  --version VERSION   Install this version instead of the latest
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
    fail 'Alpine and other musl systems are not supported by this script. Install Node.js 22 or later and run: npm install -g @polymorfa/cli'
  fi
  platform="$os-$arch"
}

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  else
    need shasum
    shasum -a 256 "$1" | cut -d' ' -f1
  fi
}

# A stalled download stops after a minute and is tried again.
fetch() { curl -fL --retry 3 --connect-timeout 20 --speed-limit 1024 --speed-time 60 "$@"; }

download() {
  local base archive expected progress=-sS
  base="${POLYMORFA_INSTALL_BASE_URL:-https://github.com/polymorfa/cli/releases}"
  if [ "$version" = latest ]; then
    base="$base/latest/download"
  else
    base="$base/download/v$version"
  fi
  # The xz file is a third smaller. The tar on macOS always reads it.
  archive="polymorfa-$platform.tar.gz"
  if [ "${platform%%-*}" = darwin ] || command -v xz >/dev/null 2>&1; then
    archive="polymorfa-$platform.tar.xz"
  fi
  fetch -sS -o "$work/SHA256SUMS" "$base/SHA256SUMS" 2>"$work/error" || {
    if grep -q 404 "$work/error"; then
      if [ "$version" = latest ]; then fail 'no release is available yet.'; fi
      fail "version $version does not exist. See https://github.com/polymorfa/cli/releases"
    fi
    fail "could not reach GitHub. $(tail -n 1 "$work/error")"
  }
  expected=$(awk -v file="$archive" '$2 == file { print $1 }' "$work/SHA256SUMS")
  [ -n "$expected" ] || fail "this release has no program for $platform."
  say 'Downloading the Polymorfa CLI'
  [ ! -t 2 ] || progress=--progress-bar
  fetch "$progress" -o "$work/$archive" "$base/$archive" || fail 'the download failed. Try again.'
  [ "$(sha256 "$work/$archive")" = "$expected" ] ||
    fail 'the download does not match its checksum. Nothing was installed.'
  mkdir "$work/app"
  tar -xf "$work/$archive" -C "$work/app"
  # Prove that it starts before it replaces a working version.
  installed=$("$work/app/polymorfa" --version </dev/null) ||
    fail 'the downloaded CLI does not start on this computer. Your current version was not changed.'
  installed=${installed%% *}
}

replace() {
  rm -rf "$root.old"
  [ ! -e "$root" ] || mv "$root" "$root.old"
  mv "$work/app" "$root"
  rm -rf "$root.old"
  ln -s "$root/polymorfa" "$work/link"
  mv -f "$work/link" "$bin/polymorfa"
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

# True when this script created the command: a link, or a small script from
# its first version.
ours() {
  [ "$(readlink "$bin/polymorfa" 2>/dev/null || true)" = "$root/polymorfa" ] ||
    { [ ! -L "$bin/polymorfa" ] && grep -qsF "$MARKER" "$bin/polymorfa"; }
}

exists() { [ -e "$bin/polymorfa" ] || [ -L "$bin/polymorfa" ]; }

uninstall() {
  ! exists || ours || fail "$bin/polymorfa was not created by this script, so it was not removed."
  rm -f "$bin/polymorfa"
  rm -rf "$root"
  say 'Removed the Polymorfa CLI. Saved profiles and credentials were kept.'
}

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
  version=${version#v}
  # A version only, never a URL or path.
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
  ! exists || ours ||
    fail "$bin/polymorfa already exists and was not created by this script. Remove it and try again."
  mkdir -p "${root%/*}" "$bin"
  # Beside `root`, so each move is a rename on one disk.
  work=$(mktemp -d "$root.XXXXXX")
  trap 'rm -rf "$work"' EXIT
  download
  replace
  say "Installed $installed"
  add_to_path
}

main "$@"
