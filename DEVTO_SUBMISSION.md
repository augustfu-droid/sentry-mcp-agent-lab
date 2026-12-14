---
title: "My MCP Security Agent Burned 87,297 Tokens and Missed 3/3 Bugs — Sentry Agent Tracing Exposed All 4 Culprits"
published: false
tags: devchallenge, sentrychallenge, ai, mcp
cover_image: https://raw.githubusercontent.com/augustfu-droid/sentry-mcp-agent-lab/main/media/sentry-challenge-cover.png
---

*This is a submission for the [Sentry Agent Tracing Challenge](https://dev.to/challenges/sentry-2026-12-02)*

## What I Built

**Kestrel Repo Auditor (`sentry-mcp-agent-lab`)** is an open-source, multi-step **MCP (Model Context Protocol) Repository Security & FinOps Auditor Agent** built in Node.js and instrumented with `@sentry/node` AI Agent Monitoring (`gen_ai.invoke_agent`, `gen_ai.chat`, `gen_ai.execute_tool`).

It audits developer repositories for real AI-coding supply-chain risks—unpinned `npx` MCP servers, plaintext `http://` MCP endpoints, hardcoded API keys (strictly Zero-Echo redacted), and stealth HTML prompt-injection comments inside `CLAUDE.md` / `AGENTS.md`—while running on a Claude Sonnet 4 pricing/latency profile (`claude-sonnet-4`).

The repository ships with two deterministic, reproducible modes (`--mode broken` vs. `--mode fixed`) so any engineer can run `SENTRY_DSN=... npm run benchmark:both` and immediately compare both traces side-by-side inside Sentry's **AI Agents Dashboard**.

## Demo

- **Live Interactive Demo & 90s Video Walkthrough**: [https://augustfu-droid.github.io/sentry-mcp-agent-lab/](https://augustfu-droid.github.io/sentry-mcp-agent-lab/) (interactive side-by-side OpenTelemetry GenAI Trace Waterfall Explorer + live Zero-Echo MCP & AI Rule Scanner playground)
- **Direct HD Video (1280×720 MP4)**: [https://augustfu-droid.github.io/sentry-mcp-agent-lab/media/sentry-demo.mp4](https://augustfu-droid.github.io/sentry-mcp-agent-lab/media/sentry-demo.mp4)

![Kestrel Repo Auditor Live CLI and Sentry Trace Demo](https://raw.githubusercontent.com/augustfu-droid/sentry-mcp-agent-lab/main/media/sentry-demo-preview.gif)

- **One-Command Local CLI Replay (Zero LLM Cost + Live Sentry Tracing)**:
  ```bash
  git clone https://github.com/augustfu-droid/sentry-mcp-agent-lab.git
  cd sentry-mcp-agent-lab && npm install && npm test
  SENTRY_DSN="<your-sentry-dsn>" npm run benchmark:both
  ```
- **Live Companion Studio & Tools**: [Kestrel DevTools](https://kestreldevtools.site/) ([`agent-usage-radar`](https://github.com/augustfu-droid/agent-usage-radar), [`tokenguard-mcp`](https://github.com/augustfu-droid/tokenguard-mcp), [`mcp-bloat`](https://github.com/augustfu-droid/mcp-bloat))

## Code

- **Public MIT Repository**: [https://github.com/augustfu-droid/sentry-mcp-agent-lab](https://github.com/augustfu-droid/sentry-mcp-agent-lab)
- **Automated Verification**: `npm test` (`2/2` tests passing, verifying all GenAI span attributes and `>=60%` token / `>=70%` cost / `>=50%` latency improvements).

## How I Traced My Agent with Sentry

I instrumented the agent with `@sentry/node` (`tracesSampleRate: 1.0`, `sendDefaultPii: false`) using Sentry's GenAI OpenTelemetry semantic conventions (`src/sentry-telemetry.mjs` and `src/agent.mjs`):

1. **Root Agent Span (`op: "gen_ai.invoke_agent"`)**: Wraps each full audit session with `gen_ai.agent.name`, `gen_ai.conversation.id`, `gen_ai.request.model`, and rolled-up token/cost attributes.
2. **Model Call Spans (`op: "gen_ai.chat"`)**: Records every turn's `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, `gen_ai.usage.cache_read_input_tokens`, `gen_ai.request.messages`, and `gen_ai.response.text`, plus custom FinOps tags (`kestrel.schema_tokens`, `kestrel.cache_hit`, `kestrel.estimated_cost_usd`).
3. **MCP Tool Spans (`op: "gen_ai.execute_tool"`)**: Captures `gen_ai.tool.name`, `gen_ai.tool.type: "mcp"`, `gen_ai.tool.input`, and bounded `gen_ai.tool.output` so silent empty responses jump right out in Sentry's **AI Spans** waterfall and **Dashboards → AI Agents (Overview / Models / Tools)**.

## What the Traces Showed

### 1. Performance Baseline (`--mode broken` vs. `--mode fixed`)

| Metric | Broken Mode (`--mode broken`) | Fixed Mode (`--mode fixed`) | Improvement |
| :--- | :---: | :---: | :---: |
| **Active MCP Tools Sent per Turn** | `24` | `4` | **`-83.3%`** |
| **LLM Turns per Audit** | `6` | `3` | **`-50.0%` (`3` turns saved)** |
| **MCP Schema Overhead Tokens** | `31,104` | `777` | **`-97.5%`** |
| **Total Input Tokens** | `87,297` | `1,294` | **`-98.5%`** |
| **Prompt Cache Hit Rate** | `0.0%` (`0` tok) | `43.6%` (`564` tok) | **Cache restored** |
| **Estimated Cost per Audit** | `$0.272271` | `$0.007715` | **`-97.2%`** |
| **End-to-End Simulated Latency** | `3,063 ms` | `943 ms` | **`-69.2%`** |
| **MCP Security Findings Caught** | **`0 / 3` (MISSED ALL!)** | **`3 / 3` (CAUGHT ALL!)** | **+3 critical/high bugs** |

### 2. What Went Wrong (4 Hidden Pathologies Exposed in the Waterfall)

1. **The MCP Tool Schema Tax (`31,104` wasted tokens)**: Connecting 24 verbose MCP tools across every turn quietly consumed `5,184` tokens *per turn* before the agent even read a single line of repository code.
2. **Volatile System Prompt Cache-Busting (`0.0%` cache hit)**: Injecting `new Date().toISOString()` and a per-turn nonce into the system prompt mutated the prefix hash on every turn, completely disabling prompt caching.
3. **Silent Tool Failure & Blind Retry Storm (`0/3` MCP bugs caught)**: When the agent called `audit_mcp_config` with `{ path: "mcp.json" }` instead of `{ configPath: "mcp.json" }`, the tool returned `{ ok: true, findings: [] }` instead of a schema error. In Sentry's AI Spans view, this showed up as **4 back-to-back `execute_tool` + `chat` retry pairs** burning tokens and still missing all 3 real MCP security vulnerabilities!
4. **Uncompressed Repo Context Dump**: `scan_repo_context` serialized `package-lock.json` (420 dependency blocks) and full function bodies directly into the prompt instead of excluding lockfiles and extracting code skeletons.

### 3. How I Fixed It

1. **Intent-Scoped MCP Tool Routing**: Pruned the per-turn tool manifest from 24 connector schemas down to the 4 security/FinOps tools required for the audit (`mcp-bloat` discipline).
2. **Byte-Identical Static System Prefix**: Removed timestamps/nonces from the system prompt so consecutive turns hit prompt cache (`43.6%` overall cache hit across 3 turns, `>90%` on static prefix).
3. **Fail-Fast Tool Schema Validation**: Replaced `{ ok: true, findings: [] }` with an explicit `SCHEMA_VALIDATION_ERROR` (`retryable: false`) and validated `configPath`, eliminating all 3 wasted retry turns and recovering `3/3` MCP vulnerabilities (`unpinned-npx`, `plaintext-http-mcp`, `hardcoded-secret`).
4. **Lockfile Exclusion + Deterministic Skeleton Compression**: Stripped `package-lock.json` and noisy function bodies while preserving exports, class/method signatures, `mcp.json`, and `CLAUDE.md` (`tokenguard-mcp` pattern).

## Traces and Screenshots

All screenshots below were captured directly from our live Sentry `Explore → Agents` dashboard and `Agent Activity → Timeline` inspector on project `sentry-mcp-agent-lab` (`claude-sonnet-4`, 6 full agent runs, 27 tool calls):

### 1. Sentry Explore → Agents Overview & Conversations (`$0.272` vs. `<$0.01`)
Side-by-side comparison of 3 `kestrel-repo-auditor-broken` runs (`6` messages, `$0.272` each) and 3 `kestrel-repo-auditor-fixed` runs (`3` messages, `<$0.01` each), plus tool call distribution (`audit_mcp_config`: 15 calls vs. `scan_repo_context` / `audit_ai_rules`: 6 calls each):

![Sentry Explore Agents Overview and Conversations](https://raw.githubusercontent.com/augustfu-droid/sentry-mcp-agent-lab/main/media/sentry-ai-overview.png)

### 2. Sentry Agent Activity → Timeline (`broken` 4-Turn Retry Storm & 41K Lockfile Dump)
Inside trace `658acbb1c8ce4633944ef3ee6727abc7`, Sentry's AI Spans view immediately exposes:
- `kestrel-repo-auditor-broken` burning **`87K / $0.272`** across `1.58s`,
- The `41K / $0.126` first turn (`21%` context utilization) caused by dumping raw `package-lock.json` plus a volatile `Current timestamp` / `Run nonce` inside the System prompt,
- **4 consecutive `audit_mcp_config` (`45 B`) + `claude-sonnet-4 chat` (`10.2K / $0.0321`) retry loops** caused by the silent `{ ok: true, findings: [] }` tool lie,
- And directly underneath, `kestrel-repo-auditor-fixed` completing in **`1.6K / <$0.01`** (`781.96ms`):

![Sentry Agent Activity Timeline Broken vs Fixed](https://raw.githubusercontent.com/augustfu-droid/sentry-mcp-agent-lab/main/media/sentry-trace-broken.png)

### 3. Sentry Span Inspector (`fixed` Static Prefix & 3/3 Recovered MCP Security Findings)
Inspecting `claude-sonnet-4 · chat` (`389 in + 118 out = 507 total`, `<$0.01`, `0%` context utilization) under `kestrel-repo-auditor-fixed` confirms the byte-identical static System prompt (zero timestamp/nonce) and all **3 recovered MCP vulnerabilities** (`unpinned-npx`, `plaintext-http-mcp`, `hardcoded-secret`):

![Sentry Fixed Span Inspector Showing Recovered MCP Findings](https://raw.githubusercontent.com/augustfu-droid/sentry-mcp-agent-lab/main/media/sentry-trace-fixed.png)

## Bonus

Beyond cutting cost by **97.2%** and latency by **69.2%**, Sentry's `gen_ai.execute_tool` spans proved something far more dangerous than a high token bill: **a silent "HTTP 200 / ok: true" tool bug can make a security agent report 0 vulnerabilities while burning 4× the budget retrying the exact same broken argument.** Pairing Sentry AI Agent Tracing with deterministic local guardrails ([`agent-usage-radar`](https://github.com/augustfu-droid/agent-usage-radar) and [`tokenguard-mcp`](https://github.com/augustfu-droid/tokenguard-mcp)) closes both the runtime observability gap and the local cost/security gap.
