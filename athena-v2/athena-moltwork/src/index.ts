/**
 * Athena MoltWork - Dynamic Worker Deployer
 * Main entry point with API routes and queue consumer
 */

import { Env, DeployRequest, MoltTemplate } from './types';
import { WorkerDeployer } from './deployer';
import { TemplateEngine } from './template-engine';
import { CloudflareWorkersAPI } from './cloudflare-api';

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // CORS handling
    if (request.method === 'OPTIONS') {
      return handleCORS();
    }

    // Add CORS headers to all responses
    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    };

    try {
      let response: Response;

      // Health check
      if (url.pathname === '/health') {
        response = Response.json({
          status: 'healthy',
          service: 'athena-moltwork',
          timestamp: new Date().toISOString(),
        });
      }
      // Worker API Routes
      else if (url.pathname === '/api/workers' && request.method === 'POST') {
        response = await handleDeploy(request, env);
      }
      else if (url.pathname === '/api/workers' && request.method === 'GET') {
        response = await handleListWorkers(url, env);
      }
      else if (url.pathname.match(/^\/api\/workers\/[\w-]+$/) && request.method === 'GET') {
        const workerId = url.pathname.split('/').pop()!;
        response = await handleGetWorker(workerId, env);
      }
      else if (url.pathname.match(/^\/api\/workers\/[\w-]+$/) && request.method === 'PUT') {
        const workerId = url.pathname.split('/').pop()!;
        response = await handleUpdateWorker(workerId, request, env);
      }
      else if (url.pathname.match(/^\/api\/workers\/[\w-]+$/) && request.method === 'DELETE') {
        const workerId = url.pathname.split('/').pop()!;
        response = await handleDeleteWorker(workerId, request, env);
      }
      else if (url.pathname.match(/^\/api\/workers\/[\w-]+\/health$/) && request.method === 'GET') {
        const workerId = url.pathname.split('/')[3];
        response = await handleHealthCheck(workerId, env);
      }
      // Template API Routes
      else if (url.pathname === '/api/templates' && request.method === 'GET') {
        response = await handleListTemplates(url, env);
      }
      else if (url.pathname === '/api/templates' && request.method === 'POST') {
        response = await handleCreateTemplate(request, env);
      }
      else if (url.pathname.match(/^\/api\/templates\/[\w-]+$/) && request.method === 'GET') {
        const templateId = url.pathname.split('/').pop()!;
        response = await handleGetTemplate(templateId, env);
      }
      // Setup API Routes
      else if (url.pathname === '/api/setup/namespace' && request.method === 'POST') {
        response = await handleCreateNamespace(request, env);
      }
      else if (url.pathname === '/api/setup/resources' && request.method === 'POST') {
        response = await handleCreateResources(env);
      }
      else {
        response = Response.json({ error: 'Not Found' }, { status: 404 });
      }

      // Add CORS headers
      const newHeaders = new Headers(response.headers);
      for (const [key, value] of Object.entries(corsHeaders)) {
        newHeaders.set(key, value);
      }

      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: newHeaders,
      });

    } catch (error: any) {
      console.error('[athena-moltwork] Error:', error);
      return Response.json(
        { error: error.message || 'Internal server error' },
        { status: 500, headers: corsHeaders }
      );
    }
  },

  // Queue consumer for async deployments
  async queue(batch: MessageBatch<any>, env: Env): Promise<void> {
    const deployer = new WorkerDeployer(env);

    for (const message of batch.messages) {
      const { action, ...params } = message.body;

      try {
        console.log(`[athena-moltwork] Processing queue message: ${action}`);

        switch (action) {
          case 'deploy':
            await deployer.deploy(params as DeployRequest);
            break;
          case 'update':
            await deployer.update(params.workerId, params.parameters, params.updatedBy);
            break;
          case 'delete':
            await deployer.delete(params.workerId, params.deletedBy);
            break;
          case 'health_check':
            await deployer.healthCheck(params.workerId);
            break;
          default:
            console.warn(`[athena-moltwork] Unknown action: ${action}`);
        }

        message.ack();
      } catch (error: any) {
        console.error('[athena-moltwork] Queue error:', error);
        message.retry();
      }
    }
  },

  // RPC methods for service bindings
  async deployWorker(params: DeployRequest, env: Env): Promise<any> {
    const deployer = new WorkerDeployer(env);
    return deployer.deploy(params);
  },

  async updateWorker(workerId: string, parameters: Record<string, any>, updatedBy: string, env: Env): Promise<any> {
    const deployer = new WorkerDeployer(env);
    return deployer.update(workerId, parameters, updatedBy);
  },

  async deleteWorker(workerId: string, deletedBy: string, env: Env): Promise<any> {
    const deployer = new WorkerDeployer(env);
    return deployer.delete(workerId, deletedBy);
  },

  async getWorker(workerId: string, env: Env): Promise<any> {
    const deployer = new WorkerDeployer(env);
    return deployer.getWorker(workerId);
  },

  async listWorkers(filters: { status?: string; department?: string }, env: Env): Promise<any> {
    const deployer = new WorkerDeployer(env);
    return deployer.listWorkers(filters);
  },

  async healthCheck(workerId: string, env: Env): Promise<any> {
    const deployer = new WorkerDeployer(env);
    return deployer.healthCheck(workerId);
  },
};

// Handler functions

async function handleDeploy(request: Request, env: Env): Promise<Response> {
  const body = await request.json() as DeployRequest;

  // Validate required fields
  if (!body.name || !body.templateId || !body.createdBy) {
    return Response.json(
      { error: 'Missing required fields: name, templateId, createdBy' },
      { status: 400 }
    );
  }

  const deployer = new WorkerDeployer(env);
  const result = await deployer.deploy(body);

  return Response.json(result, { status: result.success ? 201 : 400 });
}

