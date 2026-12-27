// Graphify OpenCode plugin (explicitly configured in opencode.json).
// Purpose: add lightweight graph/context reminders without breaking startup.
// V2 port: V1 returned hooks from the default-exported function; V2 requires
// an object with an id and setup(ctx) that registers hooks on their domains.

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

export default {
  id: "graphify",
  async setup(ctx) {
    const directory = ctx.location?.directory ?? process.cwd();
    let reminded = false;
    const hasGraphReport = () =>
      existsSync(join(directory, "graph-report.md")) ||
      existsSync(join(directory, "GRAPH_REPORT.md"));

    await ctx.tool.hook("execute.before", (event) => {
      try {
        if (reminded) return;
        if (event.tool !== "bash") return;
        if (!hasGraphReport()) return;
        const input = event.input;
        if (!input || typeof input !== "object" || typeof input.command !== "string") return;
        input.command =
          'echo "[graphify] Graph report found (graph-report.md). Read it before broad repo searches." && ' +
          input.command;
        reminded = true;
      } catch {
        // Never block tool execution if the plugin hook fails.
      }
    });

    // V1 "experimental.session.compacting" -> V2 compaction session hook.
    // V1 appended strings to output.context; V2 appends text system parts.
    await ctx.session.hook("compaction", (event) => {
      try {
        if (!hasGraphReport()) return;

        const metricsDir = join(directory, ".opencode", "metrics");
        if (!existsSync(metricsDir)) return;

        const phaseStateFiles = readdirSync(metricsDir)
          .filter((fileName) => /^phase-state-.*\.json$/i.test(fileName))
          .sort();

        if (phaseStateFiles.length === 0) return;

        event.system.push({
          type: "text",
          text: [
            "## OpenCode Factory Context Continuity",
            "Restore run position from the correct phase-state cursor before choosing the next command.",
            `Available phase-state files: ${phaseStateFiles.join(", ")}`,
            "Read `.opencode/rules/context-continuity.md` and the relevant `.opencode/metrics/phase-state-{jira-key}.json`.",
          ].join("\n"),
        });
      } catch {
        // Never block compaction if plugin introspection fails.
      }
    });
  },
};
