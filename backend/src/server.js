import app from "./app.js";
import config from "../src/config/config.js";
import { logger } from "./log.js";
import { closePool } from "./config/db.js";
import Redisclient from "./config/redis.js";
import holdSweeper from "./jobs/holdSweeper.js";
const server = app.listen(config.port, config.host, () => {
  console.log(`app is listen on ${config.port}`);
});
holdSweeper.startSweeper(config.sweepIntervalMs);
const shutdown = (signal, code = 0) => {
  logger.info({ signal }, "Shutting down");
  // Stop background work first, so no sweep starts on a closing pool.
  holdSweeper.stopSweeper();
  server.close(async () => {
    await closePool().catch(() => {});
    await Redisclient.quit().catch(() => {});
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
