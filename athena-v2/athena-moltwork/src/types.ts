/**
 * Athena MoltWork - Type Definitions
 */

export interface Env {
  DB: D1Database;
  TEMPLATES: R2Bucket;
  MEMORY_SERVICE: any;
  LLM_SERVICE: any;
  JOBS_SERVICE: any;
  DEPLOY_QUEUE: Queue;
  NOTIFICATION_QUEUE: Queue;

  // Cloudflare API credentials
  CLOUDFLARE_API_KEY: string;
  CLOUDFLARE_EMAIL: string;
  CLOUDFLARE_ACCOUNT_ID: string;
  DISPATCH_NAMESPACE: string;

  // Environment
  ENVIRONMENT: string;
  DEFAULT_COMPATIBILITY_DATE: string;
}

export interface WorkerBinding {
  type: 'kv_namespace' | 'd1' | 'r2_bucket' | 'service' | 'queue' | 'secret_text' | 'plain_text' | 'ai';
  name: string;
  [key: string]: any;
}

export interface WorkerDeployConfig {
  scriptName: string;
  code: string;
  metadata: {
    main_module: string;
    compatibility_date: string;
    bindings?: WorkerBinding[];
    tags?: string[];
  };
}

export interface DeploymentResult {
  success: boolean;
  scriptName: string;
  version?: string;
  error?: string;
  deployedAt?: string;
}

export interface MoltTemplate {
  id: string;
  name: string;
  description: string;
  category: 'agent' | 'processor' | 'gateway' | 'cron' | 'custom';
  source_type: 'inline' | 'r2' | 'git';
  source_path: string;
  config_schema: string;
  default_bindings: string;
  required_secrets: string;
  version: string;
  status: 'active' | 'deprecated' | 'disabled';
}

export interface MoltWorker {
  id: string;
  name: string;
  template_id: string;
  namespace: string;
  status: 'pending' | 'deploying' | 'active' | 'updating' | 'failed' | 'deleted';
  version: string;
  script_hash: string;
  config: string;
  bindings: string;
  env_vars: string;
  compatibility_date: string;
  parent_agent_id: string | null;
  department: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  deployed_at: string | null;
  last_health_check: string | null;
}

export interface DeployRequest {
  name: string;
  templateId: string;
  parameters: Record<string, any>;
  department?: string;
  parentAgentId?: string;
  createdBy: string;
}

export interface DeployResponse {
  success: boolean;
  workerId?: string;
  scriptName?: string;
  error?: string;
  deploymentId?: number;
}

export interface TemplateConfig {
  name: string;
  parameters: Record<string, any>;
  bindings: WorkerBinding[];
  envVars: Record<string, string>;
}

export interface CompiledWorker {
  code: string;
  metadata: {
    main_module: string;
    compatibility_date: string;
    bindings: WorkerBinding[];
    tags: string[];
  };
}
