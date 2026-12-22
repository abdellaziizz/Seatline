import crypto from "node:crypto";
import AppError from "../utils/appError.js";
import { signPayload } from "../service/fakeProvider.js";

const TOLERANCE_SECONDS = 5 * 60;

// Header format: "Fakepay-Signature: t=<unix seconds>,v1=<hex hmac>"
// req.body is a Buffer here (express.raw in app.js): we must verify the EXACT
// bytes that were signed, so the JSON is parsed only AFTER the check passes.
const verifySignature = (req, res, next) => {
  const header = req.headers["fakepay-signature"];
  if (!header) {
    return next(
      new AppError("Missing signature header", 400, "SIGNATURE_MISSING"),
    );
  }

  const values = Object.fromEntries(
    header.split(",").map((part) => {
      const [key, ...rest] = part.trim().split("=");
      return [key, rest.join("=")];
    }),
  );
  const { t, v1 } = values;
  const timestamp = Number(t);
  if (!t || !v1 || !Number.isInteger(timestamp)) {
    return next(
      new AppError("Malformed signature header", 400, "SIGNATURE_MALFORMED"),
    );
  }

  // Replay protection: too old OR too far in the future.
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - timestamp) > TOLERANCE_SECONDS) {
    return next(
      new AppError("Webhook timestamp expired", 401, "SIGNATURE_EXPIRED"),
    );
  }

  if (!Buffer.isBuffer(req.body)) {
    return next(new AppError("Expected a JSON body", 400, "INVALID_BODY"));
  }
  const rawBody = req.body.toString("utf8");
  const expectedBuf = Buffer.from(signPayload(t, rawBody), "hex");
  const receivedBuf = Buffer.from(v1, "hex");
  // timingSafeEqual throws if the lengths differ -> check the length first.
  if (
    expectedBuf.length !== receivedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, receivedBuf)
  ) {
    return next(new AppError("Invalid signature", 401, "SIGNATURE_INVALID"));
  }

  try {
    req.webhookEvent = JSON.parse(rawBody);
  } catch {
    return next(new AppError("Invalid JSON", 400, "INVALID_JSON"));
  }
  return next();
};

export default verifySignature;
