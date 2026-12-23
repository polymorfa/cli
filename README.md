# Polymorfa CLI

`polymorfa` manages WhatsApp Connections, messages, campaigns, calls and
webhooks from your terminal.

- [Documentation](https://docs.polymorfa.com)
- [Command reference](https://docs.polymorfa.com/cli)
- [Changelog](https://github.com/polymorfa/cli/blob/main/CHANGELOG.md)

## Install

On macOS or Linux:

```shell
curl -fsSL https://raw.githubusercontent.com/polymorfa/cli/main/install.sh | bash
```

This downloads one program of about 30 MB. You need no Node.js and no `sudo`.
The program goes in `~/.local/share/polymorfa-cli`, with a link in
`~/.local/bin`, and the script adds that folder to your PATH. Run it again to
update. To
choose a version, or to remove the CLI:

```shell
curl -fsSL https://raw.githubusercontent.com/polymorfa/cli/main/install.sh | bash -s -- --version 0.1.0
curl -fsSL https://raw.githubusercontent.com/polymorfa/cli/main/install.sh | bash -s -- --uninstall
```

On Windows or Alpine Linux, or if you have Node.js 22 or later, use npm:

```shell
npm install -g @polymorfa/cli
polymorfa --version
```

On Linux, saved profiles need a running Secret Service, such as GNOME Keyring.
Environment credentials work without one.

## Log in

Create a team API key in the Polymorfa Console, then save it in a profile. The
key is read from standard input and stored in your operating system's keyring.

```shell
printf '%s' "$POLYMORFA_API_KEY" | polymorfa auth login --with-api-key --profile work
polymorfa doctor
```

A project token works for commands that act on one project:

```shell
printf '%s' "$POLYMORFA_PROJECT_TOKEN" | \
  polymorfa auth login --with-project-token --project PROJECT_ID --profile support
```

To create a project token without copying a key, sign in with your account and
approve the request in the Console. The command prints a link and waits, the
way `npm publish` waits for a second factor:

```shell
polymorfa account login --profile personal
polymorfa account token create --profile personal \
  --team TEAM_ID --project PROJECT_ID \
  --scope messages:write --scope webhooks:manage --label "Support bot"
```

The link works once, for those exact settings, and expires after 10 minutes.
You need the owner or admin role. The token is printed once. If the command
loses the result after you approve, it says so; check the project's API keys in
the Console before you run it again.

Manage profiles with:

```shell
polymorfa auth list
polymorfa auth status
polymorfa auth use work
polymorfa auth logout --profile work
```

In CI, set one credential variable instead of a profile. It is used in place of
the active profile. `--profile` on a command beats the environment.

| Variable                  | Credential                                    |
| ------------------------- | --------------------------------------------- |
| `POLYMORFA_API_KEY`       | Team API key                                  |
| `POLYMORFA_PROJECT_TOKEN` | Project token                                 |
| `POLYMORFA_CLIENT_TOKEN`  | Client token, for the commands that accept it |

Set only one. Two credentials fail with exit code 2.

## Choose a region

Each Connection lives in one region, `eu` or `br`. Commands that act
on a Connection must use its region. The default is `eu`.

```shell
polymorfa message send text --region br --connection CONNECTION_ID --to +15550100002 --body "Hello"
polymorfa auth use work --region br
```

The first command uses Brazil once. The second saves Brazil to the profile.
`auth login --region br` does the same when you log in.

The CLI takes the region from `--region`, then `POLYMORFA_REGION`, then the
profile. Account data, such as projects, API requests and billing, always uses
the EU Platform API.

`quicklink create --region` is different. It sets the region of the Connection
that the link creates, and also accepts `auto`:

```shell
polymorfa quicklink create --project my-app --region auto
```

### Use other hosts

For a local server or a proxy, replace the API hosts:

| Variable                       | Replaces                   |
| ------------------------------ | -------------------------- |
| `POLYMORFA_BASE_URL`           | Both APIs, with one origin |
| `POLYMORFA_PLATFORM_BASE_URL`  | The Platform API origin    |
| `POLYMORFA_MESSAGING_BASE_URL` | The Messaging API origin   |

The two specific variables beat `POLYMORFA_BASE_URL`, and all three beat the
region. Hosts must use HTTPS, or HTTP on this machine. The CLI sends your
credential to these hosts, so set them only to servers you trust.

## Choose a project

```shell
polymorfa project list
polymorfa project use my-app
polymorfa link --project my-app
polymorfa project current
```

`project use` saves a project in the profile. `link` writes `polymorfa.json`,
so commands in that directory use the project. The file holds no credential and
is safe to commit.

The CLI takes the project from `--project`, then the nearest `polymorfa.json`,
then the profile. A project is a UUID or a slug.

Some resources, such as webhooks, belong to a project or to the team. Choose
with `--owner project` or `--owner team`.

## Connect a number

```shell
polymorfa quicklink create --project my-app
polymorfa connection list --project PROJECT_ID
polymorfa connection status CONNECTION_ID
```

Open the printed link to connect a WhatsApp number. Anyone with the link can
use it, so share it only with the person who owns the number.

## Send a message

```shell
polymorfa message send text --connection CONNECTION_ID --to +15550100002 --body "Hello"
polymorfa message send image --connection CONNECTION_ID --to +15550100002 --file photo.jpg
```

Reuse the same `--idempotency-key` when you retry a send, so the message goes
out once.

## Receive events locally

```shell
polymorfa listen --project my-app \
  --forward-to http://127.0.0.1:3000/webhooks \
  --forward-secret-out ./local-forwarding.secret
```

`listen` prints project events and forwards each one to your server. Check the
`Polymorfa-Local-Signature` header with the secret in the file. See
[event payload availability](https://docs.polymorfa.com/development/event-streams#read-an-event)
for events whose body cannot be forwarded.

Send a test event from another terminal:

```shell
polymorfa trigger message.received --project my-app --connection TEST_CONNECTION_ID --text "Hi"
polymorfa trigger --list --project my-app
```

## Use Test Connections

Test Connections have simulated phones and numbers. Create one, then act on it:

```shell
polymorfa quicklink create --project my-app --account-type whatsapp_app
polymorfa testing view TEST_CONNECTION_ID --project my-app
polymorfa testing phone get --project my-app --connection TEST_CONNECTION_ID
polymorfa testing phone send --project my-app --connection TEST_CONNECTION_ID \
  --to +15550100002 --text "Hello"
```

`testing cloud` controls the simulated Official API. Send as a customer, read
what your app sent, and test failures:

```shell
polymorfa testing cloud inbound send --project my-app --connection TEST_CONNECTION_ID \
  --from +15550100002 --text "Hello"
polymorfa testing cloud outbound list --project my-app --connection TEST_CONNECTION_ID
polymorfa testing cloud override create --project my-app --connection TEST_CONNECTION_ID \
  --to +15550100002 --outcome fail --error-code 131026
```

`testing view` lists the actions a Test Connection accepts.

## Call any endpoint

```shell
polymorfa api /platform/projects --surface platform
polymorfa api /platform/projects --surface platform --jq '.data[].slug'
polymorfa api /messaging/CONNECTION_ID/chats --surface messaging --region br
polymorfa api /platform/customers --surface platform --paginate
```

The path decides which API receives the request. `--surface` decides which
credentials are allowed: `messaging` also accepts project and client tokens.
Pass a body with `-f name=value` or `--input file.json`. See
[CLI API requests](https://docs.polymorfa.com/development/cli).

## Use in scripts

Add `--json` for one JSON document on standard output, or `--quiet` for none.
Errors go to standard error. Commands that stream, such as `listen --json`,
print one JSON document per line.

| Exit code | Meaning                                            |
| --------- | -------------------------------------------------- |
| 0         | Success                                            |
| 1         | Unexpected error, or a failed check in `doctor`    |
| 2         | Wrong arguments, input or configuration            |
| 3         | The credential was refused or lacks permission     |
| 4         | Not found, conflict or payment required            |
| 5         | Network error, timeout, rate limit or server error |
| 6         | Voice Automation is not enabled for the team       |
| 7         | A usage limit was reached                          |
| 130       | Interrupted                                        |

An API error prints its request ID. Include that ID when you contact support.

## Work with coding agents

```shell
polymorfa agent setup
polymorfa mcp install claude
polymorfa mcp install codex
```

`agent setup` installs the [Polymorfa agent kit](https://github.com/polymorfa/agent-kit)
in the coding agents it finds. `mcp install` adds a local MCP server that lists
Connections and controls event listeners.

## More commands

```shell
polymorfa --help
polymorfa campaign --help
polymorfa docs search "rate limits"
polymorfa init
source <(polymorfa completion bash)
```

`init` writes a small Node.js and TypeScript project that uses the
[Polymorfa SDK](https://www.npmjs.com/package/@polymorfa/sdk). Completion also
supports `zsh` and `fish`.

Commands marked beta in their help need access for your team.

## Troubleshooting

`polymorfa doctor` checks Node.js, your profile, the keyring, both APIs in your
region and your API key. It exits with code 1 when a check fails. It cannot
check a project or client token, so it also exits with 1 for those.

## Contribute

```shell
npm ci --ignore-scripts
npm run verify
```

`npm run docs:reference` updates the command reference after you change a
command. [RELEASING.md](https://github.com/polymorfa/cli/blob/main/RELEASING.md)
describes releases.

## License

[MIT](https://github.com/polymorfa/cli/blob/main/LICENSE)
