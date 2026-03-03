/**
 * Athena Jobs Service
 * Handles queue consumers, workflows, and scheduled tasks
 */

import { processResearchTask, processEngineeringTask } from './processors';

// Allowed table names for security (prevent SQL injection)
const ALLOWED_TABLES = [
  'tasks', 'agents', 'skills', 'lessons', 'audit_log',
  'research_results', 'analysis_results', 'scrape_results',
  'llm_usage', 'llm_responses', 'web_responses', 'backup_log', 'dlq_log'
] as const;

type AllowedTable = typeof ALLOWED_TABLES[number];

function isAllowedTable(name: string): name is AllowedTable {
  return ALLOWED_TABLES.includes(name as AllowedTable);
}

export interface Env {
  DB: D1Database;
  LLM_SERVICE: any;
  MEMORY_SERVICE: any;
  WEB_SERVICE: any;
  TASK_QUEUE: Queue;
  NOTIFICATION_QUEUE: Queue;
  LLM_QUEUE: Queue;
  WEB_QUEUE: Queue;
  RESULTS: R2Bucket;
  ARCHIVE: R2Bucket;
  BACKUPS: R2Bucket;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

export interface TaskMessage {
  type: 'task';
  task_id: string;
  action: 'process' | 'retry' | 'cancel';
  priority: number;
  department: string;
  payload: Record<string, any>;
  retryCount?: number; // Track retry attempts
}

export interface NotificationMessage {
  type: 'telegram' | 'email' | 'webhook';
  message: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  chatId?: string;  // For routing responses back to specific chat
  metadata?: Record<string, any>;
}

export interface LLMRequestMessage {
  request_id: string;
  prompt: string;
  model?: string;
  max_tokens?: number;
  metadata?: Record<string, any>;
}

export interface WebRequestMessage {
  request_id: string;
  action: 'scrape' | 'screenshot' | 'search';
  url?: string;
  query?: string;
  options?: Record<string, any>;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    try {
      switch (url.pathname) {
        case '/health':
          return Response.json({ status: 'healthy', service: 'athena-jobs' });
        case '/trigger-backup':
          return await handleBackupTrigger(env);
        default:
          return new Response('Not Found', { status: 404 });
      }
    } catch (error: any) {
      console.error('[athena-jobs] Error:', error);
      return Response.json(
        { error: error.message || 'Internal server error' },
        { status: 500 }
      );
    }
  },

  // Queue consumers
  async queue(batch: MessageBatch<any>, env: Env): Promise<void> {
    const MAX_RETRIES = 3;

    for (const message of batch.messages) {
      const retryCount = (message.body as any).retryCount || 0;

      // Check if max retries exceeded
      if (retryCount >= MAX_RETRIES) {
        console.error(`[athena-jobs] Max retries (${MAX_RETRIES}) exceeded for message`);

        // Send to DLQ for manual triage
        try {
          await processDLQMessage(message, env);
        } catch (dlqError) {
          console.error('[athena-jobs] Failed to process DLQ message:', dlqError);
        }

        message.ack(); // Remove from queue
        continue;
      }

      try {
        await processMessage(message, env);
        message.ack();
      } catch (error: any) {
        console.error(`[athena-jobs] Message processing failed (attempt ${retryCount + 1}/${MAX_RETRIES}):`, error);

        // Increment retry count and retry
        message.body.retryCount = retryCount + 1;
        message.retry();
      }
    }
  },

  // Scheduled tasks
  async scheduled(event: ScheduledEvent, env: Env): Promise<void> {
    switch (event.cron) {
      case '0 0 * * *': // Daily at midnight
        await performDailyBackup(env);
        break;
      case '0 2 * * *': // Daily at 2am - OpenClaw update check
        await checkOpenClawUpdates(env);
        break;
      case '0 8 * * *': // Daily at 8am
        await sendDailyBriefing(env);
        break;
      case '*/5 * * * *': // Every 5 minutes
        await performHealthCheck(env);
        break;
    }
  },
};

// Message Processing

