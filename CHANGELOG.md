# Changelog

## Unreleased

WhatsApp usernames. These commands work when usernames are available to your
team. They need a Linked Device Connection.

### Added

- `profile username view`, `check`, `set` and `delete` manage the username of a
  Connection. `check` prints alternatives when a username is not available.
- `profile username key set` and `key delete` manage the key that protects it.
  `key set` reads the key from standard input or from the variable named by
  `--key-env`.
- `message send` and `message react`, `mark-seen`, `typing` and `star` accept
  `@username` as the recipient. Quote it in PowerShell. Pass a username key with
  `--username-key-stdin` or `--username-key-env`. `message send order` and
  `order-status` do not accept a username.
- `profile view` prints the username.
- `identity resolve` also reads the key with `--username-key-stdin` or
  `--username-key-env`.
- `listen --event` and `event list --type` accept `contact.username_updated` and
  `profile.username_updated`.

### Fixed

- `identity resolve` accepts username keys of 6 uppercase letters and digits.

## 0.1.0

First stable release. It needs Node.js 22 or later and uses `@polymorfa/sdk`
0.1.0. If you used a `0.1.0-dev` version, these changes affect you.

### Changed

- The CLI uses the regional API hosts: `https://eu.platform.polymorfa.com` for
  the Platform API and `https://eu.messaging.polymorfa.com` or
  `https://br.messaging.polymorfa.com` for the Messaging API. It no longer
  contacts `api.polymorfa.com`.
- If a profile in your `config.json` has `baseUrl` set to
  `https://api.polymorfa.com`, remove that line.
- `doctor` checks the Platform and Messaging APIs separately. Its `api` check is
  now two checks, `platform` and `messaging`.
- `trigger`, `trigger --list`, `testing account-mode` and
  `testing history-fixture create` need a project. Pass `--project` or link the
  directory. They also accept project tokens.
- `sip-trunk endpoint` returns one address for each region, under `eu` and `br`.
- `contact devices` returns an object for each device, with its number and its
  WhatsApp user.
- `quicklink view` no longer returns contact and history request progress.
- Base URL variables must use HTTPS, or HTTP on this machine.
- `auth list` shows the region of each profile.
- `listen` no longer sends a TLS server name when it forwards to an IP address.

### Added

- A standalone program for macOS and Linux that needs no Node.js, and a script
  that installs it. See the README.
- `--region eu|br`, `POLYMORFA_REGION` and a saved profile region. Save one with
  `auth login --region` or `auth use --region`.
- `POLYMORFA_PLATFORM_BASE_URL` and `POLYMORFA_MESSAGING_BASE_URL` replace one
  API host each. `POLYMORFA_BASE_URL` still replaces both.
- `quicklink create --region eu|br|auto` and `--auto-region-target`.
- `testing view` shows what a Test Connection accepts.
- `testing phone get`, `send` and `unlink` control a simulated phone.
- `testing cloud` controls the simulated Official API of a Test Connection.
- `api --service` sends a raw request to a chosen API.

### Removed

- `key list`, `key revoke` and `project-token list`. Their API routes are
  retired. Manage credentials in the Console.
