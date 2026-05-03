#!/usr/bin/env node

import { runAgent } from './agent.js';
import { emitEvent } from './stream.js';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({
  options: {
    model: { type: 'string', default: 'anthropic/claude-3.5-sonnet' },
    'max-tokens': { type: 'string', default: '4096' },
    'output-format': { type: 'string', default: 'stream-json' },
    print: { type: 'boolean', default: false },
    'api-key': { type: 'string' },
    'base-url': { type: 'string' },
  },
  allowPositionals: true,
});

async function readStdin(): Promise<string> {
  return new Promise((resolve) => {
    let data = '';
    process.stdin.on('data', chunk => data += chunk);
    process.stdin.on('end', () => resolve(data.trim()));
  });
}

async function main() {
  const prompt = values.print ? await readStdin() : positionals.join(' ');

  if (!prompt) {
    process.stderr.write('Error: No prompt provided\n');
    process.exit(1);
  }

  const apiKey = values['api-key'] || process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    process.stderr.write('Error: OPENROUTER_API_KEY is required\n');
    process.exit(1);
  }

  try {
    await runAgent({
      prompt,
      model: values.model!,
      maxTokens: parseInt(values['max-tokens']!, 10),
      apiKey,
      baseUrl: values['base-url'] || process.env.OPENROUTER_BASE_URL,
      outputFormat: values['output-format'] as 'stream-json' | 'text',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const outputFormat = values['output-format'] || 'stream-json';
    if (outputFormat === 'stream-json') {
      emitEvent({ type: 'error', message: msg });
    } else {
      process.stderr.write(`Error: ${msg}\n`);
    }
    process.exit(1);
  }
}

main();