async function processMessage(message: Message<any>, env: Env): Promise<void> {
  const body = message.body;

  // Route based on queue or message type
  if (body.type === 'task' || message.queue === 'athena-tasks') {
    await processTaskMessage(body as TaskMessage, env);
  } else if (body.type === 'telegram' || body.type === 'email' || message.queue === 'athena-notifications') {
    await processNotificationMessage(body as NotificationMessage, env);
  } else if (body.request_id && body.prompt) {
    await processLLMRequest(body as LLMRequestMessage, env);
  } else if (body.request_id && body.action) {
    await processWebRequest(body as WebRequestMessage, env);
  } else if (message.queue === 'athena-dlq') {
    await processDLQMessage(message, env);
  }
}

async function processTaskMessage(msg: TaskMessage, env: Env): Promise<void> {
  console.log(`[athena-jobs] Processing task: ${msg.task_id}`);

  // Update task status to in_progress
  await env.DB.prepare(`
    UPDATE tasks
    SET status = 'in_progress', updated_at = datetime('now')
    WHERE id = ?
  `).bind(msg.task_id).run();

  try {
    // Process based on action
    switch (msg.action) {
      case 'process':
        await executeTask(msg, env);
        break;
      case 'retry':
        await retryTask(msg, env);
        break;
      case 'cancel':
        await cancelTask(msg, env);
        break;
    }

    // Mark task as completed
    await env.DB.prepare(`
      UPDATE tasks
      SET status = 'completed', completed_at = datetime('now'), updated_at = datetime('now')
      WHERE id = ?
    `).bind(msg.task_id).run();

  } catch (error: any) {
    console.error(`[athena-jobs] Task ${msg.task_id} failed:`, error);

    // Mark task as failed
    await env.DB.prepare(`
      UPDATE tasks
      SET status = 'failed', error_message = ?, updated_at = datetime('now')
      WHERE id = ?
    `).bind(error.message, msg.task_id).run();

    throw error;
  }
}

async function executeTask(msg: TaskMessage, env: Env): Promise<void> {
  // Route based on department for comprehensive processing
  console.log(`[athena-jobs] Executing task ${msg.task_id} for department: ${msg.department}`);

  switch (msg.department) {
    case 'research':
      await processResearchTask(msg as any, env as any);
      break;
    case 'engineering':
      await processEngineeringTask(msg as any, env as any);
      break;
    default:
      // Fallback to old taskType-based routing
      const taskType = msg.payload?.taskType || 'generic';
      switch (taskType) {
        case 'research':
          await processResearchTask(msg as any, env as any);
          break;
        case 'analysis':
          await executeAnalysisTask(msg, env);
          break;
        case 'scrape':
          await executeScrapeTask(msg, env);
          break;
        default:
          console.log(`[athena-jobs] Generic task processing for ${msg.department}`);
      }
  }
}

async function executeResearchTask(msg: TaskMessage, env: Env): Promise<void> {
  const { query, sources } = msg.payload;

  // Use web service to search
  const searchResult = await env.WEB_SERVICE.search(query, { limit: 5 });

  // Use LLM to synthesize findings
  const synthesisPrompt = `Synthesize research findings for query: "${query}"

Results:
${searchResult.results.map((r: any, i: number) => `${i + 1}. ${r.title}\n${r.snippet}`).join('\n\n')}

Provide a concise synthesis with key findings.`;

  const llmResult = await env.LLM_SERVICE.complete({
    prompt: synthesisPrompt,
    metadata: { taskId: msg.task_id, taskType: 'research' },
  });

  // Store result in D1
  await env.DB.prepare(`
    UPDATE tasks
    SET result = ?, updated_at = datetime('now')
    WHERE id = ?
  `).bind(JSON.stringify({
    query,
    searchResults: searchResult.results,
    synthesis: llmResult.content,
    cost: llmResult.cost,
  }), msg.task_id).run();
}

async function executeAnalysisTask(msg: TaskMessage, env: Env): Promise<void> {
  const { text, analysisType } = msg.payload;

  const analysisPrompt = `Perform ${analysisType} analysis on the following text:

${text}

Provide structured analysis.`;

  const llmResult = await env.LLM_SERVICE.complete({
    prompt: analysisPrompt,
    metadata: { taskId: msg.task_id, taskType: 'analysis' },
  });

  await env.DB.prepare(`
    UPDATE tasks
    SET result = ?, updated_at = datetime('now')
    WHERE id = ?
  `).bind(JSON.stringify({
    analysisType,
    analysis: llmResult.content,
    cost: llmResult.cost,
  }), msg.task_id).run();
}

