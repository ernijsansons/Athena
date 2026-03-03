/**
 * Athena Core - API Gateway
 * Main entry point and service orchestrator
 */

export interface Env {
  DB: D1Database;
  CACHE: KVNamespace;
  LLM_SERVICE: any;
  MEMORY_SERVICE: any;
  WEB_SERVICE: any;
  JOBS_SERVICE: any;
  AGENTS_SERVICE: any;
  TASK_QUEUE: Queue;
  NOTIFICATION_QUEUE: Queue;
  ADMIN_SECRET?: string;
  JWT_SECRET?: string;
  CORS_ORIGINS?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

// Current version for update tracking
const ATHENA_VERSION = '2.0.2';
const OPENCLAW_MIN_VERSION = '2026.3.2';

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // CORS preflight
    if (request.method === 'OPTIONS') {
      return handleCORS(request, env);
    }

    // Health check
    if (url.pathname === '/health') {
      return Response.json({
        status: 'healthy',
        service: 'athena-core',
        timestamp: new Date().toISOString(),
      });
    }

    // Telegram webhook for incoming messages
    if (url.pathname === '/telegram/webhook') {
      return await handleTelegramWebhook(request, env);
    }

    // API routes
    if (url.pathname.startsWith('/api/v2')) {
      return await handleAPIRequest(request, url, env);
    }

    // Root
    if (url.pathname === '/') {
      return Response.json({
        name: 'Athena V2',
        version: '2.0.0',
        description: 'AI Chief of Staff - API Gateway',
        endpoints: {
          health: '/health',
          api: '/api/v2/*',
          docs: 'https://dashboard.erlvinc.com/docs/athena',
        },
      });
    }

    return new Response('Not Found', { status: 404 });
  },
};

// ===========================================
// CORS Handling
// ===========================================

function handleCORS(request: Request, env: Env): Response {
  const origin = request.headers.get('Origin') || '';
  const allowedOrigins = env.CORS_ORIGINS?.split(',').map(o => o.trim()) || [];

  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
  };

  // Only allow if origin is in allowlist (no wildcard support in production)
  if (origin && allowedOrigins.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }

  return new Response(null, { headers });
}

function addCORSHeaders(response: Response, request: Request, env: Env): Response {
  const origin = request.headers.get('Origin') || '';
  const allowedOrigins = env.CORS_ORIGINS?.split(',').map(o => o.trim()) || [];

  // Only allow if origin is in allowlist
  if (origin && allowedOrigins.includes(origin)) {
    const headers = new Headers(response.headers);
    headers.set('Access-Control-Allow-Origin', origin);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }

  return response;
}

// ===========================================
// Authentication
// ===========================================

function checkAuth(request: Request, env: Env): { authorized: boolean; error?: string } {
  const authHeader = request.headers.get('Authorization');

  if (!authHeader) {
    return { authorized: false, error: 'Missing Authorization header' };
  }

  const [type, token] = authHeader.split(' ');

  if (type === 'Bearer') {
    // For now, simple secret check
    // In production, implement JWT validation
    if (token === env.ADMIN_SECRET) {
      return { authorized: true };
    }
  }

  return { authorized: false, error: 'Invalid token' };
}

// ===========================================
// API Request Handling
// ===========================================

async function handleAPIRequest(request: Request, url: URL, env: Env): Promise<Response> {
  try {
    // Extract path components
    const pathParts = url.pathname.split('/').filter(Boolean);
    // pathParts = ['api', 'v2', resource, ...]

    if (pathParts.length < 3) {
      return Response.json({ error: 'Invalid API path' }, { status: 400 });
    }

    const resource = pathParts[2]; // tasks, agents, etc.

    let response: Response;

    switch (resource) {
      case 'tasks':
        response = await handleTasksAPI(request, url, pathParts, env);
        break;
      case 'agents':
        response = await handleAgentsAPI(request, url, pathParts, env);
        break;
      case 'gateway':
        response = await handleGatewayAPI(request, url, pathParts, env);
        break;
      case 'llm':
        response = await handleLLMAPI(request, env);
        break;
      case 'web':
        response = await handleWebAPI(request, env);
        break;
      case 'memory':
        response = await handleMemoryAPI(request, env);
        break;
      case 'jobs':
        response = await handleJobsAPI(request, env);
        break;
      default:
        response = Response.json({ error: 'Unknown API resource' }, { status: 404 });
    }

    return addCORSHeaders(response, request, env);
  } catch (error: any) {
    console.error('[athena-core] API error:', error);
    const response = Response.json(
      { error: error.message || 'Internal server error' },
      { status: 500 }
    );
    return addCORSHeaders(response, request, env);
  }
}

