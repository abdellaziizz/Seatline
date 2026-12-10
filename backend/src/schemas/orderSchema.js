import { z } from "zod";
const orderSchema = z.object({
  body: z.object({
    holdId: z.uuid(),
    paymentMethod: z.enum(["fake_ok", "fake_declined"]),
  }),
  headers: z.object({
    "idempotency-key": z
      .string()
      .min(8, "Idempotency-Key must be at least 8 characters")
      .max(200, "Idempotency-Key must not exceed 200 characters"),
  }),
});
const orderIdSchema = z.object({ params: z.object({ id: z.uuid() }) });
export { orderSchema, orderIdSchema };
