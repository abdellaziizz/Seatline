import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router";
import { useMutation } from "@tanstack/react-query";
import { register } from "../../api/auth.js";
import { useAuth } from "../../auth/AuthProvider.jsx";
import Field from "../../components/Field.jsx";
import Button from "../../components/Button.jsx";
import Alert from "../../components/Alert.jsx";
import usePageTitle from "../../hooks/usePageTitle.js";
import { validateRegister } from "../../lib/validation.js";
import AuthLayout from "./AuthLayout.jsx";
import useAuthRedirect from "./useAuthRedirect.js";

const EMPTY = { name: "", email: "", password: "", confirmPassword: "" };

export default function RegisterPage() {
  usePageTitle("Create account");
  const { status, signIn } = useAuth();
  const navigate = useNavigate();
  const { returnTo, returnState } = useAuthRedirect();
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [submitted, setSubmitted] = useState(false);

  const mutation = useMutation({
    mutationFn: register,
    onSuccess: (session) => {
      signIn(session);
      navigate(returnTo, { replace: true });
    },
  });

  if (status === "signedIn" && !mutation.isPending)
    return <Navigate to={returnTo} replace />;

  const update = (field) => (event) => {
    const next = { ...values, [field]: event.target.value };
    setValues(next);
    if (submitted) setErrors(validateRegister(next));
  };

  const onSubmit = (event) => {
    event.preventDefault();
    setSubmitted(true);
    const found = validateRegister(values);
    setErrors(found);
    if (Object.keys(found).length) return;
    mutation.mutate({
      name: values.name.trim(),
      email: values.email.trim(),
      password: values.password,
      confirmPassword: values.confirmPassword,
    });
  };

  const error = mutation.error;
  return (
    <AuthLayout mode="register" returnState={returnState}>
      <form
        noValidate
        onSubmit={onSubmit}
        className="flex flex-col gap-5"
        aria-label="Create account"
      >
        {error?.code === "CONFLICT" ? (
          <Alert>
            An account with this email already exists.{" "}
            <Link
              to="/login"
              state={returnState}
              className="font-label underline"
            >
              Sign in instead
            </Link>
          </Alert>
        ) : (
          error && <Alert>{error.message}</Alert>
        )}
        <Field
          label="Name"
          name="name"
          autoComplete="name"
          placeholder="Your name"
          value={values.name}
          onChange={update("name")}
          error={errors.name}
          maxLength={100}
          required
        />
        <Field
          label="Email"
          type="email"
          name="email"
          autoComplete="email"
          placeholder="you@domain.com"
          value={values.email}
          onChange={update("email")}
          error={errors.email}
          required
        />
        <Field
          label="Password"
          type="password"
          name="password"
          autoComplete="new-password"
          placeholder="At least 8 characters"
          hint="8 to 72 characters."
          value={values.password}
          onChange={update("password")}
          error={errors.password}
          required
        />
        <Field
          label="Confirm password"
          type="password"
          name="confirmPassword"
          autoComplete="new-password"
          placeholder="Repeat your password"
          value={values.confirmPassword}
          onChange={update("confirmPassword")}
          error={errors.confirmPassword}
          required
        />
        <Button type="submit" block loading={mutation.isPending}>
          Create account
        </Button>
      </form>
    </AuthLayout>
  );
}
