-- Local UI seed: one team with realistic part categories, parts, plates and jobs.
-- For a throwaway local database only. Usage:
--   psql "$DATABASE_URL" -v email="tester@autocam.test" -f scripts/dev-seed.sql
-- Re-running wipes and recreates the "Valor 6800 (local)" team.
\set ON_ERROR_STOP on
BEGIN;

DELETE FROM teams WHERE name = 'Valor 6800 (local)';

CREATE TEMP TABLE seed_ctx AS
SELECT u.id AS user_id FROM "user" u WHERE u.email = :'email';

WITH t AS (
  INSERT INTO teams (name, owner) SELECT 'Valor 6800 (local)', user_id FROM seed_ctx RETURNING id
)
SELECT id AS team_id INTO TEMP seed_team FROM t;

INSERT INTO team_members (team_id, user_id, admin) SELECT team_id, user_id, true FROM seed_team, seed_ctx;

INSERT INTO materials (name, team_id) SELECT m, team_id FROM seed_team, unnest(ARRAY['Aluminum 6061','Polycarbonate','Delrin']) m;
INSERT INTO machines (name, team_id, can_run_box_tubes, can_run_plates) SELECT 'Omio X8 router', team_id, false, true FROM seed_team;
INSERT INTO machines (name, team_id, can_run_box_tubes, can_run_plates) SELECT 'Haas mini mill', team_id, true, false FROM seed_team;
INSERT INTO tools (name, team_id, default_selected) SELECT t, team_id, t LIKE '1/8%' FROM seed_team, unnest(ARRAY['1/8 in single flute','1/4 in 3 flute','3/16 in chamfer']) t;
INSERT INTO team_keys (team_id, digest, name, scopes, is_fusion_server, last_activity)
SELECT team_id, repeat('a', 64), 'Shop Fusion server', ARRAY['jobs:read','jobs:process'], true, now() FROM seed_team;

-- Part categories
CREATE TEMP TABLE seed_pc (key text, id int);
WITH ins AS (
  INSERT INTO part_categories (material, thickness, team_id)
  SELECT v.material, v.thickness, team_id FROM seed_team,
  (VALUES ('Aluminum 6061', 0.125), ('Aluminum 6061', 0.25), ('Aluminum 6061', 0.1875), ('Polycarbonate', 0.25), ('Delrin', 0.5)) v(material, thickness)
  RETURNING id, material, thickness
)
INSERT INTO seed_pc SELECT material || ' ' || thickness, id FROM ins;

-- Parts: (category key, name, epic, ticket, qty)
CREATE TEMP TABLE seed_parts (cat text, name text, epic text, ticket text, qty int);
INSERT INTO seed_parts VALUES
 ('Aluminum 6061 0.125','Intake side plate L','Intake','INT-101',2),
 ('Aluminum 6061 0.125','Intake side plate R','Intake','INT-102',2),
 ('Aluminum 6061 0.125','Roller bearing block','Intake','INT-118',6),
 ('Aluminum 6061 0.125','Elevator gusset A','Elevator','ELV-204',8),
 ('Aluminum 6061 0.125','Elevator gusset B','Elevator','ELV-205',8),
 ('Aluminum 6061 0.125','Carriage face plate','Elevator','ELV-220',1),
 ('Aluminum 6061 0.125','Bumper mount bracket','Drivetrain','DT-031',4),
 ('Aluminum 6061 0.125','Battery tray','Drivetrain','DT-040',1),
 ('Aluminum 6061 0.25','Swerve module top plate','Drivetrain','DT-011',4),
 ('Aluminum 6061 0.25','Swerve module bottom plate','Drivetrain','DT-012',4),
 ('Aluminum 6061 0.25','Climber hook','Climber','CLB-301',2),
 ('Aluminum 6061 0.25','Climber winch plate','Climber','CLB-310',2),
 ('Aluminum 6061 0.25','Shooter hood side','Shooter','SHT-402',2),
 ('Aluminum 6061 0.1875','Arm pivot plate','Arm','ARM-501',2),
 ('Aluminum 6061 0.1875','Wrist bracket','Arm','ARM-512',2),
 ('Aluminum 6061 0.1875','Sensor mount','Electrical','ELE-610',3),
 ('Polycarbonate 0.25','Belly pan','Drivetrain','DT-050',1),
 ('Polycarbonate 0.25','Electronics cover','Electrical','ELE-620',1),
 ('Polycarbonate 0.25','Intake guard','Intake','INT-130',2),
 ('Delrin 0.5','Elevator bearing spacer','Elevator','ELV-240',12),
 ('Delrin 0.5','Shooter flywheel hub','Shooter','SHT-420',2);

