import { drizzle } from "drizzle-orm/node-postgres";
import schema from "./schema";

const db = drizzle({
  connection: {
    connectionString: process.env.DATABASE_URL!,
    // Without these, a request that needs the database waits forever while the
    // database is unreachable, so signed-in pages spin instead of failing.
    connectionTimeoutMillis: 10_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
  },
  schema,
});

// A pooled connection that drops while idle (the database restarts or its host
// goes away) is reported here; without a listener it would crash the server.
db.$client.on("error", (err) => {
  console.error("Database connection lost:", err.message);
});

export type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export default db;
