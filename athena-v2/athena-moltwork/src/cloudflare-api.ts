/**
 * Cloudflare Workers API v4 Client
 * Uses Global API Key for full account access
 */

import { WorkerDeployConfig, DeploymentResult, WorkerBinding } from './types';

export class CloudflareWorkersAPI {
  private accountId: string;
  private apiKey: string;
  private email: string;
  private namespace: string;
  private baseUrl: string;

  constructor(accountId: string, apiKey: string, email: string, namespace: string) {
    this.accountId = accountId;
    this.apiKey = apiKey;
    this.email = email;
    this.namespace = namespace;
    this.baseUrl = `https://api.cloudflare.com/client/v4/accounts/${accountId}`;
  }

  private getHeaders(): Record<string, string> {
    return {
      'X-Auth-Key': this.apiKey,
      'X-Auth-Email': this.email,
    };
  }

  /**
   * Deploy a worker script to the dispatch namespace
   * Uses Workers for Platforms (dispatch namespace) for dynamic workers
   */
  async deployWorker(config: WorkerDeployConfig): Promise<DeploymentResult> {
    const url = `${this.baseUrl}/workers/dispatch/namespaces/${this.namespace}/scripts/${config.scriptName}`;

    try {
      // Build FormData for ES modules format
      const formData = new FormData();

      // Add metadata part
      const metadataBlob = new Blob([JSON.stringify(config.metadata)], {
        type: 'application/json',
      });
      formData.append('metadata', metadataBlob, 'metadata.json');

      // Add main module
      const moduleBlob = new Blob([config.code], {
        type: 'application/javascript+module',
      });
      formData.append('worker.mjs', moduleBlob, 'worker.mjs');

      const response = await fetch(url, {
        method: 'PUT',
        headers: this.getHeaders(),
        body: formData,
      });

      const result = await response.json() as any;

      if (!response.ok) {
        console.error('[cloudflare-api] Deploy failed:', result);
        return {
          success: false,
          scriptName: config.scriptName,
          error: result.errors?.[0]?.message || `HTTP ${response.status}: ${JSON.stringify(result)}`,
        };
      }

      return {
        success: true,
        scriptName: config.scriptName,
        version: result.result?.etag || result.result?.id,
        deployedAt: new Date().toISOString(),
      };
    } catch (error: any) {
      console.error('[cloudflare-api] Deploy error:', error);
      return {
        success: false,
        scriptName: config.scriptName,
        error: error.message,
      };
    }
  }

  /**
   * Deploy a worker script directly (not in dispatch namespace)
   * Alternative method for standard workers
   */
  async deployStandardWorker(config: WorkerDeployConfig): Promise<DeploymentResult> {
    const url = `${this.baseUrl}/workers/scripts/${config.scriptName}`;

    try {
      const formData = new FormData();

      const metadataBlob = new Blob([JSON.stringify(config.metadata)], {
        type: 'application/json',
      });
      formData.append('metadata', metadataBlob, 'metadata.json');

      const moduleBlob = new Blob([config.code], {
        type: 'application/javascript+module',
      });
      formData.append('worker.mjs', moduleBlob, 'worker.mjs');

      const response = await fetch(url, {
        method: 'PUT',
        headers: this.getHeaders(),
        body: formData,
      });

      const result = await response.json() as any;

      if (!response.ok) {
        return {
          success: false,
          scriptName: config.scriptName,
          error: result.errors?.[0]?.message || `HTTP ${response.status}`,
        };
      }

      return {
        success: true,
        scriptName: config.scriptName,
        version: result.result?.etag,
        deployedAt: new Date().toISOString(),
      };
    } catch (error: any) {
      return {
        success: false,
        scriptName: config.scriptName,
        error: error.message,
      };
    }
  }