async function executeScrapeTask(msg: TaskMessage, env: Env): Promise<void> {
  const { url, options } = msg.payload;

  const scrapeResult = await env.WEB_SERVICE.scrape(url, options || {});

  await env.DB.prepare(`
    UPDATE tasks
    SET result = ?, updated_at = datetime('now')
    WHERE id = ?
  `).bind(JSON.stringify(scrapeResult), msg.task_id).run();
}

async function retryTask(msg: TaskMessage, env: Env): Promise<void> {
  console.log(`[athena-jobs] Retrying task: ${msg.task_id}`);
  await executeTask(msg, env);
}

async function cancelTask(msg: TaskMessage, env: Env): Promise<void> {
  await env.DB.prepare(`
    UPDATE tasks
    SET status = 'cancelled', updated_at = datetime('now')
    WHERE id = ?
  `).bind(msg.task_id).run();
}

async function processNotificationMessage(msg: NotificationMessage, env: Env): Promise<void> {
  console.log(`[athena-jobs] Sending ${msg.type} notification (chatId: ${msg.chatId || 'default'})`);

  switch (msg.type) {
    case 'telegram':
      // Use specified chatId or fall back to default
      await sendTelegramNotification(msg.message, env, msg.chatId);
      break;
    case 'email':
      console.log('[athena-jobs] Email notifications not yet implemented');
      break;
    case 'webhook':
      console.log('[athena-jobs] Webhook notifications not yet implemented');
      break;
  }
}

