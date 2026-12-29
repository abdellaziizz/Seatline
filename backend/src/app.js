import express from "express";
import config from "./config/config.js";
import { getPool } from "../src/config/db.js";
import * as Redis from "../src/config/redis.js";
import { httpLogger } from "./log.js";
import errorHandler from "./controllers/errorHandler.js";
import AppError from "./utils/appError.js";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import authRouter from "./routes/authRoute.js";
import eventRouter from "./routes/eventsRoute.js";
import holdRouter from "./routes/holdRoutes.js";
import orderRouter from "./routes/orderRoutes.js";
import webhookRouter from "./routes/webhookRoute.js";
import systemRouter from "./routes/systemRoute.js";
import { metricsMiddleware, metricsHandler } from "./metrics/metrics.js";
const app = express();
// Behind a reverse proxy, req.ip must be the CLIENT, not the proxy: the
// rate limiter keys anonymous requests by IP (decision 29). Off by default.
app.set("trust proxy", config.trustProxy);

app.use(httpLogger);
app.use(metricsMiddleware);
app.get("/metrics", metricsHandler);
app.use(
  "/api/webhooks",
  express.raw({ type: "application/json" }),
  webhookRouter,
);

app.use(express.json({ limit: "100kb" }));
app.use(helmet());
app.use(cookieParser());
app.get("/health", async (_req, res) => {
  const [postgres, redis] = await Promise.allSettled([
    getPool().query("SELECT 1"),

    Redis.getRedis().ping(),
  ]);
  const dbHealth = postgres.status === "fulfilled";
  const redisHealth = redis.status === "fulfilled" && redis.value === "PONG";
  const allHealthy = dbHealth && redisHealth;
  res.status(allHealthy ? 200 : 503).json({
    status: allHealthy ? "success" : "error",
    services: {
      postgres: dbHealth ? "ok" : "unreachable",
      redis: redisHealth ? "ok" : "unreachable",
    },
  });
});
app.use("/api/auth", authRouter);
app.use("/api/events", eventRouter);
app.use("/api/holds", holdRouter);
app.use("/api/orders", orderRouter);
app.use("/api/system", systemRouter);

app.all("/*splat", (req, res, next) => {
  next(
    new AppError(
      `Can't find ${req.originalUrl} on this server!`,
      404,
      "NOT_FOUND",
    ),
  );
});

app.use(errorHandler);

export default app;
