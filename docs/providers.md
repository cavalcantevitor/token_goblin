# Supported providers

Token Goblin reads local session logs directly from disk in read-only mode. Missing tools are ignored automatically, and no credentials or network requests are required.

## All 12 adapters

| Provider | Local source paths | Env overrides | Default billing | Notes |
| --- | --- | --- | --- | --- |
| **Claude Code** | `~/.claude/projects/**/*.jsonl`, `~/.config/claude/projects/**/*.jsonl` | — | Subscription | Deduplicates streaming chunks; tracks `cacheWrite` |
| **Codex** | `~/.codex/sessions/*/*/*/*.jsonl` | — | Subscription | Extracts reasoning effort (`low`, `medium`, `high`, `xhigh`) |
| **Antigravity** | `~/.gemini/{antigravity,antigravity-ide,antigravity-cli,antigravity-backup}/conversations/*.db` and `conversation_summaries.db` | — | Subscription | Parses SQLite + protobuf metadata; maps model enums via `collector/adapters/enums.json` |
| **Hermes** | `~/.hermes/state.db` | — | Direct API | Full autonomous-agent audit: per-session model/activity spend, loop amplification, 24h axis, tool payload volume, error rates, and turn timelines |
| **OpenCode** | `~/.local/share/opencode/opencode.db` | — | Free / Direct API | Marks free models (e.g. `big-pickle`) as `free` and paid models as `api` |
| **Pi** | `~/.pi/agent/sessions/**/*.jsonl` | `PI_CODING_AGENT_DIR` | Direct API | Reads per-workspace JSONL session logs |
| **GitHub Copilot** | `~/.copilot/session-state/**/{events.jsonl,*.jsonl}` | `COPILOT_HOME` | Subscription | Parses Copilot CLI session-state JSONL events |
| **Kiro** | `~/.kiro/data.sqlite3`, `~/.local/share/kiro-cli/data.sqlite3`, `~/Library/Application Support/kiro-cli/data.sqlite3`, `~/.config/kiro-cli/data.sqlite3`, `~/.kiro/sessions/**/*.jsonl` | `APPDATA` (Windows) | Subscription | Reads SQLite `conversations_v2` with JSONL fallback |
| **Grok Build** | `~/.grok/sessions/**/{updates.jsonl,*.jsonl}` | — | Direct API | Parses xAI `grok` CLI session update logs |
| **Muse Code** | `~/.local/share/muse/sessions/**/{session.jsonl,*.jsonl}`, `~/Library/Application Support/muse/sessions/`, `~/.muse/sessions/` | `XDG_DATA_HOME` | Direct API | Reads Meta Muse Code JSONL session logs |
| **fx** | `~/.fx/sessions/**/{log.jsonl,*.jsonl,usage-v2.json}` | — | Direct API | Parses both JSONL session logs and `usage-v2.json` summaries |
| **ACP** | `~/.acp/sessions/**/*.jsonl`, `~/.local/share/acp/sessions/**/*.jsonl`, `~/.config/zed/acp/**/*.jsonl` | `ACP_SESSIONS_DIR`, `XDG_DATA_HOME` | Direct API | Generic Agent Client Protocol JSONL session adapter |

## Behavior & privacy notes

- **Read-only discovery:** Adapters only read existing local files; Token Goblin never writes to agent directories or modifies session databases.
- **Adaptive UI:** The **Hermes** tab hides automatically when `~/.hermes/state.db` has no recorded sessions. Optional adapters (`Pi`, `GitHub Copilot`, `Kiro`, `Grok Build`, `Muse Code`, `fx`, `ACP`) appear in source health only when logs or warnings are detected.
- **Subscription vs. Direct API:** Tools billed under flat plans (`Claude Code`, `Codex`, `Antigravity`, `GitHub Copilot`, `Kiro`) are priced at API-equivalent rates so you can compare subscription ROI against direct API spend in **Sessions & Data**.

## Adding a new provider

Want support for Cursor, Windsurf, Aider, Cline, Gemini CLI, or another local harness? See [Adding a New Tool Adapter](../CONTRIBUTING.md#adding-a-new-tool-adapter) in `CONTRIBUTING.md`.
