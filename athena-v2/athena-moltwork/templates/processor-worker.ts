/**
 * MoltWorker Template: Processor Worker
 *
 * A specialized worker for processing data/tasks from queues.
 *
 * Template Parameters:
 * - {{WORKER_ID}} - Unique worker identifier
 * - {{WORKER_NAME}} - Human-readable worker name
 * - {{DEPARTMENT}} - Department this worker belongs to
 * - {{PROCESSOR_TYPE}} - Type of processing (research, analysis, transform)
 */

export interface Env {
  MEMORY_SERVICE: any;
  LLM_SERVICE: any;
  WORKER_ID: string;
  WORKER_NAME: string;
}

interface ProcessRequest {
  requestId: string;
  data: any;
  processorType: string;
  options?: Record<string, any>;
}

interface ProcessResult {
  success: boolean;
  requestId: string;
  workerId: string;
  output?: any;
  error?: string;
  processingTimeMs: number;
}

const WORKER_CONFIG = {
  id: '{{WORKER_ID}}',
  name: '{{WORKER_NAME}}',
  department: '{{DEPARTMENT}}',
  processorType: '{{PROCESSOR_TYPE}}',
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/health') {
      return Response.json({
        status: 'healthy',
        workerId: WORKER_CONFIG.id,
        processorType: WORKER_CONFIG.processorType,
        timestamp: new Date().toISOString(),
      });
    }

    if (url.pathname === '/process' && request.method === 'POST') {
      const req = await request.json() as ProcessRequest;
      const result = await processData(req, env);
      return Response.json(result, {
        status: result.success ? 200 : 500,
      });
    }

    return Response.json({ error: 'Not Found' }, { status: 404 });
  },
};

async function processData(req: ProcessRequest, env: Env): Promise<ProcessResult> {
  const startTime = Date.now();

  console.log(`[${WORKER_CONFIG.name}] Processing request: ${req.requestId}`);

  try {
    let output: any;

    switch (WORKER_CONFIG.processorType) {
      case 'research':
        output = await processResearch(req.data, env);
        break;
      case 'analysis':
        output = await processAnalysis(req.data, env);
        break;
      case 'transform':
        output = await processTransform(req.data, req.options);
        break;
      default:
        output = await processGeneric(req.data, env);
    }

    return {
      success: true,
      requestId: req.requestId,
      workerId: WORKER_CONFIG.id,
      output,
      processingTimeMs: Date.now() - startTime,
    };

  } catch (error: any) {
    return {
      success: false,
      requestId: req.requestId,
      workerId: WORKER_CONFIG.id,
      error: error.message,
      processingTimeMs: Date.now() - startTime,
    };
  }
}

async function processResearch(data: any, env: Env): Promise<any> {
  const prompt = `Research and summarize the following topic:

${JSON.stringify(data)}

Provide key findings, sources of information, and actionable insights.`;

  const response = await env.LLM_SERVICE.complete({
    prompt,
    metadata: { workerId: WORKER_CONFIG.id, taskType: 'research' },
  });

  return {
    summary: response.content,
    usage: response.usage,
  };
}

async function processAnalysis(data: any, env: Env): Promise<any> {
  const prompt = `Analyze the following data and provide insights:

${JSON.stringify(data)}

Include patterns, anomalies, and recommendations.`;

  const response = await env.LLM_SERVICE.complete({
    prompt,
    metadata: { workerId: WORKER_CONFIG.id, taskType: 'analysis' },
  });

  return {
    analysis: response.content,
    usage: response.usage,
  };
}

async function processTransform(data: any, options?: Record<string, any>): Promise<any> {
  // Simple data transformation without LLM
  const format = options?.format || 'json';

  if (format === 'csv') {
    // Convert to CSV-like format
    if (Array.isArray(data)) {
      const headers = Object.keys(data[0] || {});
      const rows = data.map(item => headers.map(h => item[h]).join(','));
      return { output: [headers.join(','), ...rows].join('\n') };
    }
  }

  return { output: data };
}

async function processGeneric(data: any, env: Env): Promise<any> {
  const prompt = `Process and respond to the following:

${JSON.stringify(data)}`;

  const response = await env.LLM_SERVICE.complete({
    prompt,
    metadata: { workerId: WORKER_CONFIG.id, taskType: 'generic' },
  });

  return {
    result: response.content,
    usage: response.usage,
  };
}
