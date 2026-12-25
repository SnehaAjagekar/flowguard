-- Optional local development data. No login credentials; authentication is not implemented.
-- The sample monitor is inactive and never sends a network request.
BEGIN;

INSERT INTO users (name, email)
VALUES ('Demo Developer', 'demo@example.invalid')
ON CONFLICT (email) DO NOTHING;

INSERT INTO workspaces (slug, name, owner_id)
SELECT 'demo-workspace', 'Demo Workspace', id
FROM users WHERE email = 'demo@example.invalid'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO workspace_members (workspace_id, user_id, role)
SELECT w.id, u.id, 'owner'
FROM workspaces w JOIN users u ON w.owner_id = u.id
WHERE w.slug = 'demo-workspace' AND u.email = 'demo@example.invalid'
ON CONFLICT (workspace_id, user_id) DO NOTHING;

INSERT INTO monitors (workspace_id, name, url)
SELECT id, 'Example Health API', 'https://example.invalid/health'
FROM workspaces WHERE slug = 'demo-workspace'
ON CONFLICT (workspace_id, name) DO NOTHING;

COMMIT;
