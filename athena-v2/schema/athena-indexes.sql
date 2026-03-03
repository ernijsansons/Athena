-- ===========================================
-- File: schemas/athena-indexes.sql
-- Athena V2 Index Definitions
-- ===========================================

-- ===========================================
-- AGENTS INDEXES
-- ===========================================

CREATE INDEX IF NOT EXISTS idx_agents_type ON agents(agent_type);
CREATE INDEX IF NOT EXISTS idx_agents_status ON agents(status);
CREATE INDEX IF NOT EXISTS idx_agents_parent ON agents(parent_agent_id);
CREATE INDEX IF NOT EXISTS idx_agents_department ON agents(department);
CREATE INDEX IF NOT EXISTS idx_agents_heartbeat ON agents(last_heartbeat DESC);

-- ===========================================
-- SKILLS INDEXES
-- ===========================================

CREATE INDEX IF NOT EXISTS idx_skills_category ON skills(category);
CREATE INDEX IF NOT EXISTS idx_skills_status ON skills(status);
CREATE INDEX IF NOT EXISTS idx_skills_skill_id ON skills(skill_id);

-- ===========================================
-- TASKS INDEXES (Critical for dashboard performance)
-- ===========================================

-- Primary dashboard query: tasks by status
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);

-- Dashboard: tasks by worker with status filter
CREATE INDEX IF NOT EXISTS idx_tasks_worker_status ON tasks(assigned_worker_id, status);

-- Dashboard: tasks sorted by creation (pagination)
CREATE INDEX IF NOT EXISTS idx_tasks_created_desc ON tasks(created_at DESC);

-- Dashboard: tasks by priority and creation (default sort)
CREATE INDEX IF NOT EXISTS idx_tasks_priority_created ON tasks(priority DESC, created_at DESC);

-- Composite: status + time range (common filter)
CREATE INDEX IF NOT EXISTS idx_tasks_status_created ON tasks(status, created_at DESC);

-- Department filtering
CREATE INDEX IF NOT EXISTS idx_tasks_department_status ON tasks(department, status);

-- Parent task lookup (for subtask queries)
CREATE INDEX IF NOT EXISTS idx_tasks_parent ON tasks(parent_task_id);

-- ===========================================
-- WORKER_HIERARCHY INDEXES
-- ===========================================

CREATE INDEX IF NOT EXISTS idx_hierarchy_parent ON worker_hierarchy(parent_id);
CREATE INDEX IF NOT EXISTS idx_hierarchy_child ON worker_hierarchy(child_id);
CREATE INDEX IF NOT EXISTS idx_hierarchy_department ON worker_hierarchy(department);
CREATE INDEX IF NOT EXISTS idx_hierarchy_status ON worker_hierarchy(status);

-- ===========================================
-- APPROVAL_REQUESTS INDEXES
-- ===========================================

CREATE INDEX IF NOT EXISTS idx_approval_task ON approval_requests(task_id);
CREATE INDEX IF NOT EXISTS idx_approval_status ON approval_requests(status);
CREATE INDEX IF NOT EXISTS idx_approval_created ON approval_requests(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_approval_expires ON approval_requests(expires_at);

-- ===========================================
-- LESSONS INDEXES
-- ===========================================

CREATE INDEX IF NOT EXISTS idx_lessons_type ON lessons(failure_type);
CREATE INDEX IF NOT EXISTS idx_lessons_task ON lessons(task_id);
CREATE INDEX IF NOT EXISTS idx_lessons_created ON lessons(created_at DESC);

-- ===========================================
-- AUDIT_LOG INDEXES
-- ===========================================

CREATE INDEX IF NOT EXISTS idx_audit_actor_time ON audit_log(actor_agent_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_action_time ON audit_log(action, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_target ON audit_log(target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_audit_timestamp ON audit_log(timestamp DESC);

-- ===========================================
-- LLM_USAGE INDEXES
-- ===========================================

CREATE INDEX IF NOT EXISTS idx_llm_provider_time ON llm_usage(provider, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_llm_agent_time ON llm_usage(agent_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_llm_task ON llm_usage(task_id);
CREATE INDEX IF NOT EXISTS idx_llm_date ON llm_usage(DATE(timestamp));

-- ===========================================
-- QUERY_LOGS INDEXES
-- ===========================================

CREATE INDEX IF NOT EXISTS idx_query_hash ON query_logs(query_hash);
CREATE INDEX IF NOT EXISTS idx_query_timestamp ON query_logs(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_query_caller ON query_logs(caller);

-- ===========================================
-- METRICS INDEXES
-- ===========================================

CREATE INDEX IF NOT EXISTS idx_metrics_name_time ON metrics(metric_name, timestamp DESC);

-- ===========================================
-- BACKUP_LOG INDEXES
-- ===========================================

CREATE INDEX IF NOT EXISTS idx_backup_type_date ON backup_log(backup_type, created_at DESC);

-- ===========================================
-- DLQ_LOG INDEXES
-- ===========================================

CREATE INDEX IF NOT EXISTS idx_dlq_queue ON dlq_log(original_queue);
CREATE INDEX IF NOT EXISTS idx_dlq_status ON dlq_log(triage_status);
CREATE INDEX IF NOT EXISTS idx_dlq_created ON dlq_log(created_at DESC);

-- ===========================================
-- RESPONSE CACHE INDEXES
-- ===========================================

CREATE INDEX IF NOT EXISTS idx_llm_response_created ON llm_responses(created_at);
CREATE INDEX IF NOT EXISTS idx_web_response_created ON web_responses(created_at);
