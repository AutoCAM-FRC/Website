import { integer, pgTable, text, timestamp, unique } from 'drizzle-orm/pg-core';
import { user } from './auth';
import { Teams } from './core';
export const TutorialProgress = pgTable('tutorial_progress', {
  user_id: text().primaryKey().references(() => user.id, { onDelete: 'cascade' }),
  step: integer().notNull().default(0),
  completed_at: timestamp(),
  team_id: integer().references(() => Teams.id, { onDelete: 'set null' }),
});
export const PracticeWorkspaces = pgTable('practice_workspaces', {
  team_id: integer().primaryKey().references(() => Teams.id, { onDelete: 'cascade' }),
  owner: text().notNull().references(() => user.id, { onDelete: 'cascade' }),
  mode: text().notNull(),
  category_id: integer().notNull(),
  part_id: integer().notNull(),
  plate_id: integer().notNull(),
  created_at: timestamp().notNull().defaultNow(),
}, t => [unique().on(t.owner, t.mode)]);
