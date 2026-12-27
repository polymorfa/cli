# Changelog

## Unreleased

### Changed

- `auth login --with-project-token` accepts only a project ID in `--project`.
  A slug or name is refused before anything is saved. In the Console, open the
  project and select Copy project ID.

### Fixed

- Messaging commands that the API allows for project tokens now accept a
  project-token profile or `POLYMORFA_PROJECT_TOKEN`, for example
  `message send text`.
- `connection list` with a project-token profile names the command that lists
  that project's Connections.
- `quicklink create` explains why the API refused a QuickLink for a real
  Connection and suggests linking the phone in the Console when it is at hand.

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