  /**
   * Delete a worker from the dispatch namespace
   */
  async deleteWorker(scriptName: string): Promise<{ success: boolean; error?: string }> {
    const url = `${this.baseUrl}/workers/dispatch/namespaces/${this.namespace}/scripts/${scriptName}`;

    try {
      const response = await fetch(url, {
        method: 'DELETE',
        headers: this.getHeaders(),
      });

      if (!response.ok) {
        const result = await response.json() as any;
        return {
          success: false,
          error: result.errors?.[0]?.message || `HTTP ${response.status}`,
        };
      }

      return { success: true };
    } catch (error: any) {
      return {
        success: false,
        error: error.message,
      };
    }
  }

  /**
   * List all workers in the dispatch namespace
   */
  async listWorkers(): Promise<{ scripts: string[]; error?: string }> {
    const url = `${this.baseUrl}/workers/dispatch/namespaces/${this.namespace}/scripts`;

    try {
      const response = await fetch(url, {
        headers: this.getHeaders(),
      });

      const result = await response.json() as any;

      if (!response.ok) {
        return {
          scripts: [],
          error: result.errors?.[0]?.message,
        };
      }

      return {
        scripts: result.result?.map((s: any) => s.id) || [],
      };
    } catch (error: any) {
      return {
        scripts: [],
        error: error.message,
      };
    }
  }

  /**
   * Get worker script details
   */
  async getWorker(scriptName: string): Promise<{ script?: any; error?: string }> {
    const url = `${this.baseUrl}/workers/dispatch/namespaces/${this.namespace}/scripts/${scriptName}`;

    try {
      const response = await fetch(url, {
        headers: this.getHeaders(),
      });

      const result = await response.json() as any;

      if (!response.ok) {
        return {
          error: result.errors?.[0]?.message,
        };
      }

      return {
        script: result.result,
      };
    } catch (error: any) {
      return {
        error: error.message,
      };
    }
  }

  /**
   * Create a dispatch namespace (Workers for Platforms)
   */
  async createDispatchNamespace(name: string): Promise<{ success: boolean; namespace?: any; error?: string }> {
    const url = `${this.baseUrl}/workers/dispatch/namespaces`;

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          ...this.getHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name }),
      });

      const result = await response.json() as any;

      if (!response.ok) {
        return {
          success: false,
          error: result.errors?.[0]?.message || `HTTP ${response.status}`,
        };
      }

      return {
        success: true,
        namespace: result.result,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message,
      };
    }
  }

  /**
   * List all dispatch namespaces
   */
  async listDispatchNamespaces(): Promise<{ namespaces: any[]; error?: string }> {
    const url = `${this.baseUrl}/workers/dispatch/namespaces`;

    try {
      const response = await fetch(url, {
        headers: this.getHeaders(),
      });

      const result = await response.json() as any;

      if (!response.ok) {
        return {
          namespaces: [],
          error: result.errors?.[0]?.message,
        };
      }

      return {
        namespaces: result.result || [],
      };
    } catch (error: any) {
      return {
        namespaces: [],
        error: error.message,
      };
    }
  }

  /**
   * Create an R2 bucket
   */
  async createR2Bucket(name: string): Promise<{ success: boolean; error?: string }> {
    const url = `${this.baseUrl}/r2/buckets`;

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          ...this.getHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name }),
      });

      const result = await response.json() as any;

      if (!response.ok) {
        // Bucket may already exist
        if (result.errors?.[0]?.code === 10006) {
          return { success: true }; // Already exists
        }
        return {
          success: false,
          error: result.errors?.[0]?.message || `HTTP ${response.status}`,
        };
      }

      return { success: true };
    } catch (error: any) {
      return {
        success: false,
        error: error.message,
      };
    }
  }

  /**
   * Create a queue
   */
  async createQueue(name: string): Promise<{ success: boolean; error?: string }> {
    const url = `${this.baseUrl}/queues`;

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          ...this.getHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ queue_name: name }),
      });

      const result = await response.json() as any;

      if (!response.ok) {
        // Queue may already exist
        if (result.errors?.[0]?.message?.includes('already exists')) {
          return { success: true };
        }
        return {
          success: false,
          error: result.errors?.[0]?.message || `HTTP ${response.status}`,
        };
      }

      return { success: true };
    } catch (error: any) {
      return {
        success: false,
        error: error.message,
      };
    }
  }
}
