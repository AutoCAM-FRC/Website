-- What to do with a part's holes and inside corners the tools can't cut as
-- drawn: drill a hole with a chosen drill or leave it for hand drilling; keep
-- a corner's cutter radius, relief-drill it or dogbone it. Keyed by size
-- (lib/machining/choices.ts). Nullable: no choices yet.
ALTER TABLE parts ADD COLUMN IF NOT EXISTS machining jsonb;
