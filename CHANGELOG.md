# Changelog

## Unreleased

### Added

- `campaign recipients export` writes a campaign's recipient outcomes as CSV, to
  standard output or a file with `--output`. Filter with `--status` or
  `--reason`; a filtered export returns one page of up to 1,000 recipients.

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
