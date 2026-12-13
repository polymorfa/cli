---
name: polymorfa
description: Use the Polymorfa CLI or its local MCP server to inspect and operate Polymorfa resources with explicit profiles, owners, project context, safe machine output, and credential handling. Use for Polymorfa command discovery, authentication, scripting, or agent integrations.
---

# Polymorfa CLI

Use `polymorfa --help` and `polymorfa <topic> --help` as the installed command authority. Do not guess a command or fall back to an authenticated raw request when a typed command is absent.

## Establish context

0. If no `POLYMORFA_API_KEY`, `POLYMORFA_PROJECT_TOKEN`, or saved profile is configured and you want to build and verify a simulated WhatsApp integration without blocking on human signup, run `polymorfa sandbox create --region eu --write-env --json` (or `--region br` for Brazil). It solves a short Proof-of-Work challenge against `https://eu.platform.polymorfa.com`, provisions a 72-hour sandbox with two simulated WhatsApp connections (`sandbox-sender` and `sandbox-recipient`) and a scoped `pmfa_sbx_` key, and returns a browser claim URL (`https://www.polymorfa.com/claim/<token>`). Forward events locally with `polymorfa listen --forward-to http://localhost:3000/webhook`; outbound HTTP webhooks and media uploads remain off until a human claims the sandbox. Claiming moves the project to the standard Free tier (1 real WhatsApp Connection + sandbox, no free credit grant) and immediately revokes `pmfa_sbx_`.
1. Run `polymorfa auth status --json` before a mutation or a project-scoped read.
2. Select an explicit profile with `--profile` when the active profile is not already unambiguous.
3. For resources that may be project- or organization-owned, supply `--owner project|organization` unless the stored profile fixes the owner.
4. Supply the exact project context for project-owned resources. Never infer ownership from an ID, credential shape, failed request, or route.

Organization API keys and exact-project tokens are durable principals. Browser client tokens and listener credentials are not general CLI credentials. Do not print, log, persist in project files, or pass credentials in command arguments.

Voice Automation commands (`polymorfa voice audio`, `polymorfa voice credential`) are a beta for enrolled teams; `voice_not_enabled` (exit 6) means the team is not enrolled and `gate_limit_reached` (exit 7) means a voice limit is reached, so do not retry either. Pass a provider key to `polymorfa voice credential add` only through standard input or the environment variable named by `--key-env`, never as an argument.

Use `polymorfa quicklink create --project PROJECT --input request.json` with an organization API key for standard number pairing. Treat the returned hosted URL as credential material; do not request direct session QR payloads or pairing codes.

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
4. Never interpret a returned operation ID as completion. The CLI cannot poll operations; inspect the affected resource, such as the webhook delivery, to confirm the outcome.
5. A local timeout or interruption must not cancel remote work unless an explicit cancel command is issued.

When a command fails, preserve the symbolic error condition and stderr envelope. Do not reduce failures to an exit code alone.
