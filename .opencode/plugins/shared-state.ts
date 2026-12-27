import { Plugin } from "@opencode/plugin";
import { writeFileSync, readFileSync, existsSync, mkdirSync } from "fs";
import { join } from "path";

interface FileModification {
  agent: string;
  timestamp: string;
  file: string;
  action: string;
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

// Coordination plugin: records file modifications in
// .opencode/shared-state/files-modified.json and injects a cross-agent state
// summary during session compaction.
// V2 port: "file.edited" was never a valid V1 hook (it silently did nothing);
// in V2 it is an event on the server event stream.
export default Plugin.define({
  id: "shared-state",
  async setup(ctx) {
    const stateDir = join(ctx.location.directory || process.cwd(), ".opencode", "shared-state");
    ensureDir(stateDir);

    const filesModifiedPath = join(stateDir, "files-modified.json");
    const findingsPath = join(stateDir, "findings.json");

    if (!existsSync(filesModifiedPath)) {
      writeJSON(filesModifiedPath, []);
    }
    if (!existsSync(findingsPath)) {
      writeJSON(findingsPath, []);
    }

    // Note: V1 declared a "file.edited" hook that never existed (dead code), and
    // the V2 event stream does not expose "file.edited" to plugins either
    // ("ignoring unknown event types"). Modifications are tracked from the
    // write tool below, which covers the writes the shared-state rules document.

    // Track write operations as file modifications.
    await ctx.tool.hook("execute.after", (event) => {
      if (event.tool !== "write") return;

      const input = event.input as { filePath?: string } | undefined;
      if (!input?.filePath) return;

      const filesModified = readJSON<FileModification[]>(filesModifiedPath, []);

      filesModified.push({
        agent: "system",
        timestamp: new Date().toISOString(),
        file: input.filePath,
        action: "write",
      });

      writeJSON(filesModifiedPath, filesModified);
    });

    // V1 "experimental.session.compacting" -> V2 compaction session hook.
    // V1 appended strings to output.context; V2 appends text system parts.
    await ctx.session.hook("compaction", (event) => {
      const filesModified = readJSON<FileModification[]>(filesModifiedPath, []);

      if (filesModified.length > 0) {
        const recentFiles = filesModified.slice(-10).map((f) => `${f.file} (${f.action})`);
        event.system.push({
          type: "text",
          text: [
            "## Cross-Agent State",
            "Files modified by other agents:",
            ...recentFiles.map((f) => `- ${f}`),
            "Check `.opencode/shared-state/` for full coordination state.",
          ].join("\n"),
        });
      }
    });
  },
});
