/**
 * Entry point: load settings, open the database (seeding demo data on first
 * run), and start the HTTP server.
 */
import fs from "node:fs";
import path from "node:path";
import { createApp } from "./app";
import { caimexFromEnv } from "./caimex";
import { createDb } from "./db/client";
import { isEmpty, refreshIfStale, resetAndSeed } from "./db/seed";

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

// Public demo: rebuild the sample shop when a new day starts, so predictions stay meaningful.
if (process.env.DEMO_DAILY_REFRESH !== "false") {
  const freshen = () =>
    refreshIfStale(dbHandle.db, new Date())
      .then((done) => done && console.log(JSON.stringify({ event: "demo_data_refreshed" })))
      .catch((e: Error) => console.error(JSON.stringify({ event: "demo_refresh_failed", message: e.message })));
  await freshen();
  setInterval(freshen, 60 * 60 * 1000).unref();
}

const llm = caimexFromEnv();
const app = createApp({
  dbHandle,
  llm,
  staticDir: path.resolve(process.cwd(), "dist/client"),
  // Public demo: set DEMO_RESET_CODE so only the team can reset the sample shop. Unset, anyone can (local runs).
  resetCode: process.env.DEMO_RESET_CODE?.trim() || undefined,
  // Temporary: set DEMO_ACCESS_CODE to keep the whole site to the team and invited judges. Unset, it is fully open.
  accessCode: process.env.DEMO_ACCESS_CODE?.trim() || undefined,
});
const port = Number(process.env.PORT ?? 3001);

const server = app.listen(port, () => {
  console.log(JSON.stringify({ event: "listening", port, database: dbHandle.kind, caimex: llm.configured ? "configured" : "offline fallback" }));
});

const shutdown = () => {
  server.close(() => void dbHandle.close().then(() => process.exit(0)));
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
