import { get, request } from "./client.js";

export const orderKeys = {
  detail: (id) => ["orders", "detail", id],
};

// 202 { order } (new, pending) or 200 + Idempotent-Replayed: true (same key
// and same body sent before). The SAME key with a DIFFERENT body -> 422.
export const checkout = async ({ holdId, paymentMethod, idempotencyKey }) => {
  const response = await request("/api/orders", {
    method: "POST",
    headers: { "Idempotency-Key": idempotencyKey },
    body: { holdId, paymentMethod },
  });
  return {
    order: response.data.order,
    replayed: response.headers.get("Idempotent-Replayed") === "true",
  };
};

export const getOrder = async (id) =>
  (await get(`/api/orders/${encodeURIComponent(id)}`)).order;

export const ORDERS_PAGE_SIZE = 10;
export const orderListKey = (page) => ["orders", "list", page];

// { orders, pagination } newest first, each with event, items and tickets.
export const listOrders = ({ page = 1, limit = ORDERS_PAGE_SIZE } = {}) =>
  get(`/api/orders?page=${page}&limit=${limit}`);
