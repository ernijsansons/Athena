-- ===========================================
-- File: schemas/athena-fts.sql
-- Athena V2 Full-Text Search Indexes
-- ===========================================

-- Skills FTS for natural language search
CREATE VIRTUAL TABLE IF NOT EXISTS skills_fts USING fts5(
    name,
    description,
    triggers,
    content=skills,
    content_rowid=id
);

-- Keep FTS in sync with triggers
CREATE TRIGGER IF NOT EXISTS skills_ai AFTER INSERT ON skills BEGIN
    INSERT INTO skills_fts(rowid, name, description, triggers)
    VALUES (new.id, new.name, new.description, new.triggers);
END;

CREATE TRIGGER IF NOT EXISTS skills_ad AFTER DELETE ON skills BEGIN
    INSERT INTO skills_fts(skills_fts, rowid, name, description, triggers)
    VALUES ('delete', old.id, old.name, old.description, old.triggers);
END;

CREATE TRIGGER IF NOT EXISTS skills_au AFTER UPDATE ON skills BEGIN
    INSERT INTO skills_fts(skills_fts, rowid, name, description, triggers)
    VALUES ('delete', old.id, old.name, old.description, old.triggers);
    INSERT INTO skills_fts(rowid, name, description, triggers)
    VALUES (new.id, new.name, new.description, new.triggers);
END;

-- Tasks FTS for searching task descriptions
CREATE VIRTUAL TABLE IF NOT EXISTS tasks_fts USING fts5(
    description,
    content=tasks,
    content_rowid=rowid
);

-- Usage:
-- SELECT * FROM skills_fts WHERE skills_fts MATCH 'code review';
-- SELECT * FROM tasks_fts WHERE tasks_fts MATCH 'deploy production';
