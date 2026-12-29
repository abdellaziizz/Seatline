import { get, request } from "./client.js";

// POST /api/auth/login -> { data: user, token }
export const login = async ({ email, password }) => {
  const { body } = await request("/api/auth/login", {
    method: "POST",
    body: { email, password },
  });
  return { user: body.data, token: body.token };
};

// POST /api/auth/register -> 201 { data: user, token }
export const register = async ({ email, name, password, confirmPassword }) => {
  const { body } = await request("/api/auth/register", {
    method: "POST",
    body: { email, name, password, confirmPassword },
  });
  return { user: body.data, token: body.token };
};

// GET /api/auth/me -> the signed-in user (restores a session after a refresh)
export const fetchMe = () => get("/api/auth/me");