async function sendTelegramNotification(message: string, env: Env, chatId?: string): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN) {
    console.warn('[athena-jobs] TELEGRAM_BOT_TOKEN not configured');
    return;
  }

  // Use provided chatId or fall back to default
  const targetChatId = chatId || env.TELEGRAM_CHAT_ID;

  if (!targetChatId) {
    console.warn('[athena-jobs] No chat ID provided and TELEGRAM_CHAT_ID not configured');
    return;
  }

  console.log(`[athena-jobs] Sending Telegram message to chat ${targetChatId}`);

  const url = `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: targetChatId,
      text: message,
      parse_mode: 'Markdown',
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error(`[athena-jobs] Telegram API error: ${response.status} - ${errorText}`);
    throw new Error(`Telegram API error: ${response.status}`);
  }
}

async function processLLMRequest(msg: LLMRequestMessage, env: Env): Promise<void> {
  console.log(`[athena-jobs] Processing LLM request: ${msg.request_id}`);

  const result = await env.LLM_SERVICE.complete({
    prompt: msg.prompt,
    model: msg.model,
    maxTokens: msg.max_tokens,
    metadata: msg.metadata,
  });

  // Store response in D1
  await env.DB.prepare(`
    INSERT INTO llm_responses (request_id, response, created_at)
    VALUES (?, ?, datetime('now'))
  `).bind(msg.request_id, JSON.stringify(result)).run();
}

async function processWebRequest(msg: WebRequestMessage, env: Env): Promise<void> {
  console.log(`[athena-jobs] Processing web request: ${msg.request_id}`);

  let result;
  switch (msg.action) {
    case 'scrape':
      result = await env.WEB_SERVICE.scrape(msg.url!, msg.options || {});
      break;
    case 'screenshot':
      result = await env.WEB_SERVICE.screenshot(msg.url!, msg.options || {});
      break;
    case 'search':
      result = await env.WEB_SERVICE.search(msg.query!, msg.options || {});
      break;
  }

  // Store response in D1
  await env.DB.prepare(`
    INSERT INTO web_responses (request_id, response, created_at)
    VALUES (?, ?, datetime('now'))
  `).bind(msg.request_id, JSON.stringify(result)).run();
}

async function processDLQMessage(message: Message<any>, env: Env): Promise<void> {
  console.log(`[athena-jobs] Processing DLQ message from queue: ${message.queue}`);

  // Log to dlq_log table
  await env.DB.prepare(`
    INSERT INTO dlq_log (
      message_id, original_queue, error_message, attempts,
      first_attempt_at, last_attempt_at, triage_status, created_at
    ) VALUES (?, ?, ?, ?, ?, datetime('now'), 'pending', datetime('now'))
  `).bind(
    message.id,
    message.queue || 'unknown',
    'Max retries exceeded',
    message.attempts || 0,
    new Date(message.timestamp).toISOString()
  ).run();

  // Archive the failed message
  const archiveKey = `dlq/${message.queue}/${message.id}.json`;
  await env.ARCHIVE.put(archiveKey, JSON.stringify(message.body, null, 2), {
    customMetadata: {
      queue: message.queue || 'unknown',
      attempts: (message.attempts || 0).toString(),
      timestamp: new Date().toISOString(),
    },
  });
}

// Scheduled Tasks

async function performDailyBackup(env: Env): Promise<void> {
  console.log('[athena-jobs] Performing daily backup');

  const backupId = crypto.randomUUID();
  const timestamp = new Date().toISOString();

  try {
    // Export all critical tables
    const tables: AllowedTable[] = ['tasks', 'agents', 'skills', 'lessons', 'audit_log'];
    const backupData: Record<string, any> = {};

    for (const table of tables) {
      if (!isAllowedTable(table)) {
        console.error(`[athena-jobs] Invalid table name: ${table}`);
        continue;
      }
      const result = await env.DB.prepare(`SELECT * FROM ${table}`).all();
      backupData[table] = result.results;
    }

    // Store in R2
    const backupKey = `backups/daily/${timestamp}/${backupId}.json`;
    await env.BACKUPS.put(backupKey, JSON.stringify(backupData, null, 2), {
      customMetadata: {
        backupType: 'daily',
        timestamp,
        tables: tables.join(','),
      },
    });

    // Log to database
    await env.DB.prepare(`
      INSERT INTO backup_log (backup_type, backup_key, status, rows_affected, created_at)
      VALUES ('daily', ?, 'completed', ?, datetime('now'))
    `).bind(backupKey, Object.values(backupData).reduce((sum, arr) => sum + arr.length, 0)).run();

    console.log(`[athena-jobs] Daily backup completed: ${backupKey}`);
  } catch (error: any) {
    console.error('[athena-jobs] Daily backup failed:', error);

    await env.DB.prepare(`
      INSERT INTO backup_log (backup_type, backup_key, status, error_message, created_at)
      VALUES ('daily', ?, 'failed', ?, datetime('now'))
    `).bind(`failed-${backupId}`, error.message).run();
  }
}

async function sendDailyBriefing(env: Env): Promise<void> {
  console.log('[athena-jobs] Sending daily briefing');

  // Get task statistics for yesterday - use COALESCE to handle null values
  const stats = await env.DB.prepare(`
    SELECT
      COALESCE(COUNT(*), 0) as total,
      COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0) as completed,
      COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) as failed,
      COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) as pending
    FROM tasks
    WHERE DATE(created_at) = DATE('now', '-1 day')
  `).first<any>();

  // Ensure stats values are numbers (fallback for extra safety)
  const total = stats?.total ?? 0;
  const completed = stats?.completed ?? 0;
  const failed = stats?.failed ?? 0;
  const pending = stats?.pending ?? 0;

  const message = `🤖 *Athena Daily Briefing* 🤖

📊 Yesterday's Statistics:
• Total Tasks: ${total}
• ✅ Completed: ${completed}
• ❌ Failed: ${failed}
• ⏳ Pending: ${pending}

