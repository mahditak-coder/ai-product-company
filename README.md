# AI Product Company

A modular, autonomous AI software company. The user states a product request; a CEO agent
analyzes it, opens a project, runs a 16-stage product workflow with evidence-based quality
gates, hires specialist agents, drives real coding engines (OpenCode first), and produces a
hashed delivery package.

- Reports and UI: Persian. Code and technical identifiers: English.
- Runs on Android/Termux with zero external npm dependencies (Node.js built-ins only).
- Engine- and model-agnostic: OpenCode, VS Code (code-server), optional Claude Code adapter.

## Quick start

```bash
node bin/company.mjs audit
node bin/company.mjs request "WooCommerce plugin that SMS-confirms orders" --name "SMS Order"
node bin/company.mjs project run <projectId> --engine opencode-cli
node bin/company.mjs project status <projectId>
node bin/company.mjs serve --port 4123   # Persian dashboard + HTTP API
```

## Architecture

```
web/ + src/api/      Persian RTL dashboard and HTTP API (background jobs)
src/agents/          CEO agent + 16 specialist role catalog
src/company/         Orchestrator, 16-stage workflow, quality gates, test runner, builder, delivery
src/engines/         opencode-cli, opencode-api, vscode (code-server), claude-code (optional) + registry
src/models/          Provider manager, SubQ client, integration status, budgets
src/memory/          Persistent SQLite company memory
src/security/        Command policy, approvals, guarded shell, secret vault (0600)
src/core/            Config, SQLite, redacted event log, ids
test/                Unit and integration tests (node:test)
```

Every stage ends in `PASS`, `FAIL`, `BLOCKED` or `NOT TESTED`. A stage only passes through a
quality gate with machine-checkable evidence on disk (documents, source code, test reports,
packaged artifacts, hashes).

## Connecting SubQ Savant

SubQ is OpenAI-compatible:

| Setting | Value |
|---|---|
| Base URL | `https://api.subq.ai/v1` |
| Model | `subq-savant-latest` (alias of `subq-savant-1.4`) |
| Auth | `Authorization: Bearer $SUBQ_API_KEY` |
| Chat Completions | `POST /v1/chat/completions` |
| Responses | `POST /v1/responses` |

Get a key at <https://console.subq.ai/api-keys>, then either:

```bash
export SUBQ_API_KEY=...            # local shell only
node bin/company.mjs subq login     # hidden input, stored in company-data/secrets.json (0600)
node bin/company.mjs subq models    # real GET /v1/models
node bin/company.mjs subq test      # real short chat request
```

Savant always reasons and samples at temperature 1. The client never sends another
temperature value and never sends `reasoning_effort: none`.

## Connecting VS Code

The real VS Code available on Termux is **code-server** (VS Code OSS web, v4.146.0).

```bash
node bin/company.mjs vscode setup              # installs the OpenAI-compatible chat extension, configures SubQ endpoint
node bin/company.mjs vscode open --port 8090   # starts code-server on the project
node bin/company.mjs vscode status
node bin/company.mjs vscode stop
```

The extension is configured with `https://api.subq.ai/v1`, model `subq-savant-latest`,
temperature 1. The API key is **not** written to `settings.json`; enter it in VS Code via
the Command Palette → `Register OpenAI Service` (VS Code SecretStorage).

Official SubQ guidance targets desktop VS Code + GitHub Copilot Chat BYOK. Copilot Chat is
proprietary and unavailable in code-server, so that exact path is BLOCKED here; the
OpenAI-compatible extension is the supported alternative. Chat is BLOCKED until a key is entered.

## OpenCode

OpenCode v2.4.5 is the primary engineering engine. It has a built-in SubQ provider:

```bash
opencode run --model subq/subq-savant-1.4 "your prompt"
```

The company can drive OpenCode through its CLI (`opencode run --format json`) or its HTTP API
(`opencode serve`, `/api/session`, `/api/session/:id/prompt`, `/interrupt`, `/message`).

## Security

- Least privilege: per-project workspaces, localhost-only API by default.
- Command policy blocks destructive commands (`rm -rf /`, fork bombs, `curl | bash`).
- `git push`, publishing and payments require a recorded human approval.
- Secrets live in the vault (`0600`) or the environment; every log and memory entry is redacted.
- Per-project budget caps stop execution before overspending.
- Immediate stop kills running engine processes.

## Tests

```bash
node --test test/            # all
node --test test/unit/
node --test test/integration/
```

## Limitations

- Termux/Android: limited RAM; at most 2 concurrent agents by default.
- code-server is the web edition: no proprietary Copilot Chat; desktop-only extensions cannot install.
- No Docker/Kubernetes; isolation is workspace + policy + budget based.
- Live SubQ calls need `SUBQ_API_KEY`.

## Docs

- `docs/fa/00-environment-audit.md`
- `docs/fa/01-architecture.md`
- `docs/fa/02-roadmap.md`
- `docs/fa/03-operations.md`
- `docs/fa/04-trial-project-report.md`

## License

MIT
