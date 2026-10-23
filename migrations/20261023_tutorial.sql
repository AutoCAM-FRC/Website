CREATE TABLE IF NOT EXISTS tutorial_progress (
 user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
 step integer NOT NULL DEFAULT 0 CHECK (step BETWEEN 0 AND 9),
 completed_at timestamp,
 team_id integer REFERENCES teams(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS practice_workspaces (
 team_id integer PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
 owner text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 mode text NOT NULL CHECK (mode IN ('onboarding', 'demo')),
 category_id integer NOT NULL,
 part_id integer NOT NULL,
 plate_id integer NOT NULL,
 created_at timestamp NOT NULL DEFAULT now(),
 UNIQUE(owner, mode)
);
