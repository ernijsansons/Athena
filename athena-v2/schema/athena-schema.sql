-- ===========================================
-- File: schemas/athena-schema.sql
-- Athena V2 Complete Database Schema
-- ===========================================

-- Enable foreign keys
PRAGMA foreign_keys = ON;

-- ===========================================
-- CORE TABLES
-- ===========================================

-- Agents Registry
CREATE TABLE IF NOT EXISTS agents (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    agent_type TEXT NOT NULL CHECK (agent_type IN ('master', 'department', 'worker')),
    status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('active', 'idle', 'busy', 'offline', 'terminated')),
    parent_agent_id TEXT,
    department TEXT CHECK (department IN ('engineering', 'trading', 'research', NULL)),
    capabilities TEXT DEFAULT '[]',  -- JSON array of capability strings
    config TEXT DEFAULT '{}',        -- JSON configuration
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_heartbeat TEXT,
    FOREIGN KEY (parent_agent_id) REFERENCES agents(id)
);

-- Skills Catalog
CREATE TABLE IF NOT EXISTS skills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    skill_id TEXT UNIQUE NOT NULL,   -- e.g., "code_review", "market_analysis"
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL,          -- e.g., "engineering", "trading", "research", "general"
    triggers TEXT NOT NULL,          -- JSON array of trigger phrases
    implementation TEXT,             -- Path to implementation file
    requires_approval INTEGER DEFAULT 0,
    status TEXT DEFAULT 'ready' CHECK (status IN ('ready', 'disabled', 'deprecated')),
    version TEXT DEFAULT '1.0.0',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Budget Allocation
CREATE TABLE IF NOT EXISTS budgets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    department TEXT NOT NULL UNIQUE CHECK (department IN ('engineering', 'trading', 'research', 'global')),
    allocated REAL NOT NULL DEFAULT 0,
    spent REAL NOT NULL DEFAULT 0,
    reserved REAL NOT NULL DEFAULT 0,   -- For pending operations
    period_start TEXT NOT NULL,
    period_end TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Departments Configuration
CREATE TABLE IF NOT EXISTS departments (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    description TEXT,
    manager_agent_id TEXT,
    max_workers INTEGER DEFAULT 500,
    active_workers INTEGER DEFAULT 0,
    config TEXT DEFAULT '{}',  -- JSON configuration
    status TEXT DEFAULT 'active' CHECK (status IN ('active', 'paused', 'disabled')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (manager_agent_id) REFERENCES agents(id)
);

-- ===========================================
-- OPERATIONAL TABLES
-- ===========================================

-- Tasks
CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    description TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
        'pending', 'pending_approval', 'in_progress', 'completed', 'failed', 'cancelled'
    )),
    priority INTEGER NOT NULL DEFAULT 5 CHECK (priority BETWEEN 1 AND 10),
    assigned_worker_id TEXT,
    parent_task_id TEXT,
    department TEXT CHECK (department IN ('engineering', 'trading', 'research', NULL)),
    metadata TEXT DEFAULT '{}',  -- JSON metadata
    error_message TEXT,
    result TEXT,                 -- JSON result
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    started_at TEXT,
    completed_at TEXT,
    FOREIGN KEY (assigned_worker_id) REFERENCES agents(id),
    FOREIGN KEY (parent_task_id) REFERENCES tasks(id)
);

-- Worker Hierarchy
CREATE TABLE IF NOT EXISTS worker_hierarchy (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    parent_id TEXT NOT NULL,
    child_id TEXT NOT NULL,
    department TEXT NOT NULL,
    task_id TEXT,
    status TEXT DEFAULT 'active' CHECK (status IN ('active', 'terminated')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    terminated_at TEXT,
    FOREIGN KEY (task_id) REFERENCES tasks(id),
    UNIQUE(parent_id, child_id)
);

-- Approval Requests (HITL)
CREATE TABLE IF NOT EXISTS approval_requests (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL,
    workflow_id TEXT,
    approval_type TEXT NOT NULL,  -- e.g., "expense", "trade", "deployment"
    context TEXT NOT NULL,        -- JSON context
    requester_id TEXT NOT NULL,
    status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'expired')),
    approved_by TEXT,
    approval_reason TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    resolved_at TEXT,
    expires_at TEXT,
    FOREIGN KEY (task_id) REFERENCES tasks(id),
    FOREIGN KEY (requester_id) REFERENCES agents(id)
);

