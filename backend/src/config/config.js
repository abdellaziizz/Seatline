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
// An empty value in .env (HOST=) means "use the default", like a missing one.
const optional = (schema) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema);

const envschema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]),
  PORT: z.coerce.number().int().positive(),
  // Interface to listen on. 127.0.0.1 = this machine only (safe default);
  // 0.0.0.0 inside a container so the reverse proxy can reach the API.
  HOST: optional(z.string().min(1).default("127.0.0.1")),
  // Express "trust proxy" (decision 29): how many reverse proxies sit in
  // front of the API, e.g. 1 for Caddy. Unset = none: req.ip is the socket
  // address. "true" is refused: it would trust any X-Forwarded-For a client
  // sends, so anyone could fake their IP and get a fresh rate-limit budget.
  TRUST_PROXY: optional(
    z
      .string()
      .optional()
      .refine((v) => v !== "true", {
        message: "TRUST_PROXY: use a hop count such as 1, not true",
      }),
  ),
  // DEMO ONLY: the fake payment provider posts its signed webhook to APP_URL.
  // Default: on in development, off otherwise (a real provider sends its own).
  FAKE_PROVIDER_ENABLED: optional(z.enum(["true", "false"]).optional()),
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

// "1" -> 1 (hop count); "loopback", "10.0.0.0/8, 127.0.0.1"... -> as is.
export const parseTrustProxy = (value) => {
  if (value === undefined || value === "" || value === "false") return false;
  return /^\d+$/.test(value) ? Number(value) : value;
};

const env = parsedEnv.data;
export default {
  nodeEnv: env.NODE_ENV,
  port: env.PORT || 3000,
  host: env.HOST,
  trustProxy: parseTrustProxy(env.TRUST_PROXY),
  fakeProviderEnabled: env.FAKE_PROVIDER_ENABLED
    ? env.FAKE_PROVIDER_ENABLED === "true"
    : env.NODE_ENV === "development",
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