// ===========================================
// Tasks API
// ===========================================

async function handleTasksAPI(
  request: Request,
  url: URL,
  pathParts: string[],
  env: Env
): Promise<Response> {
  // Require authentication for all tasks endpoints
  const auth = checkAuth(request, env);
  if (!auth.authorized) {
    return Response.json({ error: auth.error || 'Unauthorized' }, { status: 401 });
  }

  const method = request.method;

  // GET /api/v2/tasks - List tasks
  if (method === 'GET' && pathParts.length === 3) {
    const status = url.searchParams.get('status');
    const department = url.searchParams.get('department');
    const limit = parseInt(url.searchParams.get('limit') || '50');
    const offset = parseInt(url.searchParams.get('offset') || '0');

    let query = 'SELECT * FROM tasks WHERE 1=1';
    const params: any[] = [];

    if (status) {
      query += ' AND status = ?';
      params.push(status);
    }

    if (department) {
      query += ' AND department = ?';
      params.push(department);
    }

    query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);

    const result = await env.DB.prepare(query).bind(...params).all();

    return Response.json({
      tasks: result.results,
      pagination: {
        limit,
        offset,
        total: result.results.length,
      },
    });
  }

  // POST /api/v2/tasks - Create task
  if (method === 'POST' && pathParts.length === 3) {
    const body = await request.json<any>();
    const { description, priority, department } = body;

    if (!description) {
      return Response.json({ error: 'Description required' }, { status: 400 });
    }

    const taskId = crypto.randomUUID();

    await env.DB.prepare(`
      INSERT INTO tasks (id, description, status, priority, department, created_at)
      VALUES (?, ?, 'pending', ?, ?, datetime('now'))
    `).bind(taskId, description, priority || 5, department || null).run();

    // Queue for processing
    await env.TASK_QUEUE.send({
      type: 'task',
      task_id: taskId,
      action: 'process',
      priority: priority || 5,
      department: department || 'general',
      payload: body,
    });

    return Response.json({
      success: true,
      taskId,
      message: 'Task created and queued for processing',
    }, { status: 201 });
  }

  // GET /api/v2/tasks/:id - Get task by ID
  if (method === 'GET' && pathParts.length === 4) {
    const taskId = pathParts[3];

    const task = await env.DB.prepare(`
      SELECT * FROM tasks WHERE id = ?
    `).bind(taskId).first();

    if (!task) {
      return Response.json({ error: 'Task not found' }, { status: 404 });
    }

    return Response.json({ task });
  }

  // PUT /api/v2/tasks/:id - Update task
  if (method === 'PUT' && pathParts.length === 4) {
    const taskId = pathParts[3];
    const body = await request.json<any>();

    const { status, result, error_message } = body;

    let query = 'UPDATE tasks SET updated_at = datetime(\'now\')';
    const params: any[] = [];

    if (status) {
      query += ', status = ?';
      params.push(status);
    }

    if (result !== undefined) {
      query += ', result = ?';
      params.push(typeof result === 'string' ? result : JSON.stringify(result));
    }

    if (error_message) {
      query += ', error_message = ?';
      params.push(error_message);
    }

    query += ' WHERE id = ?';
    params.push(taskId);

    await env.DB.prepare(query).bind(...params).run();

    return Response.json({ success: true, message: 'Task updated' });
  }

  return Response.json({ error: 'Method not allowed' }, { status: 405 });
}

// ===========================================
// Agents API
// ===========================================

