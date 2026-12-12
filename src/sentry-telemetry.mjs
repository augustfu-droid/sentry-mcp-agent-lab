/**
 * Sentry AI Agent Monitoring / GenAI OpenTelemetry instrumentation wrapper.
 * Works with any live SENTRY_DSN (`Sentry.init({ dsn, tracesSampleRate: 1.0, sendDefaultPii: false })`)
 * AND supports an in-memory span recorder for deterministic offline unit tests & local benchmarks.
 */

import * as Sentry from '@sentry/node';

let initialized = false;
let recorder = null;

export function setSpanRecorder(fn) {
  recorder = typeof fn === 'function' ? fn : null;
}

export function initSentryTelemetry({
  dsn = process.env.SENTRY_DSN || '',
  environment = process.env.SENTRY_ENVIRONMENT || 'dev-challenge',
  release = 'sentry-mcp-agent-lab@1.0.0',
} = {}) {
  if (initialized) return { enabled: Boolean(dsn) };
  if (dsn) {
    const useFetch = Boolean(
      (process.env.HTTPS_PROXY || process.env.HTTP_PROXY) &&
      typeof Sentry.makeFetchTransport === 'function',
    );
    Sentry.init({
      dsn,
      environment,
      release,
      tracesSampleRate: 1.0,
      sendDefaultPii: false,
      debug: process.env.SENTRY_DEBUG === '1',
      ...(useFetch ? { transport: Sentry.makeFetchTransport } : {}),
    });
  }
  initialized = true;
  return { enabled: Boolean(dsn) };
}

export async function flushSentryTelemetry(timeoutMs = 5000) {
  if (!initialized) return true;
  try {
    return await Sentry.flush(timeoutMs);
  } catch {
    return false;
  }
}

/**
 * Start a Sentry GenAI span (`gen_ai.invoke_agent`, `gen_ai.chat`, `gen_ai.execute_tool`)
 * and mirror recorded attributes to the optional test/benchmark recorder.
 */
export async function withGenAiSpan({ op, name, attributes = {} }, fn) {
  const startedAt = Date.now();
  const captured = {
    op,
    name,
    attributes: { ...attributes },
    status: 'ok',
    durationMs: 0,
  };

  const runInside = async (span) => {
    const setAttr = (key, val) => {
      if (val === undefined || val === null) return;
      captured.attributes[key] = val;
      if (span && typeof span.setAttribute === 'function') {
        span.setAttribute(key, val);
      }
    };

    try {
      const result = await fn({ setAttr });
      captured.durationMs = Math.max(1, Date.now() - startedAt);
      if (recorder) recorder(captured);
      return result;
    } catch (err) {
      captured.status = 'error';
      captured.error = err?.message || String(err);
      captured.durationMs = Math.max(1, Date.now() - startedAt);
      if (span && typeof span.setStatus === 'function') {
        span.setStatus({ code: 2, message: captured.error });
      }
      if (recorder) recorder(captured);
      throw err;
    }
  };

  return Sentry.startSpan(
    {
      op,
      name,
      attributes,
    },
    runInside,
  );
}
