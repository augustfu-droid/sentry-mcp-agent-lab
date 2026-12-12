#!/usr/bin/env node
/**
 * CLI benchmark runner for Sentry Agent Tracing Challenge.
 * Usage:
 *   SENTRY_DSN=https://...@o0.ingest.sentry.io/0 node src/run-benchmark.mjs --mode both
 */

import { runAuditorAgent } from './agent.mjs';
import { flushSentryTelemetry, initSentryTelemetry } from './sentry-telemetry.mjs';

const args = process.argv.slice(2);
const modeIdx = args.indexOf('--mode');
const mode = modeIdx >= 0 ? args[modeIdx + 1] : 'both';

const telemetry = initSentryTelemetry();

async function main() {
  const results = {};
  if (mode === 'broken' || mode === 'both') {
    results.broken = await runAuditorAgent({ mode: 'broken' });
  }
  if (mode === 'fixed' || mode === 'both') {
    results.fixed = await runAuditorAgent({ mode: 'fixed' });
  }

  if (results.broken && results.fixed) {
    const b = results.broken.totals;
    const f = results.fixed.totals;
    results.delta = {
      inputTokensReductionPct: Number((((b.inputTokens - f.inputTokens) / b.inputTokens) * 100).toFixed(1)),
      costReductionPct: Number((((b.costUsd - f.costUsd) / b.costUsd) * 100).toFixed(1)),
      latencyReductionPct: Number((((b.simulatedLatencyMs - f.simulatedLatencyMs) / b.simulatedLatencyMs) * 100).toFixed(1)),
      turnsSaved: results.broken.turnsCount - results.fixed.turnsCount,
      mcpFindingsRecovered: results.fixed.mcpFindingsDetected - results.broken.mcpFindingsDetected,
    };
  }

  await flushSentryTelemetry();
  console.log(JSON.stringify({ sentryEnabled: telemetry.enabled, ...results }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
