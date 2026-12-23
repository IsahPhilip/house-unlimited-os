import { config } from "dotenv";

config({ path: "../../.env" });
import { sql } from "drizzle-orm";
import { createDatabase } from "./client.js";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is missing");
}

const { db, pool } = createDatabase(connectionString);

try {
  const result = await db.execute(
    sql`SELECT NOW() AS connected_at`
  );

  console.log("Database connected successfully!");
  console.log(result.rows);
} finally {
  await pool.end();
}