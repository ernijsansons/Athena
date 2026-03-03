/**
 * Athena LLM Service
 * Routes all LLM requests through Cloudflare AI Gateway
 * Provides automatic fallback: DeepSeek → Kimi → MiniMax
 */

export interface Env {
  AI: any;
  DB: D1Database;
  AI_GATEWAY_ACCOUNT_ID: string;
  AI_GATEWAY_NAME: string;
  DEEPSEEK_API_KEY: string;
  KIMI_API_KEY: string;
  MINIMAX_API_KEY: string;
  DEFAULT_PROVIDER?: string;
  DEFAULT_MODEL?: string;
}

export interface LLMRequest {
  prompt: string;
  model?: string;
  provider?: 'deepseek' | 'kimi' | 'minimax';
  maxTokens?: number;
  temperature?: number;
  metadata?: {
    agentId?: string;
    taskId?: string;
    taskType?: string;
    workflowId?: string;
  };
}

export interface LLMResponse {
  content: string;
  provider: string;
  model: string;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  cost: number;
  cached: boolean;
  latencyMs: number;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // CORS handling
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        },
      });
    }

    try {
      switch (url.pathname) {
        case '/complete':
          return await handleCompletion(request, env);
        case '/embed':
          return await handleEmbedding(request, env);
        case '/health':
          return Response.json({ status: 'healthy', service: 'athena-llm' });
        default:
          return new Response('Not Found', { status: 404 });
      }
    } catch (error: any) {
      console.error('[athena-llm] Error:', error);
      return Response.json(
        { error: error.message || 'Internal server error' },
        { status: 500 }
      );
    }
  },

  // RPC methods for service bindings
  async complete(req: LLMRequest, env: Env): Promise<LLMResponse> {
    return performCompletion(req, env);
  },

  async embed(text: string, env: Env): Promise<number[]> {
    return performEmbedding(text, env);
  },
};

// HTTP Handlers

async function handleCompletion(request: Request, env: Env): Promise<Response> {
  const req = await request.json<LLMRequest>();
  const result = await performCompletion(req, env);
  return Response.json(result);
}

async function handleEmbedding(request: Request, env: Env): Promise<Response> {
  const { text } = await request.json<{ text: string }>();
  const embedding = await performEmbedding(text, env);
  return Response.json({ embedding });
}

// Core Implementation

async function performCompletion(req: LLMRequest, env: Env): Promise<LLMResponse> {
  const startTime = Date.now();
  const provider = req.provider || (env.DEFAULT_PROVIDER as any) || 'deepseek';
  const model = req.model || getDefaultModel(provider);

  const apiKey = getApiKey(provider, env);

  // Build request body
  const body = {
    model,
    messages: [{ role: 'user', content: req.prompt }],
    max_tokens: req.maxTokens || 2000,
    temperature: req.temperature ?? 0.7,
  };

  // TEMPORARY: Call provider directly until AI Gateway is properly configured
  // TODO: Re-enable AI Gateway once format issues are resolved
  const endpoint = getProviderDirectEndpoint(provider);
  const headers: Record<string, string> = {
    'Authorization': `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  };

  // Make request directly to provider
  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`LLM request failed: ${response.status} - ${errorText}`);
  }

  const data = await response.json<any>();
  const latencyMs = Date.now() - startTime;

  // Since we're calling directly, no fallback detection needed
  const actualProvider = provider;
  const cached = false; // Direct calls aren't cached

  // Extract usage
  const usage = data.usage || {};
  const promptTokens = usage.prompt_tokens || 0;
  const completionTokens = usage.completion_tokens || 0;

  // Calculate cost
  const cost = calculateCost(actualProvider, promptTokens, completionTokens);

  // Log usage to D1
  await logUsage(env.DB, {
    provider: actualProvider,
    model,
    promptTokens,
    completionTokens,
    cost,
    latencyMs,
    cached,
    agentId: req.metadata?.agentId,
    taskId: req.metadata?.taskId,
    taskType: req.metadata?.taskType,
    workflowId: req.metadata?.workflowId,
  });

  return {
    content: data.choices?.[0]?.message?.content || '',
    provider: actualProvider,
    model,
    usage: {
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
    },
    cost: cached ? 0 : cost,
    cached,
    latencyMs,
  };
}

async function performEmbedding(text: string, env: Env): Promise<number[]> {
  // Use Workers AI for embeddings
  const response = await env.AI.run('@cf/baai/bge-base-en-v1.5', {
    text: [text],
  });

  return response.data[0];
}

// Helper Functions

function getDefaultModel(provider: string): string {
  const defaults: Record<string, string> = {
    deepseek: 'deepseek-chat',
    kimi: 'moonshot-v1-8k',
    minimax: 'abab6.5g-chat',
  };
  return defaults[provider] || 'deepseek-chat';
}

function getProviderDirectEndpoint(provider: string): string {
  // Direct API endpoints (bypassing AI Gateway temporarily)
  const endpoints: Record<string, string> = {
    deepseek: 'https://api.deepseek.com/v1/chat/completions',
    kimi: 'https://api.moonshot.cn/v1/chat/completions',
    minimax: 'https://api.minimax.chat/v1/chat/completions',
  };
  return endpoints[provider] || endpoints.deepseek;
}

function getApiKey(provider: string, env: Env): string {
  const keyMap: Record<string, string | undefined> = {
    deepseek: env.DEEPSEEK_API_KEY,
    kimi: env.KIMI_API_KEY,
    minimax: env.MINIMAX_API_KEY,
  };

  const key = keyMap[provider];
  if (!key) {
    throw new Error(`API key not configured for provider: ${provider}`);
  }
  return key;
}

function getCacheTTL(taskType?: string): number {
  const ttls: Record<string, number> = {
    classification: 3600, // 1 hour
    formatting: 86400, // 24 hours
    extraction: 3600, // 1 hour
    summarization: 21600, // 6 hours
  };
  return ttls[taskType || ''] || 0; // Default: no cache
}

function getProviderFromStep(step: number): string {
  const providers = ['deepseek', 'kimi', 'minimax'];
  return providers[step] || 'unknown';
}

function calculateCost(provider: string, promptTokens: number, completionTokens: number): number {
  // Pricing in USD per 1M tokens
  const pricing: Record<string, { input: number; output: number }> = {
    deepseek: { input: 0, output: 0 }, // FREE
    kimi: { input: 1.0, output: 1.0 }, // $1.00 per 1M tokens
    minimax: { input: 2.0, output: 2.0 }, // $2.00 per 1M tokens
  };

  const rates = pricing[provider] || pricing.deepseek;
  return ((promptTokens * rates.input) + (completionTokens * rates.output)) / 1_000_000;
}

async function logUsage(db: D1Database, usage: {
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  cost: number;
  latencyMs: number;
  cached: boolean;
  agentId?: string;
  taskId?: string;
  taskType?: string;
  workflowId?: string;
}): Promise<void> {
  try {
    await db.prepare(`
      INSERT INTO llm_usage (
        provider, model, prompt_tokens, completion_tokens,
        cost_usd, latency_ms, cached, agent_id, task_id,
        request_type, workflow_id, timestamp
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    `).bind(
      usage.provider,
      usage.model,
      usage.promptTokens,
      usage.completionTokens,
      usage.cost,
      usage.latencyMs,
      usage.cached ? 1 : 0,
      usage.agentId || null,
      usage.taskId || null,
      usage.taskType || null,
      usage.workflowId || null
    ).run();
  } catch (error) {
    console.error('[athena-llm] Failed to log usage:', error);
    // Don't throw - logging failure shouldn't break the request
  }
}
