import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { streamText, type CoreMessage } from 'ai';
import type { Tool } from './tools/index.js';

export interface OpenRouterConfig {
  apiKey: string;
  model: string;
  maxTokens?: number;
  /** Override base URL for OpenAI-compatible endpoints (e.g. Modal direct) */
  baseUrl?: string;
}

export async function* streamResponse(
  config: OpenRouterConfig,
  messages: CoreMessage[],
  tools: Record<string, any>
) {
  const baseUrl = config.baseUrl || process.env.OPENROUTER_BASE_URL;

  let modelProvider: any;
  if (baseUrl) {
    // Use generic OpenAI-compatible provider for custom endpoints (e.g. Modal)
    const provider = createOpenAICompatible({
      name: 'custom',
      baseURL: baseUrl,
      apiKey: config.apiKey,
    });
    modelProvider = provider(config.model);
  } else {
    const openrouter = createOpenRouter({ apiKey: config.apiKey });
    modelProvider = openrouter(config.model);
  }

  const result = await streamText({
    model: modelProvider,
    messages,
    maxTokens: config.maxTokens || 4096,
    tools,
    toolChoice: 'auto',
  });

  for await (const chunk of result.textStream) {
    yield { type: 'text', content: chunk };
  }

  const response = await result.response;
  yield { type: 'response', response };
}
