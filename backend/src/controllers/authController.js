import jwt from "jsonwebtoken";
import AppError from "../utils/appError.js";
import bcrypt from "bcryptjs";
import config from "../config/config.js";
import { promisify } from "util";
import {
  createUser,
  findUserByEmail,
  findUserById,
} from "../repositories/repo.js";

const signToken = (user) => {
  return jwt.sign({ id: user.id, role: user.role }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn,
  });
};
const verifyJwt = promisify(jwt.verify);
const DUMMY_HASH = bcrypt.hashSync("Seatline-timing-equaliser", 12);
const protect = async (req, res, next) => {
  let token;
  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) token = header.slice(7);
  else if (req.cookies?.jwt) token = req.cookies.jwt;

  if (!token)
    return next(
      new AppError(
        "You are not logged in. Please log in to get access.",
        401,
        "UNAUTHENTICATED",
      ),
    );

  // Pin the algorithm so a token signed with another "alg" is rejected.
  const payload = await verifyJwt(token, config.jwtSecret, {
    algorithms: ["HS256"],
  });
  const currentUser = await findUserById(payload.id);
  if (!currentUser)
    return next(new AppError("User no longer exists", 401, "UNAUTHENTICATED"));
  req.user = currentUser;
  next();
};
const requireRole = (...roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.user.role))
      return next(
        new AppError(
          "You do not have permission to perform this action",
          403,
          "FORBIDDEN",
        ),
      );
    next();
  };
};
const register = async (req, res) => {
  // registerSchema calls the field "name" (not displayName)
  const { email, password, name } = req.body;
  //hash the password
  const hashedPass = await bcrypt.hash(password, 12);
  const user = await createUser(email, hashedPass, name);
  res
    .status(201)
    .json({ status: "success", data: user, token: signToken(user) });
  //innsert the user into postgres and return successful response
};
const login = async (req, res, next) => {
  const { email, password } = req.body;
  const user = await findUserByEmail(email);
  const ok = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !ok) {
    return next(
      new AppError("Incorrect email or password", 401, "INVALID_CREDENTIALS"),
    );
  }
  // Never send the hash to the client. "intentionally"
  const { password_hash, ...safeUser } = user;
  res.status(200).json({
    status: "success",
    token: signToken(user),
    data: safeUser,
  });
};
// GET /api/auth/me: restores the session after a page refresh.
// req.user is the row loaded by protect (never contains password_hash).
const me = (req, res) =>
  res.status(200).json({ status: "success", data: req.user });

export default { register, requireRole, login, protect, me };
