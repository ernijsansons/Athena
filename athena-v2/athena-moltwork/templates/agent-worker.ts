/**
 * MoltWorker Template: Agent Worker
 *
 * A general-purpose agent worker that can execute tasks using LLM.
 *
 * Template Parameters:
 * - {{WORKER_ID}} - Unique worker identifier
 * - {{WORKER_NAME}} - Human-readable worker name
 * - {{DEPARTMENT}} - Department this worker belongs to
 * - {{CAPABILITIES}} - JSON array of capabilities
 * - {{SYSTEM_PROMPT}} - Custom system prompt for the agent
 */

export interface Env {
  MEMORY_SERVICE: any;
  LLM_SERVICE: any;
  WORKER_ID: string;
  WORKER_NAME: string;
}

interface TaskRequest {
  taskId: string;
  description: string;
  priority: number;
  context?: Record<string, any>;
  metadata?: Record<string, any>;
}

interface TaskResult {
  success: boolean;
  taskId: string;
  workerId: string;
  result?: any;
  error?: string;
  executionTimeMs: number;
}

const WORKER_CONFIG = {
  id: '{{WORKER_ID}}',
  name: '{{WORKER_NAME}}',
  department: '{{DEPARTMENT}}',
  capabilities: {{CAPABILITIES}},
  systemPrompt: `{{SYSTEM_PROMPT}}`,
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Health check
    if (url.pathname === '/health') {
      return Response.json({
        status: 'healthy',
        workerId: WORKER_CONFIG.id,
        workerName: WORKER_CONFIG.name,
        department: WORKER_CONFIG.department,
        capabilities: WORKER_CONFIG.capabilities,
        timestamp: new Date().toISOString(),
      });
    }

    // Execute task
    if (url.pathname === '/execute' && request.method === 'POST') {
      const task = await request.json() as TaskRequest;
      const result = await executeTask(task, env);
      return Response.json(result, {
        status: result.success ? 200 : 500,
      });
    }

    // Get worker info
    if (url.pathname === '/info') {
      return Response.json({
        ...WORKER_CONFIG,
        timestamp: new Date().toISOString(),
      });
    }

    return Response.json({ error: 'Not Found' }, { status: 404 });
  },
};

async function executeTask(task: TaskRequest, env: Env): Promise<TaskResult> {
  const startTime = Date.now();

  console.log(`[${WORKER_CONFIG.name}] Executing task: ${task.taskId}`);

  try {
    // Build prompt with context
    const contextStr = task.context
      ? `\n\nContext:\n${JSON.stringify(task.context, null, 2)}`
      : '';

    const prompt = `${WORKER_CONFIG.systemPrompt}

Task: ${task.description}${contextStr}

Provide a clear, actionable response.`;

    // Call LLM service
    const llmResponse = await env.LLM_SERVICE.complete({
      prompt,
      metadata: {
        agentId: WORKER_CONFIG.id,
        taskId: task.taskId,
        taskType: 'execution',
        department: WORKER_CONFIG.department,
      },
    });

    // Optionally store result in memory
    if (env.MEMORY_SERVICE) {
      try {
        await env.MEMORY_SERVICE.store({
          type: 'task_result',
          workerId: WORKER_CONFIG.id,
          taskId: task.taskId,
          content: llmResponse.content,
          timestamp: new Date().toISOString(),
        });
      } catch (memError) {
        console.warn(`[${WORKER_CONFIG.name}] Failed to store in memory:`, memError);
      }
    }

    return {
      success: true,
      taskId: task.taskId,
      workerId: WORKER_CONFIG.id,
      result: {
        content: llmResponse.content,
        usage: llmResponse.usage,
        provider: llmResponse.provider,
      },
      executionTimeMs: Date.now() - startTime,
    };

  } catch (error: any) {
    console.error(`[${WORKER_CONFIG.name}] Task execution failed:`, error);

    return {
      success: false,
      taskId: task.taskId,
      workerId: WORKER_CONFIG.id,
      error: error.message,
      executionTimeMs: Date.now() - startTime,
    };
  }
}
