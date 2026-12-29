import app from "./app.js";
import config from "../src/config/config.js";
import { logger } from "./log.js";
import { closePool } from "./config/db.js";
import * as Redis from "./config/redis.js";
import holdSweeper from "./jobs/holdSweeper.js";
const server = app.listen(config.port, config.host, () => {
  console.log(`app is listen on ${config.host}:${config.port}`);
});
if (config.fakeProviderEnabled && config.nodeEnv === "production") {
  logger.warn(
    "FAKE_PROVIDER_ENABLED: the fake payment provider is on. Demo only: every order is 'paid' without real money.",
  );
}
holdSweeper.startSweeper(config.sweepIntervalMs);
// Start connecting to Redis now, so the first requests find it ready.
// (If Redis is down the app still works: the cache fails open.)
Redis.getRedis();
const shutdown = (signal, code = 0) => {
  logger.info({ signal }, "Shutting down");
  // Stop background work first, so no sweep starts on a closing pool.
  holdSweeper.stopSweeper();
  server.close(async () => {
    await closePool().catch(() => {});
    await Redis.closeRedis().catch(() => {});
    logger.info("All connections closed");
    process.exit(code);
  });
};
process.on("SIGTERM", () => {
  shutdown("SIGTERM");
});
process.on("SIGINT", () => {
  shutdown("SIGINT");
});
process.on("unhandledRejection", (err) => {
  logger.fatal({ err }, "unhandledRejection");
  shutdown("unhandledRejection", 1);
});
process.on("uncaughtException", (err) => {
  logger.fatal({ err }, "uncaughtException");
  shutdown("uncaughtException", 1);
});
