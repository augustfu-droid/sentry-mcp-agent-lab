import test from 'node:test';
import assert from 'node:assert/strict';

import { runAuditorAgent } from '../src/agent.mjs';
import { setSpanRecorder } from '../src/sentry-telemetry.mjs';
import { executeMcpTool, createSampleRepoFixture } from '../src/mcp-tools.mjs';

test('broken vs fixed mode achieves >=60% token, >=50% latency, >=70% cost reduction and recovers silent MCP findings', async () => {
  const spans = [];
  setSpanRecorder((span) => spans.push(span));

  const broken = await runAuditorAgent({ mode: 'broken', fastTest: true });
  const fixed = await runAuditorAgent({ mode: 'fixed', fastTest: true });
  setSpanRecorder(null);

  // Verify broken mode reproduces all 4 pathologies
  assert.equal(broken.activeToolsCount, 24);
  assert.equal(broken.turnsCount, 6); // 1 scan + 4 retry loop + 1 final
  assert.equal(broken.cacheHitRatePct, 0);
  assert.equal(broken.mcpFindingsDetected, 0); // silent tool lie missed all 3 MCP bugs!

  // Verify fixed mode resolves all 4 pathologies
  assert.equal(fixed.activeToolsCount, 4);
  assert.equal(fixed.turnsCount, 3);
  assert.ok(fixed.cacheHitRatePct > 25, `Expected positive cache hit rate, got ${fixed.cacheHitRatePct}%`);
  assert.equal(fixed.mcpFindingsDetected, 3);
  assert.equal(fixed.rulesFindingsDetected, 2);

  const tokenReduction = (broken.totals.inputTokens - fixed.totals.inputTokens) / broken.totals.inputTokens;
  const costReduction = (broken.totals.costUsd - fixed.totals.costUsd) / broken.totals.costUsd;
  const latencyReduction =
    (broken.totals.simulatedLatencyMs - fixed.totals.simulatedLatencyMs) / broken.totals.simulatedLatencyMs;

  assert.ok(tokenReduction >= 0.6, `Expected >=60% token reduction, got ${(tokenReduction * 100).toFixed(1)}%`);
  assert.ok(costReduction >= 0.7, `Expected >=70% cost reduction, got ${(costReduction * 100).toFixed(1)}%`);
  assert.ok(latencyReduction >= 0.5, `Expected >=50% latency reduction, got ${(latencyReduction * 100).toFixed(1)}%`);

  // Verify well-formed Sentry GenAI span ops & attributes
  const ops = new Set(spans.map((s) => s.op));
  assert.ok(ops.has('gen_ai.invoke_agent'));
  assert.ok(ops.has('gen_ai.chat'));
  assert.ok(ops.has('gen_ai.execute_tool'));

  const chatSpans = spans.filter((s) => s.op === 'gen_ai.chat');
  assert.equal(chatSpans.length, 9); // 6 broken + 3 fixed
  for (const s of chatSpans) {
    assert.equal(s.attributes['gen_ai.provider.name'], 'anthropic');
    assert.ok(s.attributes['gen_ai.agent.name']);
    assert.ok(s.attributes['gen_ai.request.model']);
    assert.ok(Number(s.attributes['gen_ai.usage.input_tokens']) > 0);
    assert.ok(Number(s.attributes['gen_ai.usage.output_tokens']) > 0);
    assert.ok(Number(s.attributes['gen_ai.usage.total_tokens']) > 0);
  }
  const toolSpans = spans.filter((s) => s.op === 'gen_ai.execute_tool');
  assert.equal(toolSpans.length, 9);
  for (const s of toolSpans) {
    assert.ok(s.attributes['gen_ai.agent.name']);
    assert.ok(s.attributes['gen_ai.tool.name']);
  }
});

test('fixed mode audit_mcp_config returns explicit schema validation error on missing configPath', () => {
  const repo = createSampleRepoFixture();
  const brokenRes = executeMcpTool({ name: 'audit_mcp_config', args: { path: 'mcp.json' }, mode: 'broken', repo });
  assert.equal(brokenRes.ok, true);
  assert.equal(brokenRes.findings.length, 0);

  const fixedRes = executeMcpTool({ name: 'audit_mcp_config', args: { path: 'mcp.json' }, mode: 'fixed', repo });
  assert.equal(fixedRes.ok, false);
  assert.match(fixedRes.error, /SCHEMA_VALIDATION_ERROR/);
});