async function handleAgentsAPI(
  request: Request,
  url: URL,
  pathParts: string[],
  env: Env
): Promise<Response> {
  // Require authentication for all agents endpoints
  const auth = checkAuth(request, env);
  if (!auth.authorized) {
    return Response.json({ error: auth.error || 'Unauthorized' }, { status: 401 });
  }

  const method = request.method;

  // GET /api/v2/agents - List agents
  if (method === 'GET' && pathParts.length === 3) {
    const result = await env.DB.prepare(`
      SELECT * FROM agents ORDER BY created_at DESC
    `).all();

    return Response.json({ agents: result.results });
  }

  // POST /api/v2/agents/message - Send message to Athena Chief
  if (method === 'POST' && pathParts[3] === 'message') {
    // Require authentication
    const auth = checkAuth(request, env);
    if (!auth.authorized) {
      return Response.json({ error: auth.error || 'Unauthorized' }, { status: 401 });
    }

    const { message } = await request.json<{ message: string }>();

    const response = await env.AGENTS_SERVICE.sendMessage({
      agentId: 'athena-chief',
      message
    });

    return Response.json(response);
  }

  // GET /api/v2/agents/:id - Get agent status
  if (method === 'GET' && pathParts.length === 4) {
    const agentId = pathParts[3];

    const agent = await env.DB.prepare(`
      SELECT * FROM agents WHERE id = ?
    `).bind(agentId).first();

    if (!agent) {
      return Response.json({ error: 'Agent not found' }, { status: 404 });
    }

    return Response.json({ agent });
  }

  return Response.json({ error: 'Method not allowed' }, { status: 405 });
}

// ===========================================
// Gateway Monitoring API
// ===========================================

