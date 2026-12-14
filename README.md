# Sentry MCP Agent Lab

> Reproducible multi-step MCP Repo Security & Cost Auditor Agent instrumented with **Sentry AI Agent Monitoring (`@sentry/node`)** — built for the [DEV.to Sentry Agent Tracing Challenge](https://dev.to/challenges/sentry-2026-12-02).

![Sentry MCP Agent Lab — Broken vs Fixed Trace Benchmark](./media/sentry-challenge-cover.png)

## Demo

- **Live Interactive Demo & 90s Video Walkthrough**: [https://augustfu-droid.github.io/sentry-mcp-agent-lab/](https://augustfu-droid.github.io/sentry-mcp-agent-lab/)
- **Direct HD Video (1280×720 MP4)**: [https://augustfu-droid.github.io/sentry-mcp-agent-lab/media/sentry-demo.mp4](https://augustfu-droid.github.io/sentry-mcp-agent-lab/media/sentry-demo.mp4)

![Kestrel Repo Auditor Live CLI and Sentry Trace Demo](https://raw.githubusercontent.com/augustfu-droid/sentry-mcp-agent-lab/main/media/sentry-demo-preview.gif)

- **One-Command Local CLI Replay**:
  ```bash
  npm install && npm test
  SENTRY_DSN="https://<key>@o0.ingest.sentry.io/<project>" npm run benchmark:both
  ```

## 4 Real Agent Pathologies Exposed & Fixed

| Pathology | Broken Mode (`--mode broken`) | Fixed Mode (`--mode fixed`) |
| :--- | :--- | :--- |
| **1. MCP Schema Bloat Tax** | 24 verbose MCP tool schemas sent on every turn | Intent-scoped 4 core tools (~82% schema reduction) |
| **2. Volatile System Prompt** | `new Date().toISOString()` in system prefix -> `0%` cache hit | Static system prefix -> positive cross-turn cache hits |
| **3. Silent Tool Failure Loop** | Wrong arg `{ path }` returns `{ ok: true, findings: [] }` -> 4 blind retries & 0/3 MCP bugs caught | Strict schema error + validated `configPath` -> 1 call, 3/3 MCP bugs caught |
| **4. Uncompressed Repo Dump** | Full `package-lock.json` + verbose bodies stuffed into prompt | Lockfile exclusion + deterministic skeleton compression |

## Quick Start (Zero LLM Cost Replay + Live Sentry Tracing)

```bash
npm install
npm test

# Run both modes locally (prints exact JSON benchmark delta)
npm run benchmark:both

# Send real GenAI spans (`gen_ai.invoke_agent`, `gen_ai.chat`, `gen_ai.execute_tool`) to Sentry
SENTRY_DSN="https://<key>@o0.ingest.sentry.io/<project>" npm run benchmark:both
```

Then open **Sentry → Dashboards → AI Agents (Overview / Models / Tools)**, **Performance → AI Spans**, and **Conversations** to inspect the broken vs. fixed waterfalls side by side.

## Companion Open-Source Tools (Kestrel DevTools)
- [agent-usage-radar](https://github.com/augustfu-droid/agent-usage-radar) — Local AI agent token & prompt-cache auditor (`npx agent-usage-radar scan`)
- [tokenguard-mcp](https://github.com/augustfu-droid/tokenguard-mcp) — Zero-dependency repo token budgeter & skeleton compressor
- [mcp-bloat](https://github.com/augustfu-droid/mcp-bloat) — MCP tool schema bloat & token overhead auditor
- [Kestrel DevTools](https://kestreldevtools.site/)
