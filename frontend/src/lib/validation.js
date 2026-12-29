// Same rules as the backend (backend/src/schemas/authSchema.js and the
// users table CHECKs), so most mistakes are caught before a request.
// Each function returns { field: "message" }; empty object = valid.

// users_email_format CHECK: something@something.something, no spaces.
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const emailError = (email) => {
  const value = email.trim();
  if (!value) return "Enter your email address.";
  if (value.length > 254 || !EMAIL.test(value)) {
    return "Enter a valid email address (for example, name@domain.com).";
  }
  return null;
};

// loginSchema: password 1..72 (no minimum length at sign in).
export const validateSignIn = ({ email, password }) => {
  const errors = {};
  const e = emailError(email);
  if (e) errors.email = e;
  if (!password) errors.password = "Enter your password.";
  else if (password.length > 72)
    errors.password = "Password must be at most 72 characters.";
  return errors;
};

// registerSchema: name 1..100 (trimmed), password 8..72, passwords match.
export const validateRegister = ({
  name,
  email,
  password,
  confirmPassword,
}) => {
  const errors = {};
  const trimmed = name.trim();
  if (!trimmed) errors.name = "Enter your name.";
  else if (trimmed.length > 100)
    errors.name = "Name must be at most 100 characters.";
  const e = emailError(email);
  if (e) errors.email = e;
  if (password.length < 8)
    errors.password = "Password must be at least 8 characters.";
  else if (password.length > 72)
    errors.password = "Password must be at most 72 characters.";
  if (!confirmPassword) errors.confirmPassword = "Repeat your password.";
  else if (confirmPassword !== password)
    errors.confirmPassword = "Passwords do not match.";
  return errors;
};