async function handleGatewayAPI(
  request: Request,
  url: URL,
  pathParts: string[],
  env: Env
): Promise<Response> {
  // Require authentication for all gateway endpoints
  const auth = checkAuth(request, env);
  if (!auth.authorized) {
    return Response.json({ error: auth.error || 'Unauthorized' }, { status: 401 });
  }

  const method = request.method;
  const action = pathParts[3]; // health, metrics, usage, costs, stats

  // GET /api/v2/gateway/health - Provider health status
  if (method === 'GET' && action === 'health') {
    const lookbackMinutes = parseInt(url.searchParams.get('minutes') || '5');

    const providers = ['deepseek', 'kimi', 'minimax'];
    const healthData = [];

    for (const provider of providers) {
      const stats = await env.DB.prepare(`
        SELECT
          COUNT(*) as request_count,
          AVG(latency_ms) as avg_latency,
          MAX(timestamp) as last_request,
          SUM(CASE WHEN latency_ms > 5000 THEN 1 ELSE 0 END) * 1.0 / COUNT(*) as error_rate
        FROM llm_usage
        WHERE provider = ?
          AND timestamp > datetime('now', '-' || ? || ' minutes')
      `).bind(provider, lookbackMinutes).first();

      const isHealthy = stats && stats.request_count > 0 && stats.error_rate < 0.1;

      healthData.push({
        provider,
        status: isHealthy ? 'healthy' : (stats?.request_count > 0 ? 'degraded' : 'unknown'),
        request_count: stats?.request_count || 0,
        avg_latency_ms: stats?.avg_latency || 0,
        error_rate: stats?.error_rate || 0,
        last_request: stats?.last_request || null,
      });
    }

    return Response.json({ providers: healthData, lookback_minutes: lookbackMinutes });
  }

  // GET /api/v2/gateway/metrics - Real-time metrics
  if (method === 'GET' && action === 'metrics') {
    const lookbackMinutes = parseInt(url.searchParams.get('minutes') || '5');

    // Overall metrics
    const overall = await env.DB.prepare(`
      SELECT
        COUNT(*) as total_requests,
        SUM(prompt_tokens) as total_prompt_tokens,
        SUM(completion_tokens) as total_completion_tokens,
        SUM(total_tokens) as total_tokens,
        SUM(cost_usd) as total_cost_usd,
        AVG(latency_ms) as avg_latency_ms,
        SUM(cached) as cache_hits,
        COUNT(*) - SUM(cached) as cache_misses
      FROM llm_usage
      WHERE timestamp > datetime('now', '-' || ? || ' minutes')
    `).bind(lookbackMinutes).first();

    const requests_per_second = overall.total_requests / (lookbackMinutes * 60);
    const tokens_per_second = overall.total_tokens / (lookbackMinutes * 60);
    const cost_per_hour = (overall.total_cost_usd / (lookbackMinutes / 60));
    const cache_hit_rate = overall.total_requests > 0
      ? (overall.cache_hits / overall.total_requests) * 100
      : 0;

    return Response.json({
      time_window_minutes: lookbackMinutes,
      requests: {
        total: overall.total_requests || 0,
        per_second: requests_per_second || 0,
      },
      tokens: {
        prompt: overall.total_prompt_tokens || 0,
        completion: overall.total_completion_tokens || 0,
        total: overall.total_tokens || 0,
        per_second: tokens_per_second || 0,
      },
      cost: {
        total_usd: overall.total_cost_usd || 0,
        per_hour_usd: cost_per_hour || 0,
      },
      performance: {
        avg_latency_ms: overall.avg_latency_ms || 0,
      },
      cache: {
        hits: overall.cache_hits || 0,
        misses: overall.cache_misses || 0,
        hit_rate_percent: cache_hit_rate,
      },
    });
  }

  // GET /api/v2/gateway/usage - Historical usage by provider
  if (method === 'GET' && action === 'usage') {
    const hours = parseInt(url.searchParams.get('hours') || '24');
    const provider = url.searchParams.get('provider');

    let query = `
      SELECT
        provider,
        COUNT(*) as request_count,
        SUM(prompt_tokens) as prompt_tokens,
        SUM(completion_tokens) as completion_tokens,
        SUM(total_tokens) as total_tokens,
        SUM(cost_usd) as cost_usd,
        AVG(latency_ms) as avg_latency_ms
      FROM llm_usage
      WHERE timestamp > datetime('now', '-' || ? || ' hours')
    `;
    const params: any[] = [hours];

    if (provider) {
      query += ' AND provider = ?';
      params.push(provider);
    }

    query += ' GROUP BY provider ORDER BY request_count DESC';

    const result = await env.DB.prepare(query).bind(...params).all();

    return Response.json({
      time_window_hours: hours,
      providers: result.results,
    });
  }

  // GET /api/v2/gateway/costs - Cost breakdown
  if (method === 'GET' && action === 'costs') {
    const hours = parseInt(url.searchParams.get('hours') || '24');

    // By provider
    const byProvider = await env.DB.prepare(`
      SELECT
        provider,
        SUM(cost_usd) as total_cost_usd,
        COUNT(*) as request_count,
        SUM(total_tokens) as total_tokens,
        AVG(cost_usd) as avg_cost_per_request
      FROM llm_usage
      WHERE timestamp > datetime('now', '-' || ? || ' hours')
      GROUP BY provider
      ORDER BY total_cost_usd DESC
    `).bind(hours).all();

    // By agent (top 10)
    const byAgent = await env.DB.prepare(`
      SELECT
        agent_id,
        SUM(cost_usd) as total_cost_usd,
        COUNT(*) as request_count
      FROM llm_usage
      WHERE timestamp > datetime('now', '-' || ? || ' hours')
        AND agent_id IS NOT NULL
      GROUP BY agent_id
      ORDER BY total_cost_usd DESC
      LIMIT 10
    `).bind(hours).all();

    // By request type
    const byRequestType = await env.DB.prepare(`
      SELECT
        request_type,
        SUM(cost_usd) as total_cost_usd,
        COUNT(*) as request_count
      FROM llm_usage
      WHERE timestamp > datetime('now', '-' || ? || ' hours')
        AND request_type IS NOT NULL
      GROUP BY request_type
      ORDER BY total_cost_usd DESC
    `).bind(hours).all();

    return Response.json({
      time_window_hours: hours,
      by_provider: byProvider.results,
      by_agent: byAgent.results,
      by_request_type: byRequestType.results,
    });
  }

  // GET /api/v2/gateway/stats - Overall statistics
  if (method === 'GET' && action === 'stats') {
    const period = url.searchParams.get('period') || '24h'; // 24h, 7d, 30d

    let hours: number;
    switch (period) {
      case '7d':
        hours = 24 * 7;
        break;
      case '30d':
        hours = 24 * 30;
        break;
      case '24h':
      default:
        hours = 24;
    }

    const stats = await env.DB.prepare(`
      SELECT
        COUNT(*) as total_requests,
        SUM(cost_usd) as total_cost_usd,
        SUM(total_tokens) as total_tokens,
        AVG(latency_ms) as avg_latency_ms,
        MIN(timestamp) as first_request,
        MAX(timestamp) as last_request
      FROM llm_usage
      WHERE timestamp > datetime('now', '-' || ? || ' hours')
    `).bind(hours).first();

    // Get provider distribution
    const providerDist = await env.DB.prepare(`
      SELECT
        provider,
        COUNT(*) as request_count,
        COUNT(*) * 100.0 / (SELECT COUNT(*) FROM llm_usage WHERE timestamp > datetime('now', '-' || ? || ' hours')) as percentage
      FROM llm_usage
      WHERE timestamp > datetime('now', '-' || ? || ' hours')
      GROUP BY provider
    `).bind(hours, hours).all();

    return Response.json({
      period,
      time_window_hours: hours,
      total_requests: stats?.total_requests || 0,
      total_cost_usd: stats?.total_cost_usd || 0,
      total_tokens: stats?.total_tokens || 0,
      avg_latency_ms: stats?.avg_latency_ms || 0,
      first_request: stats?.first_request || null,
      last_request: stats?.last_request || null,
      provider_distribution: providerDist.results,
    });
  }

  // GET /api/v2/gateway/chart - Time-series data for charts
  if (method === 'GET' && action === 'chart') {
    const hours = parseInt(url.searchParams.get('hours') || '24');
    const interval = url.searchParams.get('interval') || '1h'; // 5m, 15m, 1h, 6h

    // Convert interval to minutes
    let intervalMinutes: number;
    switch (interval) {
      case '5m':
        intervalMinutes = 5;
        break;
      case '15m':
        intervalMinutes = 15;
        break;
      case '6h':
        intervalMinutes = 360;
        break;
      case '1h':
      default:
        intervalMinutes = 60;
    }

    // Time-series data grouped by interval
    const timeSeries = await env.DB.prepare(`
      SELECT
        strftime('%Y-%m-%d %H:%M', datetime(timestamp, '-' || (strftime('%M', timestamp) % ?) || ' minutes')) as time_bucket,
        provider,
        COUNT(*) as request_count,
        SUM(cost_usd) as cost_usd,
        AVG(latency_ms) as avg_latency_ms
      FROM llm_usage
      WHERE timestamp > datetime('now', '-' || ? || ' hours')
      GROUP BY time_bucket, provider
      ORDER BY time_bucket ASC
    `).bind(intervalMinutes, hours).all();

    return Response.json({
      time_window_hours: hours,
      interval,
      data: timeSeries.results,
    });
  }

  return Response.json({ error: 'Unknown gateway action or method not allowed' }, { status: 404 });
}

