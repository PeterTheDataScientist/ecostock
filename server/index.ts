/**
 * Entry point: load settings, open the database (seeding demo data on first
 * run), and start the HTTP server.
 */
import fs from "node:fs";
import path from "node:path";
import { createApp } from "./app";
import { caimexFromEnv } from "./caimex";
import { createDb } from "./db/client";
import { isEmpty, resetAndSeed } from "./db/seed";

if (fs.existsSync(".env")) {
  try {
    process.loadEnvFile(".env");
  } catch {
    console.warn(JSON.stringify({ event: "env_file_not_loaded" }));
  }
}

const dbHandle = await createDb({ url: process.env.DATABASE_URL?.trim() || undefined });
if (await isEmpty(dbHandle.db)) {
  await resetAndSeed(dbHandle.db, new Date());
  console.log(JSON.stringify({ event: "seeded_demo_data" }));
}

const llm = caimexFromEnv();
const app = createApp({ dbHandle, llm, staticDir: path.resolve(process.cwd(), "dist/client") });
const port = Number(process.env.PORT ?? 3001);

const server = app.listen(port, () => {
  console.log(JSON.stringify({ event: "listening", port, database: dbHandle.kind, caimex: llm.configured ? "configured" : "offline fallback" }));
});

const shutdown = () => {
  server.close(() => void dbHandle.close().then(() => process.exit(0)));
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
