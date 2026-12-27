import { Plugin } from "@opencode/plugin";
import { writeFileSync, readFileSync, existsSync, mkdirSync } from "fs";
import { join } from "path";

interface ConversationTurn {
  from: string;
  to: string;
  prompt: string;
  response: string;
  timestamp: string;
}

interface Conversation {
  id: string;
  turns: ConversationTurn[];
  created: string;
  max_turns: number;
}

interface TaskInput {
  conversation_id?: string;
  prompt?: string;
  agent?: string;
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

const DEFAULT_MAX_TURNS = 5;

// Coordination plugin: stores agent-to-agent conversation history in
// .opencode/shared-state/conversations/ and injects it into task tool calls.
// V2 port: V1 mutated output.args / set output.error; V2 mutates event.input
// and throws from execute.before to reject the tool call.
export default Plugin.define({
  id: "agent-conversation",
  async setup(ctx) {
    const conversationsDir = join(
      ctx.location.directory || process.cwd(),
      ".opencode",
      "shared-state",
      "conversations",
    );
    ensureDir(conversationsDir);

    const loadConversation = (conversationId: string): Conversation =>
      readJSON<Conversation>(join(conversationsDir, `${conversationId}.json`), {
        id: conversationId,
        turns: [],
        created: new Date().toISOString(),
        max_turns: DEFAULT_MAX_TURNS,
      });

    // Intercept task tool calls to inject conversation history.
    await ctx.tool.hook("execute.before", (event) => {
      if (event.tool !== "task") return;

      const input = event.input as TaskInput | undefined;
      if (!input?.conversation_id) return;

      const conversationId = input.conversation_id;
      const conversation = loadConversation(conversationId);

      // Check max turns: reject the tool call the same way V1 set output.error.
      if (conversation.turns.length >= conversation.max_turns) {
        throw new Error(
          `Conversation ${conversationId} exceeded max turns (${conversation.max_turns}). Start a new conversation.`,
        );
      }

      // Inject conversation history into prompt.
      if (conversation.turns.length > 0) {
        const history = conversation.turns
          .map(
            (turn, i) =>
              `Turn ${i + 1}: ${turn.from} → ${turn.to}\nPrompt: ${turn.prompt}\nResponse: ${turn.response}`,
          )
          .join("\n\n");

        const originalPrompt = input.prompt;
        input.prompt = `## Conversation History (Turn ${conversation.turns.length + 1} of ${conversation.max_turns})\n\n${history}\n\n---\n\n## Current Request\n\n${originalPrompt}`;
      }
    });

    // Store conversation turn after task completes.
    await ctx.tool.hook("execute.after", (event) => {
      if (event.tool !== "task" || event.status !== "completed") return;

      const input = event.input as TaskInput | undefined;
      if (!input?.conversation_id) return;

      const conversationId = input.conversation_id;
      const conversation = loadConversation(conversationId);

      const fromAgent = "system";
      const toAgent = input.agent || "unknown";

      conversation.turns.push({
        from: fromAgent,
        to: toAgent,
        prompt: input.prompt || "",
        response: JSON.stringify(event.result),
        timestamp: new Date().toISOString(),
      });

      writeJSON(join(conversationsDir, `${conversationId}.json`), conversation);
    });
  },
});