Have a great day! 🚀`;

  await env.NOTIFICATION_QUEUE.send({
    type: 'telegram',
    message,
    priority: 'low',
  });
}

async function performHealthCheck(env: Env): Promise<void> {
  // Check for stuck tasks (in_progress for > 1 hour, created > 10 min ago to avoid false positives)
  const stuckTasks = await env.DB.prepare(`
    SELECT id, description, department, created_at, updated_at
    FROM tasks
    WHERE status = 'in_progress'
    AND updated_at < datetime('now', '-1 hour')
    AND created_at < datetime('now', '-10 minutes')
    LIMIT 5
  `).all<any>();

  if (stuckTasks && stuckTasks.results.length > 0) {
    console.warn(`[athena-jobs] Found ${stuckTasks.results.length} stuck tasks - marking as failed`);

    // Mark stuck tasks as failed (prevents repeat alerts)
    for (const task of stuckTasks.results) {
      await env.DB.prepare(`
        UPDATE tasks
        SET status = 'failed',
            error_message = 'Task stuck in progress for over 1 hour - auto-failed by health check',
            updated_at = datetime('now')
        WHERE id = ?
      `).bind(task.id).run();
    }

    // Format task list
    const taskList = stuckTasks.results.map((t: any) =>
      `• ${t.department || 'unknown'}: ${t.description.substring(0, 60)}... (\`${t.id.substring(0, 8)}\`)`
    ).join('\n');

    // Send single notification (won't repeat since tasks now marked failed)
    await env.NOTIFICATION_QUEUE.send({
      type: 'telegram',
      message: `⚠️ **Health Check: Auto-Failed Stuck Tasks**\n\n${stuckTasks.results.length} task${stuckTasks.results.length > 1 ? 's' : ''} stuck for > 1 hour (marked as failed):\n\n${taskList}\n\n💡 These were likely from the old architecture before queue-based processing. New tasks won't have this issue.`,
      priority: 'low', // Low since auto-resolved
    });
  }
}

async function handleBackupTrigger(env: Env): Promise<Response> {
  await performDailyBackup(env);
  return Response.json({ status: 'Backup triggered' });
}

// ===========================================
// OpenClaw Update Check
// ===========================================

const CURRENT_OPENCLAW_VERSION = '2026.3.2';

async function checkOpenClawUpdates(env: Env): Promise<void> {
  console.log('[athena-jobs] Checking for OpenClaw updates');

  try {
    // Check npm registry for latest version
    const npmResponse = await fetch('https://registry.npmjs.org/openclaw/latest', {
      headers: {
        'Accept': 'application/json',
      },
    });

    if (!npmResponse.ok) {
      console.error('[athena-jobs] Failed to fetch OpenClaw version from npm');
      return;
    }

    const npmData: any = await npmResponse.json();
    const latestVersion = npmData.version;
    const changelog = npmData.changelog || npmData.description || 'No changelog available';

    console.log(`[athena-jobs] OpenClaw version check: current=${CURRENT_OPENCLAW_VERSION}, latest=${latestVersion}`);

    // Compare versions
    const needsUpdate = compareVersions(latestVersion, CURRENT_OPENCLAW_VERSION) > 0;

    // Log the update check
    await env.DB.prepare(`
      INSERT INTO audit_log (action, details, timestamp)
      VALUES ('openclaw_update_check', ?, datetime('now'))
    `).bind(JSON.stringify({
      current_version: CURRENT_OPENCLAW_VERSION,
      latest_version: latestVersion,
      needs_update: needsUpdate,
      checked_at: new Date().toISOString(),
    })).run();

    if (needsUpdate) {
      // Send notification about available update
      const message = `🔄 *OpenClaw Update Available*

📦 Current Version: \`${CURRENT_OPENCLAW_VERSION}\`
📦 Latest Version: \`${latestVersion}\`
⏰ Checked: ${new Date().toISOString()}

*What's New:*
${changelog.substring(0, 500)}${changelog.length > 500 ? '...' : ''}

*To Update:*
1. Update package.json with new version
2. Run \`npm install openclaw@${latestVersion}\`
3. Redeploy Athena services

💡 Auto-update is available via OpenClaw's built-in updater (v2026.2.22+).`;

      await env.NOTIFICATION_QUEUE.send({
        type: 'telegram',
        message,
        priority: 'medium',
      });

      console.log(`[athena-jobs] OpenClaw update available: ${CURRENT_OPENCLAW_VERSION} -> ${latestVersion}`);
    } else {
      console.log('[athena-jobs] OpenClaw is up to date');
    }
  } catch (error: any) {
    console.error('[athena-jobs] Error checking OpenClaw updates:', error);

    // Log error but don't notify (to avoid spam)
    await env.DB.prepare(`
      INSERT INTO audit_log (action, details, timestamp)
      VALUES ('openclaw_update_check_failed', ?, datetime('now'))
    `).bind(JSON.stringify({
      error: error.message,
      checked_at: new Date().toISOString(),
    })).run();
  }
}

function compareVersions(v1: string, v2: string): number {
  // Handle versions like "2026.2.25"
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