// ===========================================
// LLM Proxy API
// ===========================================

async function handleLLMAPI(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  const body = await request.json<any>();
  const result = await env.LLM_SERVICE.complete(body);

  return Response.json(result);
}

// ===========================================
// Web Proxy API
// ===========================================

async function handleWebAPI(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  const { action, ...params } = await request.json<any>();

  let result;
  switch (action) {
    case 'scrape':
      result = await env.WEB_SERVICE.scrape(params.url, params.options || {});
      break;
    case 'screenshot':
      result = await env.WEB_SERVICE.screenshot(params.url, params.options || {});
      break;
    case 'search':
      result = await env.WEB_SERVICE.search(params.query, params.options || {});
      break;
    default:
      return Response.json({ error: 'Unknown action' }, { status: 400 });
  }

  return Response.json(result);
}

// ===========================================
// Memory Proxy API
// ===========================================

async function handleMemoryAPI(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  const { action, ...params } = await request.json<any>();

  let result;
  switch (action) {
    case 'query':
      result = await env.MEMORY_SERVICE.query(params.sql, params.params || [], params.options || {});
      break;
    case 'search':
      result = await env.MEMORY_SERVICE.semanticSearch(params.index, params.query, params.limit || 10);
      break;
    case 'embed':
      result = await env.MEMORY_SERVICE.embed(params.text);
      break;
    default:
      return Response.json({ error: 'Unknown action' }, { status: 400 });
  }

  return Response.json(result);
}