-- Lessons Learned (Failure Analysis)
CREATE TABLE IF NOT EXISTS lessons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id TEXT,
    failure_type TEXT NOT NULL,
    description TEXT NOT NULL,
    context TEXT DEFAULT '{}',      -- JSON context
    resolution TEXT,                -- JSON resolution details
    embedding_id TEXT,              -- Reference to Vectorize
    occurrence_count INTEGER DEFAULT 1,
    last_occurrence TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (task_id) REFERENCES tasks(id)
);

-- Audit Log
CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_agent_id TEXT,
    actor_type TEXT,                -- 'agent', 'system', 'user'
    action TEXT NOT NULL,
    target_type TEXT,               -- 'task', 'agent', 'budget', etc.
    target_id TEXT,
    details TEXT DEFAULT '{}',      -- JSON details
    ip_address TEXT,
    user_agent TEXT,
    timestamp TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (actor_agent_id) REFERENCES agents(id)
);

-- Sessions (D1 Sessions API bookmarks)
CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    bookmark TEXT,                  -- D1 session bookmark
    last_activity TEXT NOT NULL DEFAULT (datetime('now')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT
);

-- ===========================================
-- ANALYTICS TABLES
-- ===========================================

-- LLM Usage Tracking
CREATE TABLE IF NOT EXISTS llm_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    provider TEXT NOT NULL,         -- 'deepseek', 'kimi', 'minimax'
    model TEXT NOT NULL,
    prompt_tokens INTEGER NOT NULL,
    completion_tokens INTEGER NOT NULL,
    total_tokens INTEGER GENERATED ALWAYS AS (prompt_tokens + completion_tokens) STORED,
    cost_usd REAL NOT NULL,
    cached INTEGER DEFAULT 0,
    latency_ms INTEGER,
    agent_id TEXT,
    task_id TEXT,
    workflow_id TEXT,
    request_type TEXT,              -- 'classification', 'synthesis', 'chat', etc.
    timestamp TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (agent_id) REFERENCES agents(id),
    FOREIGN KEY (task_id) REFERENCES tasks(id)
);

-- Query Performance Logs
CREATE TABLE IF NOT EXISTS query_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    query_hash TEXT NOT NULL,
    rows_read INTEGER NOT NULL,
    rows_written INTEGER NOT NULL,
    duration_ms INTEGER NOT NULL,
    served_by TEXT,                 -- Region that served the query
    caller TEXT,                    -- Function/endpoint that made the query
    timestamp TEXT NOT NULL DEFAULT (datetime('now'))
);

-- System Metrics
CREATE TABLE IF NOT EXISTS metrics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    metric_name TEXT NOT NULL,
    metric_value REAL NOT NULL,
    dimensions TEXT DEFAULT '{}',   -- JSON dimensions (agent_id, department, etc.)
    timestamp TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Backup Log
CREATE TABLE IF NOT EXISTS backup_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    backup_type TEXT NOT NULL,      -- 'daily', 'weekly', 'monthly', 'restore'
    backup_key TEXT NOT NULL,
    status TEXT NOT NULL,           -- 'started', 'completed', 'failed'
    error_message TEXT,
    rows_affected INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- DLQ Log
CREATE TABLE IF NOT EXISTS dlq_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    message_id TEXT NOT NULL,
    original_queue TEXT NOT NULL,
    error_message TEXT NOT NULL,
    attempts INTEGER NOT NULL,
    first_attempt_at TEXT NOT NULL,
    last_attempt_at TEXT NOT NULL,
    triage_status TEXT DEFAULT 'pending',
    triage_workflow_id TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ===========================================
-- RESPONSE CACHES (for async operations)
-- ===========================================

