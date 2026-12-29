import dotenv from "dotenv";
import path from "node:path";
import z from "zod";

// The test setup (backend/tests/vitest.setup.js) sets NODE_ENV=test and the
if (process.env.NODE_ENV !== "test") {
  dotenv.config({
    path: path.resolve(import.meta.dirname, "../../../.env"),
    quiet: true,
  });
}
const envschema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]),
  PORT: z.coerce.number().int().positive(),
  JWT_SECRET: z
    .string()
    .min(32, "JWT_SECRET must be at least 32 characters long"),
  JWT_EXPIRES_IN: z.string().min(1).default("1h"),
  WEBHOOK_SECRET: z.string().length(64, "WEBHOOK_SECRET must be 64 characters"),
  PAYMENT_WINDOW_SECONDS: z.coerce.number().int().positive().default(600),
  // Where the fake provider sends its webhooks (dev only)
  APP_URL: z.url().default("http://127.0.0.1:3000"),
  // How often the expiry sweeper runs (env values are strings -> coerce)
  // Event cache (Day 9): TTL = base + random(0..jitter) seconds
  EVENT_CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(60),
  CACHE_JITTER_SECONDS: z.coerce.number().int().min(0).default(15),
  // Rate limit for /holds (Day 10): HOLD_RATE_LIMIT requests per window
  HOLD_RATE_LIMIT: z.coerce.number().int().positive().default(10),
  HOLD_RATE_WINDOW_SECONDS: z.coerce.number().int().positive().default(60),
  // Protects GET /metrics when set (Bearer token). Empty = open (dev).
  METRICS_TOKEN: z.string().optional(),
  SWEEP_INTERVAL_MS: z.coerce.number().int().positive().default(30000),
  // PostgreSQL
  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().positive(),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string().min(1),
  DB_NAME: z.string().min(1),

  //Redis
  REDIS_HOST: z.string().min(1),
  REDIS_PORT: z.coerce.number().int().positive(),
  REDIS_PASSWORD: z.string().optional(),
});
const parsedEnv = envschema.safeParse(process.env);
if (!parsedEnv.success) {
  console.error("Invalid environment variables:");
  for (const issue of parsedEnv.error.issues) {
    console.error(`- ${issue.path.join(".")}: ${issue.message}`);
  }
  process.exit(1);
}

export default {
  nodeEnv: parsedEnv.data.NODE_ENV,
  port: parsedEnv.data.PORT || 3000,
  host: "127.0.0.1",
  env: parsedEnv.data.NODE_ENV,
  jwtSecret: parsedEnv.data.JWT_SECRET,
  jwtExpiresIn: parsedEnv.data.JWT_EXPIRES_IN,
  logLevel:
    process.env.LOG_LEVEL ||
    (process.env.NODE_ENV === "test" ? "silent" : "info"),
  webhookSecret: parsedEnv.data.WEBHOOK_SECRET,
  paymentWindowSeconds: parsedEnv.data.PAYMENT_WINDOW_SECONDS,
  appUrl: parsedEnv.data.APP_URL,
  sweepIntervalMs: parsedEnv.data.SWEEP_INTERVAL_MS,
  metricsToken: parsedEnv.data.METRICS_TOKEN || undefined,
  rateLimit: {
    holds: {
      limit: parsedEnv.data.HOLD_RATE_LIMIT,
      windowSeconds: parsedEnv.data.HOLD_RATE_WINDOW_SECONDS,
    },
  },
  cache: {
    eventTtlSeconds: parsedEnv.data.EVENT_CACHE_TTL_SECONDS,
    jitterSeconds: parsedEnv.data.CACHE_JITTER_SECONDS,
  },
  db: {
    host: parsedEnv.data.DB_HOST,
    port: parsedEnv.data.DB_PORT,
    user: parsedEnv.data.DB_USER,
    password: parsedEnv.data.DB_PASSWORD,
    name: parsedEnv.data.DB_NAME,
  },

  redis: {
    host: parsedEnv.data.REDIS_HOST,
    port: parsedEnv.data.REDIS_PORT,
    password: parsedEnv.data.REDIS_PASSWORD || undefined,
  },
};
