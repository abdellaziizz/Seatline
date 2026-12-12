import { randomUUID } from "crypto";
import AppError from "../utils/appError.js";
//Generates a unique reference for the simulated payment.
const fakePayment = ({ amountMinor, currency, method }) => {
  if (amountMinor <= 0) {
    throw new AppError("Invalid amount", 400);
  }
  if (!currency || !method) {
    throw new AppError("Invalid currency or method", 400);
  }
  if (method === "fake_ok") {
    return {
      status: "succeeded",
      providerRef: `fake_${randomUUID()}`,
    };
  }
  if (method === "fake_declined") {
    return {
      status: "failed",
      providerRef: `fake_${randomUUID()}`,
    };
  }
  throw new Error("Unsupported payment method");
};
export default fakePayment;
