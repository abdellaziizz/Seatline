import { describe, expect, it } from "vitest";
import { validateRegister, validateSignIn } from "./validation.js";
import { safeReturnPath } from "./redirect.js";

describe("validateSignIn (loginSchema: email, password 1..72)", () => {
  it("accepts any non-empty password (no minimum at sign in)", () => {
    expect(validateSignIn({ email: "a@b.co", password: "x" })).toEqual({});
  });
  it("rejects a bad email and an empty password", () => {
    const errors = validateSignIn({
      email: "elena.vance@seatline",
      password: "",
    });
    expect(Object.keys(errors).sort()).toEqual(["email", "password"]);
  });
});

describe("validateRegister (registerSchema)", () => {
  const ok = {
    name: "Mona",
    email: "mona@example.com",
    password: "12345678",
    confirmPassword: "12345678",
  };
  it("valid input -> no errors", () => {
    expect(validateRegister(ok)).toEqual({});
  });
  it("name is trimmed and required, at most 100", () => {
    expect(validateRegister({ ...ok, name: "   " }).name).toBeDefined();
    expect(
      validateRegister({ ...ok, name: "x".repeat(101) }).name,
    ).toBeDefined();
  });
  it("password 8..72 and must match", () => {
    expect(
      validateRegister({
        ...ok,
        password: "1234567",
        confirmPassword: "1234567",
      }).password,
    ).toBeDefined();
    expect(
      validateRegister({
        ...ok,
        password: "x".repeat(73),
        confirmPassword: "x".repeat(73),
      }).password,
    ).toBeDefined();
    expect(
      validateRegister({ ...ok, confirmPassword: "different" }).confirmPassword,
    ).toBe("Passwords do not match.");
  });
});

describe("safeReturnPath (no open redirect)", () => {
  it.each([
    ["/orders?page=2", "/orders?page=2"],
    ["//evil.com", "/"],
    ["https://evil.com", "/"],
    ["/\\evil.com", "/"],
    ["/login", "/"],
    [undefined, "/"],
  ])("%s -> %s", (input, expected) => {
    expect(safeReturnPath(input)).toBe(expected);
  });
});