CREATE TEMP TABLE seed_part_ids (name text, id int, cat_id int, qty int);
WITH ins AS (
  INSERT INTO parts (name, epic, ticket, quantity, original_quantity, category_id)
  SELECT p.name, p.epic, p.ticket, p.qty, p.qty, c.id FROM seed_parts p JOIN seed_pc c ON c.key = p.cat
  RETURNING id, name, category_id, quantity
)
INSERT INTO seed_part_ids SELECT name, id, category_id, quantity FROM ins;

-- Plates: (category key, name, width, length, true_depth)
CREATE TEMP TABLE seed_plates (cat text, name text, w float, l float, d float);
INSERT INTO seed_plates VALUES
 ('Aluminum 6061 0.125','Plate 1',24,24,0.13),
 ('Aluminum 6061 0.125','Plate 2',24,48,0.13),
 ('Aluminum 6061 0.125','Plate 3',12,24,0.13),
 ('Aluminum 6061 0.25','Plate 1',24,24,0.255),
 ('Aluminum 6061 0.25','Plate 2',24,24,0.255),
 ('Polycarbonate 0.25','Plate 1',24,48,0.25),
 ('Delrin 0.5','Plate 1',12,12,0.5);

CREATE TEMP TABLE seed_plate_ids (cat text, name text, id int, cat_id int);
WITH ins AS (
  INSERT INTO plates (name, width, length, true_depth, category_id)
  SELECT p.name, p.w, p.l, p.d, c.id FROM seed_plates p JOIN seed_pc c ON c.key = p.cat
  RETURNING id, name, category_id
)
INSERT INTO seed_plate_ids SELECT c.key, i.name, i.id, i.category_id FROM ins i JOIN seed_pc c ON c.id = i.category_id;

-- Assignments: (category key, plate, part, qty). Leaves some parts unassigned on purpose.
INSERT INTO parts_to_plates (category_id, plate_id, part_id, quantity)
SELECT pl.cat_id, pl.id, pa.id, a.qty FROM (VALUES
 ('Aluminum 6061 0.125','Plate 1','Intake side plate L',2),
 ('Aluminum 6061 0.125','Plate 1','Intake side plate R',2),
 ('Aluminum 6061 0.125','Plate 1','Roller bearing block',6),
 ('Aluminum 6061 0.125','Plate 2','Elevator gusset A',8),
 ('Aluminum 6061 0.125','Plate 2','Elevator gusset B',8),
 ('Aluminum 6061 0.125','Plate 2','Carriage face plate',1),
 ('Aluminum 6061 0.125','Plate 3','Bumper mount bracket',2),
 ('Aluminum 6061 0.25','Plate 1','Swerve module top plate',4),
 ('Aluminum 6061 0.25','Plate 2','Swerve module bottom plate',4),
 ('Aluminum 6061 0.25','Plate 2','Climber hook',2),
 ('Polycarbonate 0.25','Plate 1','Belly pan',1),
 ('Polycarbonate 0.25','Plate 1','Electronics cover',1),
 ('Delrin 0.5','Plate 1','Elevator bearing spacer',12)
) a(cat, plate, part, qty)
JOIN seed_plate_ids pl ON pl.cat = a.cat AND pl.name = a.plate
JOIN seed_part_ids pa ON pa.name = a.part AND pa.cat_id = pl.cat_id;

