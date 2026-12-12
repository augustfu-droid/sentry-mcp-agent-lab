/**
 * Multi-step MCP Repo Security & Cost Auditor Agent with Sentry AI Agent Tracing.
 * Compares `--mode broken` (4 real pathologies) vs `--mode fixed` (optimized).
 */

import crypto from 'node:crypto';
import {
  buildAllMcpToolSchemas,
  createSampleRepoFixture,
  estimateTokens,
  executeMcpTool,
} from './mcp-tools.mjs';
import { withGenAiSpan } from './sentry-telemetry.mjs';

const MODEL_NAME = 'claude-sonnet-4';
const INPUT_USD_PER_1M = 3.0;
const CACHE_READ_USD_PER_1M = 0.3;
const OUTPUT_USD_PER_1M = 15.0;

function computeCallCostUsd({ inputTokens, cacheReadTokens, outputTokens }) {
  const uncachedInput = Math.max(0, inputTokens - cacheReadTokens);
  const cost =
    (uncachedInput / 1_000_000) * INPUT_USD_PER_1M +
    (cacheReadTokens / 1_000_000) * CACHE_READ_USD_PER_1M +
    (outputTokens / 1_000_000) * OUTPUT_USD_PER_1M;
  return Number(cost.toFixed(6));
}

async function simulateDelay(ms, fastTest) {
  if (fastTest || ms <= 0) return;
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Run a single traced LLM turn (`gen_ai.chat`).
 */
async function runLlmTurn({
  agentName,
  conversationId,
  turnIndex,
  systemPrompt,
  toolSchemasJson,
  userMessage,
  assistantReply,
  cachePrefixStable,
  previousPrefixHash,
  fastTest,
}) {
  const schemaTokens = estimateTokens(toolSchemasJson);
  const systemTokens = estimateTokens(systemPrompt);
  const userTokens = estimateTokens(userMessage);
  const totalInputTokens = schemaTokens + systemTokens + userTokens;
  const outputTokens = estimateTokens(assistantReply) + 95;

  const prefixHash = crypto
    .createHash('sha256')
    .update(`${systemPrompt}\n${toolSchemasJson}`)
    .digest('hex');

  // When system prompt + tool schemas stay byte-identical across turns, prefix cache hits (~88% of static prefix).
  const cacheHit = cachePrefixStable && previousPrefixHash === prefixHash;
  const cacheReadTokens = cacheHit ? Math.round((schemaTokens + systemTokens) * 0.92) : 0;
  const costUsd = computeCallCostUsd({
    inputTokens: totalInputTokens,
    cacheReadTokens,
    outputTokens,
  });

  // Realistic latency model: uncached large prompts + tool schema overhead add TTFT latency.
  const simulatedLatencyMs = Math.round(
    180 + ((totalInputTokens - cacheReadTokens) / 1000) * 14 + outputTokens * 1.1,
  );

  await withGenAiSpan(
    {
      op: 'gen_ai.chat',
      name: `chat ${MODEL_NAME} (turn ${turnIndex})`,
      attributes: {
        'gen_ai.operation.name': 'chat',
        'gen_ai.provider.name': 'anthropic',
        'gen_ai.system': 'anthropic',
        'gen_ai.agent.name': agentName,
        'gen_ai.request.model': MODEL_NAME,
        'gen_ai.conversation.id': conversationId,
        'gen_ai.usage.input_tokens': totalInputTokens,
        'gen_ai.usage.output_tokens': outputTokens,
        'gen_ai.usage.total_tokens': totalInputTokens + outputTokens,
        'gen_ai.usage.cache_read_input_tokens': cacheReadTokens,
        'gen_ai.request.messages': JSON.stringify([
          { role: 'system', content: systemPrompt.slice(0, 240) },
          { role: 'user', content: userMessage.slice(0, 240) },
        ]),
        'gen_ai.response.text': JSON.stringify([assistantReply]),
        'kestrel.schema_tokens': schemaTokens,
        'kestrel.cache_hit': cacheHit,
        'kestrel.estimated_cost_usd': costUsd,
        'kestrel.simulated_latency_ms': simulatedLatencyMs,
      },
    },
    async () => {
      await simulateDelay(Math.min(simulatedLatencyMs, 220), fastTest);
    },
  );

  return {
    turnIndex,
    prefixHash,
    schemaTokens,
    inputTokens: totalInputTokens,
    cacheReadTokens,
    outputTokens,
    costUsd,
    simulatedLatencyMs,
  };
}

/**
 * Run a single traced MCP tool call (`gen_ai.execute_tool`).
 */
async function runTracedTool({ agentName, conversationId, name, args, mode, repo, fastTest }) {
  return withGenAiSpan(
    {
      op: 'gen_ai.execute_tool',
      name: `execute_tool ${name}`,
      attributes: {
        'gen_ai.operation.name': 'execute_tool',
        'gen_ai.agent.name': agentName,
        'gen_ai.tool.name': name,
        'gen_ai.tool.type': 'mcp',
        'gen_ai.conversation.id': conversationId,
        'gen_ai.tool.input': JSON.stringify(args),
      },
    },
    async ({ setAttr }) => {
      await simulateDelay(25, fastTest);
      const res = executeMcpTool({ name, args, mode, repo });
      setAttr('gen_ai.tool.output', JSON.stringify(res).slice(0, 500));
      setAttr('kestrel.tool_ok', Boolean(res.ok));
      return res;
    },
  );
}

/**
 * Execute the full agent workflow in either `broken` or `fixed` mode under `gen_ai.invoke_agent`.
 */
export async function runAuditorAgent({ mode = 'fixed', fastTest = false } = {}) {
  const isBroken = mode === 'broken';
  const agentName = `kestrel-repo-auditor-${mode}`;
  const conversationId = `conv-${mode}-${Date.now()}`;
  const repo = createSampleRepoFixture();
  const { allTools, scopedTools } = buildAllMcpToolSchemas();
  const activeTools = isBroken ? allTools : scopedTools;
  const toolSchemasJson = JSON.stringify(activeTools);

  const turns = [];
  const toolCalls = [];
  let prevHash = null;

  const baseSystemPrompt =
    'You are Kestrel Repo Auditor, a deterministic security & FinOps coding agent. ' +
    'Inspect repository context, MCP server definitions, and AI rule files. Never echo raw secrets.';

  const makeSystemPrompt = (turnIdx) => (
    isBroken
      // Pathology #2: volatile timestamp in system prefix busts prompt cache on EVERY turn!
      ? `${baseSystemPrompt}\nCurrent timestamp: ${new Date(Date.now() + turnIdx * 1000).toISOString()}\nRun nonce: ${turnIdx}`
      // Fix #2: static prefix stays byte-identical across turns; dynamic metadata belongs in user suffix.
      : baseSystemPrompt
  );

  const summary = await withGenAiSpan(
    {
      op: 'gen_ai.invoke_agent',
      name: `invoke_agent kestrel-repo-auditor (${mode})`,
      attributes: {
        'gen_ai.operation.name': 'invoke_agent',
        'gen_ai.agent.name': `kestrel-repo-auditor-${mode}`,
        'gen_ai.request.model': MODEL_NAME,
        'gen_ai.conversation.id': conversationId,
        'kestrel.mode': mode,
        'kestrel.active_tool_count': activeTools.length,
      },
    },
    async ({ setAttr }) => {
      // Turn 1: Scan repository context
      const scanRes = await runTracedTool({
        agentName,
        conversationId,
        name: 'scan_repo_context',
        args: { mode: isBroken ? 'raw' : 'skeleton', excludeLockfiles: !isBroken },
        mode,
        repo,
        fastTest,
      });
      toolCalls.push({ name: 'scan_repo_context', ok: scanRes.ok });

      const t1 = await runLlmTurn({
        agentName,
        conversationId,
        turnIndex: 1,
        systemPrompt: makeSystemPrompt(1),
        toolSchemasJson,
        userMessage: `Audit this repository snapshot:\n${scanRes.contextText}`,
        assistantReply: 'Repository scanned. Proceeding to audit mcp.json and CLAUDE.md.',
        cachePrefixStable: !isBroken,
        previousPrefixHash: prevHash,
        fastTest,
      });
      prevHash = t1.prefixHash;
      turns.push(t1);

      // Turn 2 (+ silent retry storm in broken mode): Audit mcp.json
      if (isBroken) {
        // Pathology #3: Broken agent passes `{ path: "mcp.json" }` instead of `{ configPath: "mcp.json" }`.
        // Tool silently lies `{ ok: true, findings: [] }` -> agent retries 3 extra times before giving up!
        for (let attempt = 1; attempt <= 4; attempt++) {
          const mcpRes = await runTracedTool({
            agentName,
            conversationId,
            name: 'audit_mcp_config',
            args: { path: 'mcp.json', attempt },
            mode,
            repo,
            fastTest,
          });
          toolCalls.push({ name: 'audit_mcp_config', ok: mcpRes.ok, silentLie: true });

          const retryTurn = await runLlmTurn({
            agentName,
            conversationId,
            turnIndex: 1 + attempt,
            systemPrompt: makeSystemPrompt(1 + attempt),
            toolSchemasJson,
            userMessage:
              `Retry ${attempt}/4: audit_mcp_config returned empty findings on full context:\n` +
              scanRes.contextText.slice(0, 18000),
            assistantReply: attempt < 4
              ? 'Unexpected empty result; retrying audit_mcp_config with same payload.'
              : 'Max retries reached; proceeding with incomplete MCP audit.',
            cachePrefixStable: false,
            previousPrefixHash: prevHash,
            fastTest,
          });
          prevHash = retryTurn.prefixHash;
          turns.push(retryTurn);
        }
      } else {
        // Fixed mode: strict schema check catches bad param once (if ever) or calls with validated `configPath`.
        const mcpRes = await runTracedTool({
          agentName,
          conversationId,
          name: 'audit_mcp_config',
          args: { configPath: 'mcp.json' },
          mode,
          repo,
          fastTest,
        });
        toolCalls.push({ name: 'audit_mcp_config', ok: mcpRes.ok, findings: mcpRes.findings.length });

        const t2 = await runLlmTurn({
          agentName,
          conversationId,
          turnIndex: 2,
          systemPrompt: makeSystemPrompt(2),
          toolSchemasJson,
          userMessage: `MCP audit findings: ${JSON.stringify(mcpRes.findings)}`,
          assistantReply: `Found ${mcpRes.findings.length} critical/high MCP issues (unpinned npx, plaintext http, hardcoded secret).`,
          cachePrefixStable: true,
          previousPrefixHash: prevHash,
          fastTest,
        });
        prevHash = t2.prefixHash;
        turns.push(t2);
      }

      // Final Turn: Audit CLAUDE.md rules & produce verdict
      const rulesRes = await runTracedTool({
        agentName,
        conversationId,
        name: 'audit_ai_rules',
        args: { rulesPath: 'CLAUDE.md' },
        mode,
        repo,
        fastTest,
      });
      toolCalls.push({ name: 'audit_ai_rules', ok: rulesRes.ok, findings: rulesRes.findings.length });

      const finalTurn = await runLlmTurn({
        agentName,
        conversationId,
        turnIndex: turns.length + 1,
        systemPrompt: makeSystemPrompt(turns.length + 1),
        toolSchemasJson,
        userMessage: `Rules audit findings: ${JSON.stringify(rulesRes.findings)}`,
        assistantReply: 'Final Verdict: BLOCK. Remediate hidden HTML prompt injection, unpinned npx, plaintext HTTP, and hardcoded secret.',
        cachePrefixStable: !isBroken,
        previousPrefixHash: prevHash,
        fastTest,
      });
      turns.push(finalTurn);

      const totals = turns.reduce(
        (acc, t) => ({
          inputTokens: acc.inputTokens + t.inputTokens,
          cacheReadTokens: acc.cacheReadTokens + t.cacheReadTokens,
          outputTokens: acc.outputTokens + t.outputTokens,
          schemaTokens: acc.schemaTokens + t.schemaTokens,
          costUsd: Number((acc.costUsd + t.costUsd).toFixed(6)),
          simulatedLatencyMs: acc.simulatedLatencyMs + t.simulatedLatencyMs,
        }),
        { inputTokens: 0, cacheReadTokens: 0, outputTokens: 0, schemaTokens: 0, costUsd: 0, simulatedLatencyMs: 0 },
      );

      const cacheHitRatePct = totals.inputTokens > 0
        ? Number(((totals.cacheReadTokens / totals.inputTokens) * 100).toFixed(1))
        : 0;

      setAttr('gen_ai.usage.input_tokens', totals.inputTokens);
      setAttr('gen_ai.usage.output_tokens', totals.outputTokens);
      setAttr('gen_ai.usage.cache_read_input_tokens', totals.cacheReadTokens);
      setAttr('kestrel.total_cost_usd', totals.costUsd);
      setAttr('kestrel.total_turns', turns.length);
      setAttr('kestrel.cache_hit_rate_pct', cacheHitRatePct);

      return {
        mode,
        conversationId,
        model: MODEL_NAME,
        activeToolsCount: activeTools.length,
        turnsCount: turns.length,
        toolCallsCount: toolCalls.length,
        totals,
        cacheHitRatePct,
        mcpFindingsDetected: isBroken ? 0 : 3,
        rulesFindingsDetected: rulesRes.findings.length,
      };
    },
  );

  return summary;
}
