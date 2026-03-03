/**
 * Athena MoltWork - Worker Deployer
 * Orchestrates deployment of MoltWorkers to Cloudflare
 */

import { Env, DeployRequest, DeployResponse, MoltWorker } from './types';
import { CloudflareWorkersAPI } from './cloudflare-api';
import { TemplateEngine } from './template-engine';

export class WorkerDeployer {
  private env: Env;
  private cfApi: CloudflareWorkersAPI;
  private templateEngine: TemplateEngine;

  constructor(env: Env) {
    this.env = env;
    this.cfApi = new CloudflareWorkersAPI(
      env.CLOUDFLARE_ACCOUNT_ID,
      env.CLOUDFLARE_API_KEY,
      env.CLOUDFLARE_EMAIL,
      env.DISPATCH_NAMESPACE
    );
    this.templateEngine = new TemplateEngine(env);
  }

  /**
   * Deploy a new MoltWorker
   */
  async deploy(request: DeployRequest): Promise<DeployResponse> {
    const workerId = crypto.randomUUID();
    const scriptName = `molt-${request.name.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${workerId.slice(0, 8)}`;

    console.log(`[deployer] Starting deployment: ${scriptName}`);

    // Start deployment tracking
    const deploymentId = await this.createDeploymentRecord(workerId, 'create', request.createdBy);

    try {
      // 1. Load template
      const { template, code: templateCode } = await this.templateEngine.loadTemplate(request.templateId);

      if (!template || !templateCode) {
        throw new Error(`Template not found: ${request.templateId}`);
      }

      // 2. Validate parameters
      const validation = this.templateEngine.validateParameters(
        template.config_schema,
        request.parameters
      );

      if (!validation.valid) {
        throw new Error(`Invalid parameters: ${validation.errors.join(', ')}`);
      }

      // 3. Generate bindings
      const bindings = this.templateEngine.generateBindings(template, request.name, workerId);

      // 4. Compile template
      const compiled = this.templateEngine.compileTemplate(templateCode, {
        name: request.name,
        parameters: {
          ...request.parameters,
          WORKER_ID: workerId,
          SCRIPT_NAME: scriptName,
          DEPARTMENT: request.department || 'general',
          TEMPLATE_ID: request.templateId,
        },
        bindings,
        envVars: {},
      });

      // 5. Calculate script hash
      const scriptHash = await this.hashCode(compiled.code);

      // 6. Create registry entry (pending)
      await this.env.DB.prepare(`
        INSERT INTO molt_workers (
          id, name, template_id, namespace, status, script_hash,
          config, bindings, department, parent_agent_id, created_by
        ) VALUES (?, ?, ?, ?, 'deploying', ?, ?, ?, ?, ?, ?)
      `).bind(
        workerId,
        request.name,
        request.templateId,
        this.env.DISPATCH_NAMESPACE,
        scriptHash,
        JSON.stringify(request.parameters),
        JSON.stringify(bindings),
        request.department || null,
        request.parentAgentId || null,
        request.createdBy
      ).run();

      // 7. Deploy to Cloudflare
      const result = await this.cfApi.deployWorker({
        scriptName,
        code: compiled.code,
        metadata: compiled.metadata,
      });

      if (!result.success) {
        throw new Error(result.error || 'Deployment failed');
      }

      // 8. Update status to active
      await this.env.DB.prepare(`
        UPDATE molt_workers
        SET status = 'active', deployed_at = datetime('now'), updated_at = datetime('now')
        WHERE id = ?
      `).bind(workerId).run();

      // 9. Complete deployment record
      await this.completeDeploymentRecord(deploymentId, 'success', scriptHash);

      // 10. Send notification
      if (this.env.NOTIFICATION_QUEUE) {
        await this.env.NOTIFICATION_QUEUE.send({
          type: 'telegram',
          message: `🚀 *MoltWorker Deployed*\n\nName: \`${request.name}\`\nTemplate: ${request.templateId}\nDepartment: ${request.department || 'general'}\nScript: \`${scriptName}\``,
          priority: 'medium',
        });
      }

      console.log(`[deployer] Successfully deployed: ${scriptName}`);

      return {
        success: true,
        workerId,
        scriptName,
        deploymentId,
      };

    } catch (error: any) {
      console.error(`[deployer] Deployment failed:`, error);

      // Update registry with failure
      await this.env.DB.prepare(`
        UPDATE molt_workers SET status = 'failed', updated_at = datetime('now') WHERE id = ?
      `).bind(workerId).run();

      // Complete deployment record with error
      await this.completeDeploymentRecord(deploymentId, 'failed', undefined, error.message);

      return {
        success: false,
        workerId,
        error: error.message,
        deploymentId,
      };
    }
  }

