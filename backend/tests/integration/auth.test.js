// Auth: register, login, and GET /api/auth/me (restores a session after a
// page refresh in the frontend). The user's name is returned; the password
// hash never is.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import resetDatabase from "../setup/resetDatabase.js";
import { startTestDatabase, stopTestDatabase } from "../setup/postgres.js";
import createTestToken from "../helpers/createTestToken.js";
import api from "../helpers/api.js";

let testDatabase;
let pool;

const PASSWORD = "Passw0rd!";
const register = (overrides = {}) =>
  api()
    .post("/api/auth/register")
    .send({
      email: "Mona@Example.com",
      name: "Mona Hassan",
      password: PASSWORD,
      confirmPassword: PASSWORD,
      ...overrides,
    });

beforeAll(async () => {
  testDatabase = await startTestDatabase();
  pool = testDatabase.pool;
});
afterAll(async () => {
  await stopTestDatabase(testDatabase);
});
beforeEach(async () => {
  await resetDatabase(pool);
});

describe("POST /api/auth/register", () => {
  it("201: returns the user with display_name and a token, never the hash", async () => {
    const res = await register();

    expect(res.status).toBe(201);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.data).toMatchObject({
      email: "mona@example.com", // lowercased by the schema
      display_name: "Mona Hassan",
      role: "customer",
    });
    expect(res.body.data.password_hash).toBeUndefined();
  });

  it("the same email twice: 409 CONFLICT", async () => {
    await register();
    const again = await register({ email: "mona@example.com" });

    expect(again.status).toBe(409);
    expect(again.body.code).toBe("CONFLICT");
  });

  it("validation errors come back as one string", async () => {
    const res = await register({ email: "nope", confirmPassword: "different" });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");
    expect(res.body.message).toContain("email:");
  });
});

describe("POST /api/auth/login", () => {
  it("200: returns display_name and a token, never the hash", async () => {
    await register();
    const res = await api()
      .post("/api/auth/login")
      .send({ email: "mona@example.com", password: PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.data.display_name).toBe("Mona Hassan");
    expect(res.body.data.password_hash).toBeUndefined();
  });

  it("wrong password: 401 INVALID_CREDENTIALS", async () => {
    await register();
    const res = await api()
      .post("/api/auth/login")
      .send({ email: "mona@example.com", password: "wrong-password" });

    expect(res.status).toBe(401);
    expect(res.body.code).toBe("INVALID_CREDENTIALS");
  });
});

describe("GET /api/auth/me", () => {
  it("with the token from register: 200 and the same user", async () => {
    const { body } = await register();
    const res = await api()
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${body.token}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      id: body.data.id,
      email: "mona@example.com",
      display_name: "Mona Hassan",
      role: "customer",
      created_at: body.data.created_at,
    });
  });

  it("no token: 401 UNAUTHENTICATED", async () => {
    const res = await api().get("/api/auth/me");

    expect(res.status).toBe(401);
    expect(res.body.code).toBe("UNAUTHENTICATED");
  });

  it("a token for a deleted user: 401 UNAUTHENTICATED", async () => {
    const token = createTestToken({ id: crypto.randomUUID() });
    const res = await api()
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(401);
    expect(res.body.code).toBe("UNAUTHENTICATED");
  });

  it("a tampered token: 401 TOKEN_INVALID", async () => {
    const res = await api()
      .get("/api/auth/me")
      .set("Authorization", "Bearer not.a.jwt");

    expect(res.status).toBe(401);
    expect(res.body.code).toBe("TOKEN_INVALID");
  });
});
