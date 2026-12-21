import AppError from "../utils/appError.js";
import config from "../config/config.js";

const verifySignature = (req, res, next) => {
  const signature = req.headers["fakepay-signature"];
  if (!signature) {
    throw new AppError("Missing signature header", 400);
  }

  const parts = signature.split(",");
  const values = Object.fromEntries(
    parts.map((part) => {
      const [key, value] = part.split("=");
      return [key, value];
    }),
  );
  const { t, v1 } = values;
  const timestamp = Number(t);
  const now = Math.floor(Date.now() / 1000);
  const fiveMinutes = 5 * 60;
  if (now - timestamp > fiveMinutes) {
    return next(
      new AppError("Webhook timestamp expired", 401, "SIGNATURE_EXPIRED"),
    );
  }
  const rawBody = req.body.toString("utf8");
  const signedPayload = `${t}.${rawBody}`;
  const expected = crypto
    .createHmac("sha256", config.webhookSecret)
    .update(signedPayload)
    .digest("hex");
  const expectedBuf = Buffer.from(expected, "hex");
  const receivedBuf = Buffer.from(v1, "hex");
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
  next();
};
export default verifySignature;
