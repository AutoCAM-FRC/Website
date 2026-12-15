-- Recently deleted sheets: a nest sheet whose CAM was downloaded can be
-- deleted once it's cut. Its parts count as made; a part with nothing left to
-- make is deleted too. Each deletion is kept here for the Jira connector
-- (GET /api/deleted-plates), which moves finished tickets along.
-- Additive only (a new table), so a build without this code keeps working on
-- the shared database.
CREATE TABLE IF NOT EXISTS deleted_plates (
  id integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  team_id integer NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  deleted_at timestamp NOT NULL DEFAULT now(),
  deleted_by text REFERENCES "user"(id) ON DELETE SET NULL,
  plate_id integer NOT NULL,
  name text NOT NULL,
  width double precision NOT NULL,
  length double precision NOT NULL,
  true_depth double precision NOT NULL,
  category_id integer NOT NULL,
  material text NOT NULL,
  thickness double precision NOT NULL,
  cam_job_id integer,
  parts jsonb NOT NULL,
  tickets jsonb NOT NULL,
  -- To restore the sheet: its nest settings and locked layout, its jobs
  -- (kept, not deleted) and the part shapes to draw it with.
  nest jsonb,
  job_ids jsonb,
  outlines jsonb,
  restored_at timestamp,
  restored_by text REFERENCES "user"(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS deleted_plates_team_id_idx ON deleted_plates (team_id, id);
