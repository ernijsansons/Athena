/**
 * Athena Memory Service
 * Provides D1 Sessions + Vectorize + Embeddings
 */

export interface Env {
  DB: D1Database;
  VECTORIZE_SKILLS: VectorizeIndex;
  VECTORIZE_TASKS: VectorizeIndex;
  VECTORIZE_LESSONS: VectorizeIndex;
  AI: any; // Cloudflare AI binding
}

export interface QueryOptions {
  sessionMode?: 'first-primary' | 'first-unconstrained';
  bookmark?: string;
}

export interface D1Meta {
  served_by?: string;
  served_by_region?: string;
  served_by_colo?: string;
  served_by_primary?: boolean;
  rows_read?: number;
  rows_written?: number;
  duration?: number;
  changes?: number;
  last_row_id?: number;
}

export interface D1Result<T = unknown> {
  results?: T[];
  success?: boolean;
  meta?: D1Meta;
  error?: string;
}

export interface D1QueryResult<T> {
  results: T[];
  bookmark: string;
  meta: {
    served_by: string;
    rows_read: number;
    rows_written: number;
    duration_ms: number;
  };
}

export interface VectorizeMatch {
  id: string;
  score: number;
  metadata?: Record<string, any>;
}

export interface VectorizeQueryResult {
  matches: VectorizeMatch[];
  count: number;
}

export interface SemanticSearchResult {
  id: string;
  score: number;
  metadata: Record<string, any>;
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
        case '/query':
          return await handleQuery(request, env);
        case '/semantic-search':
          return await handleSemanticSearch(request, env);
        case '/embed':
          return await handleEmbed(request, env);
        case '/upsert-vector':
          return await handleUpsertVector(request, env);
        case '/health':
          return Response.json({ status: 'healthy', service: 'athena-memory' });
        default:
          return new Response('Not Found', { status: 404 });
      }
    } catch (error: any) {
      console.error('[athena-memory] Error:', error);
      return Response.json(
        { error: error.message || 'Internal server error' },
        { status: 500 }
      );
    }
  },

  // RPC methods for service bindings
  async query(sql: string, params: any[], options: QueryOptions, env: Env): Promise<D1QueryResult<any>> {
    return performQuery(sql, params, options, env);
  },

  async semanticSearch(
    index: 'skills' | 'tasks' | 'lessons',
    query: string,
    limit: number,
    env: Env
  ): Promise<SemanticSearchResult[]> {
    return performSemanticSearch(index, query, limit, env);
  },

  async embed(text: string, env: Env): Promise<number[]> {
    return performEmbed(text, env);
  },

  async upsertVector(
    index: 'skills' | 'tasks' | 'lessons',
    id: string,
    embedding: number[],
    metadata: Record<string, any>,
    env: Env
  ): Promise<void> {
    return performUpsertVector(index, id, embedding, metadata, env);
  },
};

// HTTP Handlers

async function handleQuery(request: Request, env: Env): Promise<Response> {
  const body = await request.json<{
    sql: string;
    params?: any[];
    options?: QueryOptions;
  }>();

  const result = await performQuery(
    body.sql,
    body.params || [],
    body.options || {},
    env
  );

  return Response.json(result);
}

async function handleSemanticSearch(request: Request, env: Env): Promise<Response> {
  const body = await request.json<{
    index: 'skills' | 'tasks' | 'lessons';
    query: string;
    limit?: number;
  }>();

  const results = await performSemanticSearch(
    body.index,
    body.query,
    body.limit || 10,
    env
  );

  return Response.json({ results });
}

async function handleEmbed(request: Request, env: Env): Promise<Response> {
  const body = await request.json<{ text: string }>();
  const embedding = await performEmbed(body.text, env);
  return Response.json({ embedding });
}

async function handleUpsertVector(request: Request, env: Env): Promise<Response> {
  const body = await request.json<{
    index: 'skills' | 'tasks' | 'lessons';
    id: string;
    embedding: number[];
    metadata: Record<string, any>;
  }>();

  await performUpsertVector(body.index, body.id, body.embedding, body.metadata, env);
  return Response.json({ success: true });
}

// Core Implementation

async function performQuery<T>(
  sql: string,
  params: any[],
  options: QueryOptions,
  env: Env
): Promise<D1QueryResult<T>> {
  const startTime = Date.now();

  // Determine session mode
  let session: any;

  if (options.bookmark) {
    // Continue from bookmark
    session = env.DB.withSession({ bookmark: options.bookmark });
  } else if (options.sessionMode === 'first-primary') {
    // Force primary read
    session = env.DB.withSession('first-primary');
  } else if (options.sessionMode === 'first-unconstrained') {
    // Allow replica read
    session = env.DB.withSession('first-unconstrained');
  } else {
    // Default to first-primary for consistency
    session = env.DB.withSession('first-primary');
  }

  // Prepare and execute query
  const stmt = session.prepare(sql);
  const bound = params.length > 0 ? stmt.bind(...params) : stmt;
  const result = await bound.all<T>() as D1Result<T>;

  const duration = Date.now() - startTime;

  // Validate result
  if (!result.success && result.error) {
    throw new Error(`D1 query failed: ${result.error}`);
  }

  // Capture bookmark if available
  let bookmark = '';
  if (typeof session.getBookmark === 'function') {
    try {
      bookmark = session.getBookmark();
    } catch (e) {
      console.warn('[athena-memory] Failed to get bookmark:', e);
    }
  }

  // Safely extract meta information with type guards
  const meta = result.meta || {};

  return {
    results: result.results || [],
    bookmark,
    meta: {
      served_by: meta.served_by || 'unknown',
      rows_read: meta.rows_read || 0,
      rows_written: meta.rows_written || 0,
      duration_ms: duration,
    },
  };
}

async function performSemanticSearch(
  index: 'skills' | 'tasks' | 'lessons',
  query: string,
  limit: number,
  env: Env
): Promise<SemanticSearchResult[]> {
  // Generate embedding for query
  const embedding = await performEmbed(query, env);

  // Query vector index
  const vectorIndex = getVectorIndex(index, env);
  const results = await vectorIndex.query(embedding, {
    topK: limit,
    returnMetadata: true,
  }) as VectorizeQueryResult;

  // Validate result has matches
  if (!results || !Array.isArray(results.matches)) {
    console.warn('[athena-memory] Invalid vectorize response, returning empty results');
    return [];
  }

  return results.matches.map((match: VectorizeMatch) => ({
    id: match.id,
    score: match.score,
    metadata: match.metadata || {},
  }));
}

async function performEmbed(text: string, env: Env): Promise<number[]> {
  const response = await env.AI.run('@cf/baai/bge-base-en-v1.5', {
    text: [text],
  });

  return response.data[0];
}

async function performUpsertVector(
  index: 'skills' | 'tasks' | 'lessons',
  id: string,
  embedding: number[],
  metadata: Record<string, any>,
  env: Env
): Promise<void> {
  const vectorIndex = getVectorIndex(index, env);
  await vectorIndex.upsert([
    {
      id,
      values: embedding,
      metadata,
    },
  ]);
}

function getVectorIndex(index: string, env: Env): VectorizeIndex {
  switch (index) {
    case 'skills':
      return env.VECTORIZE_SKILLS;
    case 'tasks':
      return env.VECTORIZE_TASKS;
    case 'lessons':
      return env.VECTORIZE_LESSONS;
    default:
      throw new Error(`Unknown vector index: ${index}`);
  }
}
