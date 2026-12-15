// Signs a JWT exactly like authController.signToken: payload { id, role },
// HS256, secret from JWT_SECRET (set in vitest.setup.js).
// protect() then loads the user by id, so the user must exist in the DB
// (create it first with createTestUser).
import jwt from "jsonwebtoken";

const createTestToken = ({ id, role = "customer" }) =>
  jwt.sign({ id, role }, process.env.JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: "15m",
  });

export default createTestToken;