// ===========================================
// Jobs API
// ===========================================

async function handleJobsAPI(request: Request, env: Env): Promise<Response> {
  // Require authentication for all jobs endpoints
  const auth = checkAuth(request, env);
  if (!auth.authorized) {
    return Response.json({ error: auth.error || 'Unauthorized' }, { status: 401 });
  }

  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  const { action } = await request.json<any>();

  if (action === 'trigger-backup') {
    // Trigger manual backup
    await fetch('https://athena-jobs.YOUR_SUBDOMAIN.workers.dev/trigger-backup', {
      method: 'POST',
    });

    return Response.json({ success: true, message: 'Backup triggered' });
  }

  return Response.json({ error: 'Unknown action' }, { status: 400 });
}

// ===========================================
// Telegram Webhook Handler
// ===========================================

interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    from: {
      id: number;
      first_name: string;
      username?: string;
    };
    chat: {
      id: number;
      type: string;
    };
    date: number;
    text?: string;
  };
}

async function handleTelegramWebhook(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  try {
    const update: TelegramUpdate = await request.json();

    if (!update.message?.text) {
      return Response.json({ ok: true });
    }

    const chatId = update.message.chat.id.toString();
    const text = update.message.text.toLowerCase().trim();
    const username = update.message.from.username || update.message.from.first_name;

    console.log(`[Telegram] Received message from ${username}: ${text}`);

    // Process commands
    let response: string;

    if (text.includes('update') && (text.includes('yourself') || text.includes('version') || text.includes('latest'))) {
      response = await handleUpdateCommand(env);
    } else if (text === '/status' || text === 'status') {
      response = await handleStatusCommand(env);
    } else if (text === '/version' || text === 'version') {
      response = await handleVersionCommand(env);
    } else if (text === '/help' || text === 'help') {
      response = handleHelpCommand();
    } else if (text.startsWith('/')) {
      response = `Unknown command. Type /help for available commands.`;
    } else {
      // Forward to Athena Chief for processing
      try {
        const result = await env.AGENTS_SERVICE.sendMessage({
          agentId: 'athena-chief',
          message: update.message.text,
          chatId: chatId,  // Pass chatId for response routing
        });
        response = result.response || 'Task received and being processed.';
      } catch (e: any) {
        console.error('[Telegram] Failed to forward to Athena Chief:', e);
        response = `I received your message but encountered an error processing it: ${e.message}`;
      }
    }

    // Send response back to Telegram
    await sendTelegramMessage(chatId, response, env);

    return Response.json({ ok: true });
  } catch (error: any) {
    console.error('[Telegram] Webhook error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}

async function sendTelegramMessage(chatId: string, text: string, env: Env): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN) {
    console.error('[Telegram] Bot token not configured - TELEGRAM_BOT_TOKEN is missing');
    return;
  }

  console.log(`[Telegram] Sending message to ${chatId}, text length: ${text.length}`);

  const url = `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'Markdown',
      }),
    });

    const responseText = await response.text();

    if (!response.ok) {
      console.error(`[Telegram] Failed to send message: ${response.status} - ${responseText}`);
    } else {
      console.log(`[Telegram] Message sent successfully`);
    }
  } catch (error: any) {
    console.error(`[Telegram] Error sending message: ${error.message}`);
  }
}

async function handleUpdateCommand(env: Env): Promise<string> {
  try {
    // Check OpenClaw latest version from npm registry
    const npmResponse = await fetch('https://registry.npmjs.org/openclaw/latest');
    if (!npmResponse.ok) {
      return `⚠️ Could not check OpenClaw updates: npm registry unavailable`;
    }

    const npmData: any = await npmResponse.json();
    const latestVersion = npmData.version;

    // Log update check
    await env.DB.prepare(`
      INSERT INTO audit_log (action, details, timestamp)
      VALUES ('update_check', ?, datetime('now'))
    `).bind(JSON.stringify({
      current_athena_version: ATHENA_VERSION,
      latest_openclaw: latestVersion,
      min_required: OPENCLAW_MIN_VERSION,
    })).run();

    const isUpToDate = latestVersion === OPENCLAW_MIN_VERSION ||
                       compareVersions(latestVersion, OPENCLAW_MIN_VERSION) <= 0;

    if (isUpToDate) {
      return `✅ *Athena Update Status*

🤖 Athena Version: \`${ATHENA_VERSION}\`
📦 OpenClaw: \`${OPENCLAW_MIN_VERSION}\` (latest: \`${latestVersion}\`)
⏰ Last Check: ${new Date().toISOString()}

All systems are up to date!`;
    } else {
      // Queue notification about available update
      await env.NOTIFICATION_QUEUE.send({
        type: 'telegram',
        message: `🔄 *OpenClaw Update Available*\n\nCurrent: \`${OPENCLAW_MIN_VERSION}\`\nLatest: \`${latestVersion}\`\n\nRun \`npm update openclaw\` to update.`,
        priority: 'medium',
      });

      return `🔄 *Update Available*

🤖 Athena Version: \`${ATHENA_VERSION}\`
📦 OpenClaw Current: \`${OPENCLAW_MIN_VERSION}\`
📦 OpenClaw Latest: \`${latestVersion}\`

⚠️ An update is available! The auto-update cron job will apply it during the next scheduled run (daily at 2:00 AM UTC).

To update manually, deploy with the latest OpenClaw version.`;
    }
  } catch (error: any) {
    console.error('[Update] Error checking for updates:', error);
    return `❌ Error checking for updates: ${error.message}`;
  }
}

