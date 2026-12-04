/**
 * Entry point: load settings, open the database (seeding demo data on first
 * run), and start the HTTP server.
 */
import fs from "node:fs";
import path from "node:path";
import { createApp } from "./app";
import { sessionSecretFromEnv } from "./auth";
import { caimexFromEnv } from "./caimex";
import { createDb } from "./db/client";
import { isEmpty, refreshIfStale, resetAndSeed, topUpToday } from "./db/seed";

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

// Public demo: rebuild the sample shop when a new day starts, so predictions stay meaningful,
// and keep it trading: each hour that has passed since opening gets its sample sales.
if (process.env.DEMO_DAILY_REFRESH !== "false") {
  const freshen = async () => {
    try {
      const now = new Date();
      if (await refreshIfStale(dbHandle.db, now)) console.log(JSON.stringify({ event: "demo_data_refreshed" }));
      const added = await topUpToday(dbHandle.db, now);
      if (added > 0) console.log(JSON.stringify({ event: "demo_sales_added", lines: added }));
    } catch (e) {
      console.error(JSON.stringify({ event: "demo_refresh_failed", message: (e as Error).message }));
    }
  };
  await freshen();
  // Run just after the top of each hour, when an hour slot has just finished.
  const msToNextHour = 3_600_000 - (Date.now() % 3_600_000) + 5_000;
  setTimeout(() => {
    void freshen();
    setInterval(() => void freshen(), 3_600_000).unref();
  }, msToNextHour).unref();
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
  // Sign in for the demo shop. Set SESSION_SECRET in production so sessions survive a restart.
  auth: { secret: sessionSecretFromEnv(), secureCookies: process.env.NODE_ENV === "production" },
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
