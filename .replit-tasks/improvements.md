# paperclip-adapter-openrouter — Replit Import Notes

## What This Is
Paperclip adapter for OpenRouter — gives access to 300+ models via single API key.

## Changes Made (2026-05-02)
- Updated default model: `anthropic/claude-3.5-sonnet` → `anthropic/claude-sonnet-4-6`
- Model list in `src/index.ts` already current (Llama 4, GPT-4.1, Gemini 2.5, Claude Sonnet 4.6 etc.)

## How to Test
```bash
npm install
# Set OPENROUTER_API_KEY in env, then run via Paperclip desktop app
```

## Current Model List (static fallback when API unreachable)
Free: Llama 4 Maverick/Scout, Gemma 3 27B, DeepSeek V3, Qwen3 235B, Mistral Small 3.2
Paid frontier: Claude Sonnet 4.6, Claude Opus 4.6, GPT-4.1, o4-mini, Gemini 2.5 Pro/Flash, DeepSeek R1
Paid mid-tier: Claude Haiku 4.5, GPT-4.1 Mini, Mistral Medium 3, Qwen3 235B

## Improvements Roadmap
- [ ] Add vision model entries (GPT-4o, Claude with image support)
- [ ] Add `maxTurns` to configFields UI form
- [ ] Refresh static fallback model list quarterly
