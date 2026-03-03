-- ===========================================
-- File: schemas/athena-seed.sql
-- Athena V2 Initial Seed Data
-- ===========================================

-- Departments
INSERT OR IGNORE INTO departments (id, name, description, max_workers, status)
VALUES
    ('dept-engineering', 'Engineering', 'Software development and DevOps', 500, 'active'),
    ('dept-trading', 'Trading', 'Market analysis and trade execution', 100, 'active'),
    ('dept-research', 'Research', 'Information gathering and analysis', 500, 'active');

-- Initial Budgets
INSERT OR IGNORE INTO budgets (department, allocated, spent, period_start, period_end)
VALUES
    ('engineering', 100.00, 0.00, date('now', 'start of month'), date('now', 'start of month', '+1 month')),
    ('trading', 50.00, 0.00, date('now', 'start of month'), date('now', 'start of month', '+1 month')),
    ('research', 100.00, 0.00, date('now', 'start of month'), date('now', 'start of month', '+1 month')),
    ('global', 500.00, 0.00, date('now', 'start of month'), date('now', 'start of month', '+1 month'));

-- Master Agent
INSERT OR IGNORE INTO agents (id, name, agent_type, status, department, capabilities)
VALUES (
    'athena-chief',
    'Athena Chief',
    'master',
    'active',
    NULL,
    '["delegation", "budget_management", "worker_spawning", "reporting"]'
);

-- Department Manager Agents
INSERT OR IGNORE INTO agents (id, name, agent_type, status, department, parent_agent_id, capabilities)
VALUES
    ('dept-mgr-engineering', 'Engineering Manager', 'department', 'active', 'engineering', 'athena-chief', '["task_decomposition", "code_review", "deployment"]'),
    ('dept-mgr-trading', 'Trading Manager', 'department', 'active', 'trading', 'athena-chief', '["market_analysis", "risk_assessment", "order_execution"]'),
    ('dept-mgr-research', 'Research Manager', 'department', 'active', 'research', 'athena-chief', '["web_search", "document_analysis", "summarization"]');

-- Sample Skills
INSERT OR IGNORE INTO skills (skill_id, name, description, category, triggers, status)
VALUES
    ('code_review', 'Code Review', 'Review code for quality, security, and best practices', 'engineering', '["review code", "check code", "code review"]', 'ready'),
    ('debugging', 'Debugging', 'Identify and fix bugs in code', 'engineering', '["debug", "fix bug", "find error"]', 'ready'),
    ('market_analysis', 'Market Analysis', 'Analyze market trends and conditions', 'trading', '["analyze market", "market trends", "stock analysis"]', 'ready'),
    ('web_search', 'Web Search', 'Search the web for information', 'research', '["search web", "find information", "research"]', 'ready'),
    ('summarization', 'Summarization', 'Summarize documents and content', 'research', '["summarize", "summary", "tldr"]', 'ready');
