-- The largest sheet each machine takes, in inches. Both nullable: no limit.
-- The nest's default sheet for a material is the largest every machine that
-- cuts it takes, and a sheet can't be sent to a machine it doesn't fit.
ALTER TABLE machines ADD COLUMN IF NOT EXISTS max_sheet_width double precision;
ALTER TABLE machines ADD COLUMN IF NOT EXISTS max_sheet_length double precision;
