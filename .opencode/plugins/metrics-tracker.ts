import { Plugin } from "@opencode/plugin";
import { writeFileSync, readFileSync, existsSync, mkdirSync } from "fs";
import { join } from "path";

interface AgentMetrics {
  totalTasks: number;
  successCount: number;
  failureCount: number;
  avgDuration: number;
  commonFailures: string[];
  lastUsed: string;
}

interface MetricsData {
  agents: Record<string, AgentMetrics>;
}

function ensureDir(dir: string): void {
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

function readJSON<T>(filePath: string, defaultVal: T): T {
  try {
    if (existsSync(filePath)) {
      return JSON.parse(readFileSync(filePath, "utf-8"));
    }
  } catch {}
  return defaultVal;
}

function writeJSON(filePath: string, data: any): void {
  writeFileSync(filePath, JSON.stringify(data, null, 2));
}

// Metrics plugin: tracks per-agent tool success/failure rates in
// .opencode/metrics/agent-performance.json.
// V2 port: V1 returned hooks from a named export; V2 registers them in setup().
export default Plugin.define({
  id: "metrics-tracker",
  async setup(ctx) {
    const metricsDir = join(ctx.location.directory || process.cwd(), ".opencode", "metrics");
    ensureDir(metricsDir);

    const metricsPath = join(metricsDir, "agent-performance.json");

    if (!existsSync(metricsPath)) {
      writeJSON(metricsPath, { agents: {} });
    }

    await ctx.tool.hook("execute.after", (event) => {
      const metrics = readJSON<MetricsData>(metricsPath, { agents: {} });

      const agentName = "current-session";

      if (!metrics.agents[agentName]) {
        metrics.agents[agentName] = {
          totalTasks: 0,
          successCount: 0,
          failureCount: 0,
          avgDuration: 0,
          commonFailures: [],
          lastUsed: new Date().toISOString(),
        };
      }

      const agentMetrics = metrics.agents[agentName];
      agentMetrics.totalTasks++;
      agentMetrics.lastUsed = new Date().toISOString();

      if (event.status === "error") {
        agentMetrics.failureCount++;
        const errorMsg = event.error.message.substring(0, 100);
        if (!agentMetrics.commonFailures.includes(errorMsg)) {
          agentMetrics.commonFailures.push(errorMsg);
          if (agentMetrics.commonFailures.length > 5) {
            agentMetrics.commonFailures.shift();
          }
        }
      } else {
        agentMetrics.successCount++;
      }

      writeJSON(metricsPath, metrics);
    });

    // V1 "session.idle" hook -> V2 experimental.idle session hook.
    await ctx.session.hook("experimental.idle", () => {
      const metrics = readJSON<MetricsData>(metricsPath, { agents: {} });

      const agentName = "current-session";
      if (metrics.agents[agentName]) {
        const agent = metrics.agents[agentName];
        if (agent.totalTasks > 0) {
          agent.avgDuration = Math.round((agent.successCount / agent.totalTasks) * 100);
        }
      }

      writeJSON(metricsPath, metrics);
    });
  },
});
