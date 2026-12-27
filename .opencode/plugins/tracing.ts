import { Plugin } from "@opencode/plugin";
import { writeFileSync, existsSync, mkdirSync } from "fs";
import { join } from "path";

interface TraceSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  operation: string;
  startTime: string;
  endTime?: string;
  duration?: number;
  status: "running" | "success" | "error";
  tool: string;
  args?: Record<string, any>;
  error?: string;
}

interface TraceContext {
  traceId: string;
  rootSpanId: string;
  spans: TraceSpan[];
  startTime: number;
}

const activeTraces: Map<string, TraceContext> = new Map();

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

function ensureDir(dir: string): void {
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

function writeTrace(trace: TraceContext): void {
  const tracesDir = join(process.cwd(), ".opencode", "traces");
  ensureDir(tracesDir);
  const traceFile = join(tracesDir, `${trace.traceId}.json`);

  writeFileSync(
    traceFile,
    JSON.stringify(
      {
        traceId: trace.traceId,
        rootSpanId: trace.rootSpanId,
        spans: trace.spans,
        duration: Date.now() - trace.startTime,
        status: trace.spans.some((s) => s.status === "error") ? "error" : "success",
      },
      null,
      2,
    ),
  );
}

// Observability plugin: records execution spans and writes .opencode/traces/*.json.
// V2 port: V1 returned hooks from a named export; V2 requires a default export
// with an id and setup() that registers hooks on their owning domains.
export default Plugin.define({
  id: "tracing",
  async setup(ctx) {
    const traceKey = ctx.location.directory || process.cwd();

    await ctx.tool.hook("execute.before", (event) => {
      let trace = activeTraces.get(traceKey);

      if (!trace) {
        trace = {
          traceId: generateId(),
          rootSpanId: generateId(),
          spans: [],
          startTime: Date.now(),
        };
        activeTraces.set(traceKey, trace);
      }

      const span: TraceSpan = {
        traceId: trace.traceId,
        spanId: generateId(),
        parentSpanId:
          trace.spans.length > 0 ? trace.spans[trace.spans.length - 1].spanId : undefined,
        operation: `tool.${event.tool}`,
        startTime: new Date().toISOString(),
        status: "running",
        tool: event.tool,
        args: event.input as Record<string, any>,
      };

      trace.spans.push(span);
    });

    await ctx.tool.hook("execute.after", (event) => {
      const trace = activeTraces.get(traceKey);

      if (trace && trace.spans.length > 0) {
        const span = trace.spans[trace.spans.length - 1];
        span.endTime = new Date().toISOString();
        span.duration = Date.now() - new Date(span.startTime).getTime();

        if (event.status === "error") {
          span.status = "error";
          span.error = event.error.message;
        } else {
          span.status = "success";
        }

        writeTrace(trace);
      }
    });

    // V1 "session.idle" hook -> V2 experimental.idle session hook.
    await ctx.session.hook("experimental.idle", () => {
      const trace = activeTraces.get(traceKey);

      if (trace) {
        writeTrace(trace);
        activeTraces.delete(traceKey);
      }
    });
  },
});