  /**
   * Update an existing MoltWorker
   */
  async update(workerId: string, parameters: Record<string, any>, updatedBy: string): Promise<DeployResponse> {
    const worker = await this.env.DB.prepare(
      'SELECT * FROM molt_workers WHERE id = ?'
    ).bind(workerId).first<MoltWorker>();

    if (!worker) {
      return { success: false, error: 'Worker not found' };
    }

    if (worker.status === 'deleted') {
      return { success: false, error: 'Cannot update deleted worker' };
    }

    const deploymentId = await this.createDeploymentRecord(workerId, 'update', updatedBy, worker.version);

    try {
      // Update status
      await this.env.DB.prepare(`
        UPDATE molt_workers SET status = 'updating', updated_at = datetime('now') WHERE id = ?
      `).bind(workerId).run();

      // Load and compile template with new parameters
      const { template, code: templateCode } = await this.templateEngine.loadTemplate(worker.template_id);

      if (!template || !templateCode) {
        throw new Error('Template not found');
      }

      const mergedConfig = { ...JSON.parse(worker.config), ...parameters };

      const compiled = this.templateEngine.compileTemplate(templateCode, {
        name: worker.name,
        parameters: {
          ...mergedConfig,
          WORKER_ID: workerId,
          DEPARTMENT: worker.department || 'general',
          TEMPLATE_ID: worker.template_id,
        },
        bindings: JSON.parse(worker.bindings),
        envVars: {},
      });

      const scriptHash = await this.hashCode(compiled.code);
      const scriptName = `molt-${worker.name.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${workerId.slice(0, 8)}`;

      // Deploy update
      const result = await this.cfApi.deployWorker({
        scriptName,
        code: compiled.code,
        metadata: compiled.metadata,
      });

      if (!result.success) {
        throw new Error(result.error || 'Update failed');
      }

      // Increment version
      const currentVersion = worker.version.split('.').map(Number);
      currentVersion[2]++;
      const newVersion = currentVersion.join('.');

      // Update registry
      await this.env.DB.prepare(`
        UPDATE molt_workers
        SET config = ?, script_hash = ?, version = ?, status = 'active', updated_at = datetime('now')
        WHERE id = ?
      `).bind(
        JSON.stringify(mergedConfig),
        scriptHash,
        newVersion,
        workerId
      ).run();

      await this.completeDeploymentRecord(deploymentId, 'success', scriptHash, undefined, newVersion);

      return {
        success: true,
        workerId,
        scriptName,
        deploymentId,
      };

    } catch (error: any) {
      // Revert to active status on failure
      await this.env.DB.prepare(`
        UPDATE molt_workers SET status = 'active', updated_at = datetime('now') WHERE id = ?
      `).bind(workerId).run();

      await this.completeDeploymentRecord(deploymentId, 'failed', undefined, error.message);

      return { success: false, workerId, error: error.message, deploymentId };
    }
  }

  /**
   * Delete a MoltWorker
   */
  async delete(workerId: string, deletedBy: string): Promise<{ success: boolean; error?: string }> {
    const worker = await this.env.DB.prepare(
      'SELECT * FROM molt_workers WHERE id = ?'
    ).bind(workerId).first<MoltWorker>();

    if (!worker) {
      return { success: false, error: 'Worker not found' };
    }

    if (worker.status === 'deleted') {
      return { success: true }; // Already deleted
    }

    const deploymentId = await this.createDeploymentRecord(workerId, 'delete', deletedBy);

    try {
      const scriptName = `molt-${worker.name.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${workerId.slice(0, 8)}`;
      const result = await this.cfApi.deleteWorker(scriptName);

      if (!result.success) {
        // If worker doesn't exist in CF, still mark as deleted locally
        console.warn(`[deployer] CF delete failed (may not exist): ${result.error}`);
      }

      // Mark as deleted in registry
      await this.env.DB.prepare(`
        UPDATE molt_workers SET status = 'deleted', updated_at = datetime('now') WHERE id = ?
      `).bind(workerId).run();

      await this.completeDeploymentRecord(deploymentId, 'success');

      // Send notification
      if (this.env.NOTIFICATION_QUEUE) {
        await this.env.NOTIFICATION_QUEUE.send({
          type: 'telegram',
          message: `🗑️ *MoltWorker Deleted*\n\nName: \`${worker.name}\`\nID: \`${workerId}\``,
          priority: 'low',
        });
      }

      return { success: true };

    } catch (error: any) {
      await this.completeDeploymentRecord(deploymentId, 'failed', undefined, error.message);
      return { success: false, error: error.message };
    }
  }