async function handleListWorkers(url: URL, env: Env): Promise<Response> {
  const status = url.searchParams.get('status') || undefined;
  const department = url.searchParams.get('department') || undefined;
  const templateId = url.searchParams.get('template_id') || undefined;

  const deployer = new WorkerDeployer(env);
  const workers = await deployer.listWorkers({ status, department, templateId });

  return Response.json({ workers, count: workers.length });
}

async function handleGetWorker(workerId: string, env: Env): Promise<Response> {
  const deployer = new WorkerDeployer(env);
  const worker = await deployer.getWorker(workerId);

  if (!worker) {
    return Response.json({ error: 'Worker not found' }, { status: 404 });
  }

  // Get recent deployments
  const deployments = await env.DB.prepare(
    'SELECT * FROM molt_deployments WHERE worker_id = ? ORDER BY started_at DESC LIMIT 10'
  ).bind(workerId).all();

  return Response.json({ worker, deployments: deployments.results });
}

async function handleUpdateWorker(workerId: string, request: Request, env: Env): Promise<Response> {
  const body = await request.json() as { parameters: Record<string, any>; updatedBy: string };

  if (!body.parameters || !body.updatedBy) {
    return Response.json(
      { error: 'Missing required fields: parameters, updatedBy' },
      { status: 400 }
    );
  }

  const deployer = new WorkerDeployer(env);
  const result = await deployer.update(workerId, body.parameters, body.updatedBy);

  return Response.json(result, { status: result.success ? 200 : 400 });
}

async function handleDeleteWorker(workerId: string, request: Request, env: Env): Promise<Response> {
  const body = await request.json() as { deletedBy: string };

  if (!body.deletedBy) {
    return Response.json(
      { error: 'Missing required field: deletedBy' },
      { status: 400 }
    );
  }

  const deployer = new WorkerDeployer(env);
  const result = await deployer.delete(workerId, body.deletedBy);

  return Response.json(result, { status: result.success ? 200 : 400 });
}

async function handleHealthCheck(workerId: string, env: Env): Promise<Response> {
  const deployer = new WorkerDeployer(env);
  const result = await deployer.healthCheck(workerId);

  return Response.json(result);
}

async function handleListTemplates(url: URL, env: Env): Promise<Response> {
  const category = url.searchParams.get('category') || undefined;

  const templateEngine = new TemplateEngine(env);
  const templates = await templateEngine.listTemplates(category);

  return Response.json({ templates, count: templates.length });
}

async function handleCreateTemplate(request: Request, env: Env): Promise<Response> {
  const body = await request.json() as Partial<MoltTemplate> & { code?: string };

  if (!body.id || !body.name || !body.category) {
    return Response.json(
      { error: 'Missing required fields: id, name, category' },
      { status: 400 }
    );
  }

  const templateEngine = new TemplateEngine(env);

  // If code is provided, upload to R2
  if (body.code) {
    const uploadResult = await templateEngine.uploadTemplateCode(body.id, body.code);
    if (!uploadResult.success) {
      return Response.json({ error: uploadResult.error }, { status: 500 });
    }
    body.source_type = 'r2';
    body.source_path = uploadResult.path!;
  }

  const result = await templateEngine.createTemplate({
    id: body.id,
    name: body.name,
    description: body.description || '',
    category: body.category as any,
    source_type: body.source_type || 'r2',
    source_path: body.source_path || '',
    config_schema: body.config_schema || '{}',
    default_bindings: body.default_bindings || '[]',
    required_secrets: body.required_secrets || '[]',
    version: body.version || '1.0.0',
    status: body.status || 'active',
  });

  return Response.json(result, { status: result.success ? 201 : 400 });
}

async function handleGetTemplate(templateId: string, env: Env): Promise<Response> {
  const template = await env.DB.prepare(
    'SELECT * FROM molt_templates WHERE id = ?'
  ).bind(templateId).first<MoltTemplate>();

  if (!template) {
    return Response.json({ error: 'Template not found' }, { status: 404 });
  }

  return Response.json({ template });
}

async function handleCreateNamespace(request: Request, env: Env): Promise<Response> {
  const body = await request.json() as { name: string };

  if (!body.name) {
    return Response.json({ error: 'Missing required field: name' }, { status: 400 });
  }

  const cfApi = new CloudflareWorkersAPI(
    env.CLOUDFLARE_ACCOUNT_ID,
    env.CLOUDFLARE_API_KEY,
    env.CLOUDFLARE_EMAIL,
    body.name
  );

  const result = await cfApi.createDispatchNamespace(body.name);

  return Response.json(result, { status: result.success ? 201 : 400 });
}

async function handleCreateResources(env: Env): Promise<Response> {
  const cfApi = new CloudflareWorkersAPI(
    env.CLOUDFLARE_ACCOUNT_ID,
    env.CLOUDFLARE_API_KEY,
    env.CLOUDFLARE_EMAIL,
    env.DISPATCH_NAMESPACE
  );

  const results: Record<string, any> = {};

  // Create R2 bucket
  results.r2_bucket = await cfApi.createR2Bucket('athena-templates');

  // Create deployment queue
  results.deployment_queue = await cfApi.createQueue('athena-deployments');

  // Create dispatch namespace
  results.dispatch_namespace = await cfApi.createDispatchNamespace(env.DISPATCH_NAMESPACE);

  return Response.json({ results });
}

function handleCORS(): Response {
  return new Response(null, {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
}

// Re-export types for service bindings
export type { Env, DeployRequest, MoltTemplate } from './types';
