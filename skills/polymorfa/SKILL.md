---
name: polymorfa
description: Use the Polymorfa CLI or its local MCP server to inspect and operate Polymorfa resources with explicit profiles, owners, project context, safe machine output, and credential handling. Use for Polymorfa command discovery, authentication, scripting, or agent integrations.
---

# Polymorfa CLI

Use `polymorfa --help` and `polymorfa <topic> --help` as the installed command authority. Do not guess a command or fall back to an authenticated raw request when a typed command is absent.

## Establish context

1. Run `polymorfa auth status --json` before a mutation or a project-scoped read.
2. Select an explicit profile with `--profile` when the active profile is not already unambiguous.
3. For resources that may be project- or team-owned, supply `--owner project|team` unless the stored profile fixes the owner.
4. Supply the exact project context for project-owned resources. Never infer ownership from an ID, credential shape, failed request, or route.

5. Use the region of the Connection. `--region eu|br` beats `POLYMORFA_REGION`, which beats the profile region. The default is `eu`.

Team API keys and exact-project tokens are durable principals. Browser client tokens and listener credentials are not general CLI credentials. Do not print, log, persist in project files, or pass credentials in command arguments.

Voice Automation commands (`polymorfa voice audio`, `polymorfa voice credential`) are a beta for enrolled teams; `voice_not_enabled` (exit 6) means the team is not enrolled and `gate_limit_reached` (exit 7) means a voice limit is reached, so do not retry either. Pass a provider key to `polymorfa voice credential add` only through standard input or the environment variable named by `--key-env`, never as an argument.

A WhatsApp username key is a credential. Pass it only with `--username-key-stdin` or `--username-key-env`, or with `--key-env` or standard input for `polymorfa profile username key set`. A recipient given as `@username` is looked up on every command, so keep the conversation ID from the first response and use it afterwards. Do not repeat a command that fails with `username_key_required` or `username_key_rate_limited` by guessing keys.

Use `polymorfa quicklink create --project PROJECT --input request.json` with a team API key for standard Connection pairing. Treat the returned hosted URL as credential material; do not request direct connection QR payloads or pairing codes.

## Choose an interface

- Use the CLI for human work, shell automation, and JSON/JSONL pipelines.
- Use `polymorfa mcp serve` for an agent that needs structured tools. Inspect the exposed surface with `polymorfa mcp tools` and diagnose setup with `polymorfa mcp doctor`.
- MCP `listen` start/status/stop controls streams owned by that MCP server process. It does not create a detached daemon.

Commands that stream data, such as `polymorfa calls export`, write records to standard output and progress, summaries, and resume cursors to standard error. Keep the streams separate and resume with the reported `--cursor` and the same filters.

Use `--json` when another program consumes the result. Treat `schemaVersion`, `context`, `request`, pagination metadata, mutation receipts, and symbolic errors as the stable automation contract. Do not scrape human tables or prose.

## Mutate safely

1. Validate input locally before calling the API.
2. Pass a stable `--idempotency-key` when a workflow may retry.
3. Use `--yes` only after the exact target has been resolved and displayed or recorded.
4. Never interpret a returned operation ID as completion. Follow it with `polymorfa operation wait`, or inspect the affected resource.
5. A local timeout or interruption must not cancel remote work unless an explicit cancel command is issued.

When a command fails, preserve the symbolic error condition and stderr envelope. Do not reduce failures to an exit code alone.