  /**
   * Get worker details
   */
  async getWorker(workerId: string): Promise<MoltWorker | null> {
    return this.env.DB.prepare(
      'SELECT * FROM molt_workers WHERE id = ?'
    ).bind(workerId).first<MoltWorker>();
  }

  /**
   * List workers with optional filters
   */
  async listWorkers(filters: {
    status?: string;
    department?: string;
    templateId?: string;
  } = {}): Promise<MoltWorker[]> {
    let query = 'SELECT * FROM molt_workers WHERE 1=1';
    const params: any[] = [];

    if (filters.status) {
      query += ' AND status = ?';
      params.push(filters.status);
    } else {
      query += ' AND status != ?';
      params.push('deleted');
    }

    if (filters.department) {
      query += ' AND department = ?';
      params.push(filters.department);
    }

    if (filters.templateId) {
      query += ' AND template_id = ?';
      params.push(filters.templateId);
    }

    query += ' ORDER BY created_at DESC';

    const result = await this.env.DB.prepare(query).bind(...params).all<MoltWorker>();
    return result.results || [];
  }

  /**
   * Health check for a worker
   */
  async healthCheck(workerId: string): Promise<{ healthy: boolean; latencyMs?: number; error?: string }> {
    const worker = await this.getWorker(workerId);

    if (!worker || worker.status !== 'active') {
      return { healthy: false, error: 'Worker not found or not active' };
    }

    const startTime = Date.now();

    try {
      // Try to get worker info from CF
      const scriptName = `molt-${worker.name.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${workerId.slice(0, 8)}`;
      const result = await this.cfApi.getWorker(scriptName);

      const latencyMs = Date.now() - startTime;

      // Log health check
      await this.env.DB.prepare(`
        INSERT INTO molt_health (worker_id, check_type, status, latency_ms)
        VALUES (?, 'heartbeat', ?, ?)
      `).bind(workerId, result.script ? 'healthy' : 'unhealthy', latencyMs).run();

      // Update last health check timestamp
      await this.env.DB.prepare(`
        UPDATE molt_workers SET last_health_check = datetime('now') WHERE id = ?
      `).bind(workerId).run();

      return {
        healthy: !!result.script,
        latencyMs,
        error: result.error,
      };
    } catch (error: any) {
      return { healthy: false, error: error.message };
    }
  }

  // Private helper methods

  private async hashCode(code: string): Promise<string> {
    const encoder = new TextEncoder();
    const data = encoder.encode(code);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  }

  private async createDeploymentRecord(
    workerId: string,
    action: string,
    initiatedBy: string,
    versionFrom?: string
  ): Promise<number> {
    const result = await this.env.DB.prepare(`
      INSERT INTO molt_deployments (worker_id, action, version_from, status, initiated_by)
      VALUES (?, ?, ?, 'in_progress', ?)
    `).bind(workerId, action, versionFrom || null, initiatedBy).run();

    return result.meta.last_row_id;
  }

  private async completeDeploymentRecord(
    deploymentId: number,
    status: string,
    scriptHash?: string,
    errorMessage?: string,
    versionTo?: string
  ): Promise<void> {
    await this.env.DB.prepare(`
      UPDATE molt_deployments
      SET status = ?, script_hash = ?, error_message = ?, version_to = ?,
          completed_at = datetime('now'),
          duration_ms = CAST((julianday(datetime('now')) - julianday(started_at)) * 86400000 AS INTEGER)
      WHERE id = ?
    `).bind(
      status,
      scriptHash || null,
      errorMessage || null,
      versionTo || null,
      deploymentId
    ).run();
  }
}
