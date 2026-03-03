/**
 * Athena MoltWork - Template Engine
 * Compiles worker templates with parameter injection
 */

import { Env, TemplateConfig, CompiledWorker, WorkerBinding, MoltTemplate } from './types';

export class TemplateEngine {
  private env: Env;

  constructor(env: Env) {
    this.env = env;
  }

  /**
   * Load template from database and R2 storage
   */
  async loadTemplate(templateId: string): Promise<{ template: MoltTemplate | null; code: string | null }> {
    const template = await this.env.DB.prepare(
      'SELECT * FROM molt_templates WHERE id = ? AND status = ?'
    ).bind(templateId, 'active').first<MoltTemplate>();

    if (!template) {
      return { template: null, code: null };
    }

    let code: string | null = null;

    if (template.source_type === 'r2') {
      const object = await this.env.TEMPLATES.get(template.source_path);
      if (object) {
        code = await object.text();
      }
    } else if (template.source_type === 'inline') {
      // Inline code stored directly in source_path
      code = template.source_path;
    }

    return { template, code };
  }

  /**
   * Compile template with parameters
   */
  compileTemplate(templateCode: string, config: TemplateConfig): CompiledWorker {
    let code = templateCode;

    // Replace template variables {{VAR_NAME}}
    for (const [key, value] of Object.entries(config.parameters)) {
      const regex = new RegExp(`\\{\\{${key}\\}\\}`, 'g');
      const stringValue = typeof value === 'object' ? JSON.stringify(value) : String(value);
      code = code.replace(regex, stringValue);
    }

    // Replace environment variables {{ENV.VAR_NAME}}
    for (const [key, value] of Object.entries(config.envVars)) {
      const regex = new RegExp(`\\{\\{ENV\\.${key}\\}\\}`, 'g');
      code = code.replace(regex, String(value));
    }

    // Generate tags for the worker
    const tags = [
      `department:${config.parameters.department || 'general'}`,
      `template:${config.parameters.templateId || 'unknown'}`,
      `created:${new Date().toISOString().split('T')[0]}`,
    ];

    return {
      code,
      metadata: {
        main_module: 'worker.mjs',
        compatibility_date: this.env.DEFAULT_COMPATIBILITY_DATE || '2024-04-03',
        bindings: config.bindings,
        tags,
      },
    };
  }

  /**
   * Generate bindings configuration from template
   */
  generateBindings(template: MoltTemplate, workerName: string, workerId: string): WorkerBinding[] {
    const defaultBindings: WorkerBinding[] = JSON.parse(template.default_bindings || '[]');

    // Add standard bindings for all MoltWorkers
    const standardBindings: WorkerBinding[] = [
      {
        type: 'service',
        name: 'MEMORY_SERVICE',
        service: 'athena-memory',
      },
      {
        type: 'service',
        name: 'LLM_SERVICE',
        service: 'athena-llm',
      },
      {
        type: 'plain_text',
        name: 'WORKER_ID',
        text: workerId,
      },
      {
        type: 'plain_text',
        name: 'WORKER_NAME',
        text: workerName,
      },
    ];

    return [...standardBindings, ...defaultBindings];
  }

  /**
   * Validate template parameters against schema
   */
  validateParameters(schema: string, parameters: Record<string, any>): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    try {
      const schemaObj = JSON.parse(schema);

      // Check required fields
      if (schemaObj.required && Array.isArray(schemaObj.required)) {
        for (const field of schemaObj.required) {
          if (!(field in parameters)) {
            errors.push(`Missing required parameter: ${field}`);
          }
        }
      }

      // Check field types
      if (schemaObj.properties) {
        for (const [field, spec] of Object.entries(schemaObj.properties) as [string, any][]) {
          if (field in parameters) {
            const value = parameters[field];
            const expectedType = spec.type;

            if (expectedType === 'string' && typeof value !== 'string') {
              errors.push(`Parameter ${field} should be a string`);
            } else if (expectedType === 'number' && typeof value !== 'number') {
              errors.push(`Parameter ${field} should be a number`);
            } else if (expectedType === 'boolean' && typeof value !== 'boolean') {
              errors.push(`Parameter ${field} should be a boolean`);
            } else if (expectedType === 'array' && !Array.isArray(value)) {
              errors.push(`Parameter ${field} should be an array`);
            } else if (expectedType === 'object' && (typeof value !== 'object' || Array.isArray(value))) {
              errors.push(`Parameter ${field} should be an object`);
            }
          }
        }
      }
    } catch {
      // If schema is invalid JSON, skip validation
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  /**
   * List all available templates
   */
  async listTemplates(category?: string): Promise<MoltTemplate[]> {
    let query = 'SELECT * FROM molt_templates WHERE status = ?';
    const params: string[] = ['active'];

    if (category) {
      query += ' AND category = ?';
      params.push(category);
    }

    query += ' ORDER BY name';

    const result = await this.env.DB.prepare(query).bind(...params).all<MoltTemplate>();
    return result.results || [];
  }

  /**
   * Create a new template
   */
  async createTemplate(template: Omit<MoltTemplate, 'created_at' | 'updated_at'>): Promise<{ success: boolean; error?: string }> {
    try {
      await this.env.DB.prepare(`
        INSERT INTO molt_templates (
          id, name, description, category, source_type, source_path,
          config_schema, default_bindings, required_secrets, version, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        template.id,
        template.name,
        template.description || null,
        template.category,
        template.source_type,
        template.source_path,
        template.config_schema || '{}',
        template.default_bindings || '[]',
        template.required_secrets || '[]',
        template.version || '1.0.0',
        template.status || 'active'
      ).run();

      return { success: true };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  }

  /**
   * Upload template code to R2
   */
  async uploadTemplateCode(templateId: string, code: string): Promise<{ success: boolean; path?: string; error?: string }> {
    const path = `templates/${templateId}.ts`;

    try {
      await this.env.TEMPLATES.put(path, code, {
        customMetadata: {
          templateId,
          uploadedAt: new Date().toISOString(),
        },
      });

      return { success: true, path };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  }
}
