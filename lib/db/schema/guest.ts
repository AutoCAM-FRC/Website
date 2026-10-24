import { pgTable,text,timestamp,integer,index } from 'drizzle-orm/pg-core';
import { user } from './auth';
export const DemoGuests=pgTable('demo_guests',{
 token_hash:text().primaryKey(), user_id:text().notNull().unique().references(()=>user.id,{onDelete:'cascade'}),
 ip_hash:text().notNull(), created_at:timestamp({withTimezone:true}).notNull(), expires_at:timestamp({withTimezone:true}).notNull(),
 live_verified_at:timestamp({withTimezone:true}),
},t=>[index('demo_guests_expiry_idx').on(t.expires_at)]);
export const DemoLimits=pgTable('demo_limits',{
 key:text().primaryKey(), count:integer().notNull().default(0), expires_at:timestamp({withTimezone:true}).notNull(),
});