function compareVersions(v1: string, v2: string): number {
  const parts1 = v1.split('.').map(Number);
  const parts2 = v2.split('.').map(Number);

  for (let i = 0; i < Math.max(parts1.length, parts2.length); i++) {
    const p1 = parts1[i] || 0;
    const p2 = parts2[i] || 0;
    if (p1 > p2) return 1;
    if (p1 < p2) return -1;
  }
  return 0;
}

async function handleStatusCommand(env: Env): Promise<string> {
  try {
    // Get task statistics
    const stats = await env.DB.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed,
        SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending,
        SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) as in_progress
      FROM tasks
      WHERE created_at > datetime('now', '-24 hours')
    `).first<any>();

    return `📊 *Athena Status*

🤖 Version: \`${ATHENA_VERSION}\`
⏰ Time: ${new Date().toISOString()}

*Last 24 Hours:*
• Total Tasks: ${stats?.total || 0}
• ✅ Completed: ${stats?.completed || 0}
• 🔄 In Progress: ${stats?.in_progress || 0}
• ⏳ Pending: ${stats?.pending || 0}
• ❌ Failed: ${stats?.failed || 0}

All systems operational.`;
  } catch (error: any) {
    return `❌ Error getting status: ${error.message}`;
  }
}

async function handleVersionCommand(env: Env): Promise<string> {
  return `🤖 *Athena Version Info*

• Athena Core: \`${ATHENA_VERSION}\`
• OpenClaw Min: \`${OPENCLAW_MIN_VERSION}\`
• Platform: Cloudflare Workers
• Database: D1 (SQLite)

Type /status for system health or "update yourself" to check for updates.`;
}

function handleHelpCommand(): string {
  return `🤖 *Athena Commands*

*System Commands:*
• \`/status\` - View system status
• \`/version\` - View version info
• \`/help\` - Show this help

*Update Commands:*
• \`update yourself\` - Check for updates
• \`update to latest version\` - Same as above

*Task Commands:*
• Just send any message and I'll analyze it and delegate to the appropriate department.

*Auto-Updates:*
OpenClaw updates are checked daily at 2:00 AM UTC.`;
}
