/**
 * OpenRouter adapter execute() — spawns openrouter-cli subprocess.
 *
 * Fixed for @paperclipai/adapter-utils 2026.403.0 API.
 */

import type {
  AdapterExecutionContext,
  AdapterExecutionResult,
  UsageSummary,
} from "@paperclipai/adapter-utils";
import { asString, asNumber } from "@paperclipai/adapter-utils/server-utils";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  OPENROUTER_GENERATION_ENDPOINT,
  type OpenRouterConfig,
} from "../index.js";
import { loadSkills, renderSkillsForPrompt } from "./skills.js";
import {
  emitInit,
  emitAssistant,
  emitToolCall,
  emitToolResult,
  emitResult,
  emitSystem,
  writeRawStderr,
} from "./transcript.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.resolve(__dirname, "../../cli/dist/index.js");

export async function execute(
  ctx: AdapterExecutionContext
): Promise<AdapterExecutionResult> {
  const { runId, agent, runtime, config: rawConfig, context, onLog, authToken } = ctx;

  const config = rawConfig as unknown as OpenRouterConfig;

  // Resolve model
  const model = asString(rawConfig.model, "openrouter/auto");

  // Build prompt from context (Paperclip passes wake data here)
  const wakeReason = asString(context.wakeReason, "");
  const taskId = asString(context.taskId ?? context.issueId, "");
  const prompt = config.instructionsFilePath
    ? `Agent: ${agent.name}\nTask: ${taskId}\nWake: ${wakeReason}`
    : buildPrompt(agent.name, taskId, wakeReason, context, config);

  const sessionId = runtime.sessionDisplayId ?? runtime.sessionId ?? runId;

  emitInit(onLog, { model, sessionId });

  // Load and inject skills into prompt
  let fullPrompt = prompt;
  try {
    const skills = await loadSkills({ agentConfig: rawConfig, onLog });
    const renderedSkills = renderSkillsForPrompt(skills);
    if (renderedSkills) {
      fullPrompt = `${renderedSkills}\n\n${prompt}`;
    }
  } catch {
    // Skills are optional — proceed without them
  }

  // Spawn openrouter-cli
  const cliArgs = [
    CLI_PATH,
    "--print",
    "--output-format", "stream-json",
    "--model", model,
    "--max-tokens", String(asNumber(rawConfig.maxTokens, 4096)),
    ...(config.baseUrl ? ["--base-url", config.baseUrl] : []),
  ];

  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([, v]) => v !== undefined) as [string, string][]
    ),
    // authToken is Paperclip's internal JWT — not the OpenRouter key. Use config.apiKey first.
    OPENROUTER_API_KEY: config.apiKey ?? process.env.OPENROUTER_API_KEY ?? "",
  };

  const child = spawn("node", cliArgs, {
    cwd: process.cwd(),
    env,
    stdio: ["pipe", "pipe", "pipe"],
  });

  child.stdin.write(fullPrompt);
  child.stdin.end();

  let finalAssistantContent = "";
  const usage: UsageSummary = {
    inputTokens: 0,
    outputTokens: 0,
  };

  const stdoutPromise = new Promise<void>((resolve, reject) => {
    let buffer = "";
    child.stdout.on("data", (chunk: Buffer) => {
      buffer += chunk.toString();
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const event = JSON.parse(line);
          switch (event.type) {
            case "assistant":
              finalAssistantContent += event.content;
              emitAssistant(onLog, event.content);
              break;
            case "tool_use":
              emitToolCall(onLog, {
                name: event.name,
                input: event.input,
                toolUseId: event.id,
              });
              break;
            case "tool_result":
              emitToolResult(onLog, {
                toolUseId: event.id,
                content: event.content,
                isError: event.is_error ?? false,
              });
              break;
            case "error":
              emitSystem(onLog, `CLI error: ${event.message}`);
              break;
            default:
              break;
          }
        } catch {
          emitSystem(onLog, `CLI stdout: ${line}`);
        }
      }
    });
    child.stdout.on("end", resolve);
    child.stdout.on("error", reject);
  });

  const stderrPromise = new Promise<void>((resolve, reject) => {
    child.stderr.on("data", (chunk: Buffer) => {
      writeRawStderr(onLog, chunk.toString());
    });
    child.stderr.on("end", resolve);
    child.stderr.on("error", reject);
  });

  const exitCode = await new Promise<number>((resolve) => {
    child.on("close", (code) => resolve(code ?? 0));
  });

  await Promise.all([stdoutPromise, stderrPromise]);

  // Try to fetch usage from OpenRouter generation endpoint (best-effort)
  try {
    const apiKey = authToken ?? config.apiKey ?? process.env.OPENROUTER_API_KEY ?? "";
    const genRes = await fetch(OPENROUTER_GENERATION_ENDPOINT, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (genRes.ok) {
      const genData = await genRes.json() as { data?: Array<{ usage?: { prompt_tokens?: number; completion_tokens?: number } }> };
      const latest = genData.data?.[0];
      if (latest?.usage) {
        usage.inputTokens = latest.usage.prompt_tokens ?? 0;
        usage.outputTokens = latest.usage.completion_tokens ?? 0;
      }
    }
  } catch {
    // Ignore usage fetch errors
  }

  emitResult(onLog, {
    text: finalAssistantContent.slice(0, 500),
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    isError: exitCode !== 0,
  });

  return {
    exitCode,
    signal: null,
    timedOut: false,
    usage,
    model,
    summary: finalAssistantContent.slice(0, 200) || undefined,
  };
}

function buildPrompt(
  agentName: string,
  taskId: string,
  wakeReason: string,
  context: Record<string, unknown>,
  config: OpenRouterConfig,
): string {
  const parts: string[] = [];

  if (config.systemPrompt) {
    parts.push(config.systemPrompt);
  } else {
    parts.push(`You are ${agentName}, an AI agent running inside Paperclip.`);
  }

  if (taskId) parts.push(`Task ID: ${taskId}`);
  if (wakeReason) parts.push(`Wake reason: ${wakeReason}`);

  const extraContext = typeof context.prompt === "string" ? context.prompt.trim() : "";
  if (extraContext) parts.push(extraContext);

  return parts.join("\n\n");
}