CREATE TABLE IF NOT EXISTS llm_responses (
    request_id TEXT PRIMARY KEY,
    response TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS web_responses (
    request_id TEXT PRIMARY KEY,
    response TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ===========================================
-- MOLTWORKER TABLES (Dynamic Worker Deployment)
-- ===========================================

-- MoltWorker Templates (pre-built worker blueprints)
CREATE TABLE IF NOT EXISTS molt_templates (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    description TEXT,
    category TEXT NOT NULL CHECK (category IN ('agent', 'processor', 'gateway', 'cron', 'custom')),

    -- Template Source
    source_type TEXT NOT NULL CHECK (source_type IN ('inline', 'r2', 'git')),
    source_path TEXT NOT NULL,  -- R2 key, git URL, or inline code reference

    -- Configuration Schema
    config_schema TEXT DEFAULT '{}',  -- JSON schema for parameterization
    default_bindings TEXT DEFAULT '[]',  -- Default bindings template
    required_secrets TEXT DEFAULT '[]',  -- Required secrets array

    -- Metadata
    version TEXT NOT NULL DEFAULT '1.0.0',
    status TEXT DEFAULT 'active' CHECK (status IN ('active', 'deprecated', 'disabled')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- MoltWorker Registry (tracks deployed workers)
CREATE TABLE IF NOT EXISTS molt_workers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    template_id TEXT NOT NULL,
    namespace TEXT NOT NULL,  -- dispatch namespace
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
        'pending', 'deploying', 'active', 'updating', 'failed', 'deleted'
    )),
    version TEXT NOT NULL DEFAULT '1.0.0',
    script_hash TEXT,  -- SHA-256 of deployed code

    -- Configuration
    config TEXT DEFAULT '{}',  -- JSON worker config
    bindings TEXT DEFAULT '[]',  -- JSON array of bindings
    env_vars TEXT DEFAULT '{}',  -- JSON environment variables
    compatibility_date TEXT NOT NULL DEFAULT '2024-04-03',

    -- Relationships
    parent_agent_id TEXT,  -- Which agent spawned this
    department TEXT CHECK (department IN ('engineering', 'trading', 'research', NULL)),

    -- Metadata
    created_by TEXT NOT NULL,  -- 'athena-chief', 'api', etc.
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    deployed_at TEXT,
    last_health_check TEXT,

    FOREIGN KEY (parent_agent_id) REFERENCES agents(id),
    FOREIGN KEY (template_id) REFERENCES molt_templates(id)
);

-- MoltWorker Deployment History
CREATE TABLE IF NOT EXISTS molt_deployments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    worker_id TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('create', 'update', 'delete', 'rollback')),
    version_from TEXT,
    version_to TEXT,

    -- Deployment Details
    script_hash TEXT,
    deployment_response TEXT,  -- JSON response from CF API

    -- Status
    status TEXT NOT NULL CHECK (status IN ('pending', 'in_progress', 'success', 'failed', 'rolled_back')),
    error_message TEXT,

    -- Timing
    started_at TEXT NOT NULL DEFAULT (datetime('now')),
    completed_at TEXT,
    duration_ms INTEGER,

    -- Audit
    initiated_by TEXT NOT NULL,
    approved_by TEXT,

    FOREIGN KEY (worker_id) REFERENCES molt_workers(id)
);

-- MoltWorker Health Metrics
CREATE TABLE IF NOT EXISTS molt_health (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    worker_id TEXT NOT NULL,
    check_type TEXT NOT NULL,  -- 'heartbeat', 'request', 'error'
    status TEXT NOT NULL,
    latency_ms INTEGER,
    details TEXT,  -- JSON details
    timestamp TEXT NOT NULL DEFAULT (datetime('now')),

    FOREIGN KEY (worker_id) REFERENCES molt_workers(id)
);

-- Indexes for molt tables
CREATE INDEX IF NOT EXISTS idx_molt_workers_status ON molt_workers(status);
CREATE INDEX IF NOT EXISTS idx_molt_workers_namespace ON molt_workers(namespace);
CREATE INDEX IF NOT EXISTS idx_molt_workers_department ON molt_workers(department);
CREATE INDEX IF NOT EXISTS idx_molt_deployments_worker ON molt_deployments(worker_id);
CREATE INDEX IF NOT EXISTS idx_molt_health_worker ON molt_health(worker_id);
CREATE INDEX IF NOT EXISTS idx_molt_health_timestamp ON molt_health(timestamp);