-- parts.quantity is what is left to place.
UPDATE parts p SET quantity = p.original_quantity - a.q FROM (SELECT part_id, sum(quantity) q FROM parts_to_plates GROUP BY part_id) a WHERE a.part_id = p.id AND p.quantity = p.original_quantity;

-- Jobs. States per plate:
--  Al .125 Plate 1: arranged + CAM done          Al .125 Plate 2: arranged, CAM running
--  Al .125 Plate 3: arrange queued                Al .25 Plate 1: arranged, no CAM
--  Al .25 Plate 2: arrange failed (excess parts)  Poly Plate 1: arranged + CAM done
--  Delrin Plate 1: nothing yet
CREATE FUNCTION pg_temp.seed_job(p_cat text, p_plate text, p_kind job_kind, p_claimed boolean, p_resp jsonb, p_age interval)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE j int; pid int; tid int;
BEGIN
  SELECT id INTO pid FROM seed_plate_ids WHERE cat = p_cat AND name = p_plate;
  SELECT team_id INTO tid FROM seed_team;
  INSERT INTO jobs (team_id, kind, created_at, claimed_by, payload, response)
  VALUES (tid, p_kind, now() - p_age, CASE WHEN p_claimed THEN repeat('a', 64) END, jsonb_build_object('plate_id', pid), p_resp)
  RETURNING id INTO j;
  INSERT INTO plate_jobs (job_id, plate_id) VALUES (j, pid);
END $$;

SELECT pg_temp.seed_job('Aluminum 6061 0.125','Plate 1','plate:arrange', true, '{"arrangement":{"version":1}}', '3 hours');
SELECT pg_temp.seed_job('Aluminum 6061 0.125','Plate 1','plate:cam', true, '{"review_required":true,"program_count":3,"total_machining_time":2140}', '2 hours');
SELECT pg_temp.seed_job('Aluminum 6061 0.125','Plate 2','plate:arrange', true, '{"arrangement":{"version":1}}', '90 minutes');
SELECT pg_temp.seed_job('Aluminum 6061 0.125','Plate 2','plate:cam', true, NULL, '20 minutes');
SELECT pg_temp.seed_job('Aluminum 6061 0.125','Plate 3','plate:arrange', false, NULL, '5 minutes');
SELECT pg_temp.seed_job('Aluminum 6061 0.25','Plate 1','plate:arrange', true, '{"arrangement":{"version":1}}', '1 day');
SELECT pg_temp.seed_job('Aluminum 6061 0.25','Plate 2','plate:arrange', true, '{"error":"2 parts did not fit on a 24 × 24 in plate.","excess_parts":[]}', '50 minutes');
SELECT pg_temp.seed_job('Polycarbonate 0.25','Plate 1','plate:arrange', true, '{"arrangement":{"version":1}}', '2 days');
SELECT pg_temp.seed_job('Polycarbonate 0.25','Plate 1','plate:cam', true, '{"review_required":true,"program_count":1,"total_machining_time":610}', '2 days');

-- Box tubes
INSERT INTO box_tubes (name, ticket, epic, quantity, team_id)
SELECT v.name, v.ticket, v.epic, v.qty, team_id FROM seed_team,
(VALUES ('Elevator stage 1 rail','ELV-260','Elevator',2), ('Elevator stage 2 rail','ELV-261','Elevator',2),
        ('Drivetrain frame rail long','DT-001','Drivetrain',2), ('Drivetrain frame rail short','DT-002','Drivetrain',2),
        ('Arm tube','ARM-520','Arm',1), ('Climber upright','CLB-330','Climber',2), ('Intake crossbar','INT-140','Intake',1)) v(name, ticket, epic, qty);

COMMIT;
SELECT 'seeded team ' || team_id FROM seed_team;

-- Mark the walkthrough finished so it doesn't cover the seeded workspace.
INSERT INTO tutorial_progress (user_id, step, completed_at)
SELECT id, 99, now() FROM "user" WHERE email = :'email'
ON CONFLICT (user_id) DO UPDATE SET completed_at = now();
