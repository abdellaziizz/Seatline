import AppError from "../utils/appError.js";
import crypto from "crypto";
const requireIdempotencyKey = (req, res, next) => {
  const key = req.get("Idempotency-Key")?.trim();

  //1.check if it exist or not
  if (!key) {
    return next(
      new AppError(
        "Idempotency-Key header is required",
        400,
        "IDEMPOTENCY_KEY_MISSING",
      ),
    );
  }

  //now my controller can access the idempotencyKey
  req.idempotencyKey = key;
  return next();
};
const canonicalization = (value) => {
  if (Array.isArray(value)) {
    return value.map(canonicalization);
  } else if (value !== null && typeof value === "object") {
    return Object.keys(value)
      .sort()
      .reduce((sorted, key) => {
        sorted[key] = canonicalization(value[key]);
        return sorted;
      }, {});
  }
  return value; // strings, numbers, booleans, null
};
const requestHash = (req) => {
  const payload = JSON.stringify([
    req.method,
    `${req.baseUrl}${req.path}`,
    canonicalization(req.body ?? {}),
  ]);
  return crypto.createHash("sha256").update(payload).digest("hex");
};
export { requireIdempotencyKey, requestHash };
