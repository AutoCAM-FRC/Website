-- Shared nest page: sheets are plates, saved and shown live to everyone.
-- Additive only (two nullable columns), so a build without this code keeps
-- working on the shared database.
--   part_categories.nest: the nest page's settings for a material (defaults,
--     held-back parts, stack order) and counters for edits and live updates.
--   plates.nest: set on plates that are nest sheets (settings, pinned parts,
--     the shared finished layout, and once sent to CAM, the locked layout).
ALTER TABLE part_categories ADD COLUMN IF NOT EXISTS nest jsonb;
ALTER TABLE plates ADD COLUMN IF NOT EXISTS nest jsonb;
