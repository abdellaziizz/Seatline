import { useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { useMutation } from "@tanstack/react-query";
import { login } from "../../api/auth.js";
import { useAuth } from "../../auth/AuthProvider.jsx";
import Field from "../../components/Field.jsx";
import Button from "../../components/Button.jsx";
import Alert from "../../components/Alert.jsx";
import usePageTitle from "../../hooks/usePageTitle.js";
import { validateSignIn } from "../../lib/validation.js";
import AuthLayout from "./AuthLayout.jsx";
import useAuthRedirect from "./useAuthRedirect.js";

export default function SignInPage() {
  usePageTitle("Sign in");
  const { status, signIn } = useAuth();
  const navigate = useNavigate();
  const { returnTo, returnState } = useAuthRedirect();
  const [values, setValues] = useState({ email: "", password: "" });
  const [errors, setErrors] = useState({});
  const [submitted, setSubmitted] = useState(false);

  const mutation = useMutation({
    mutationFn: login,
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
    if (submitted) setErrors(validateSignIn(next)); // live once tried
  };

  const onSubmit = (event) => {
    event.preventDefault();
    setSubmitted(true);
    const found = validateSignIn(values);
    setErrors(found);
    if (Object.keys(found).length) return;
    mutation.mutate({ email: values.email.trim(), password: values.password });
  };

  const serverError = mutation.error;
  const serverMessage =
    serverError?.code === "INVALID_CREDENTIALS"
      ? "Incorrect email or password."
      : serverError?.message;

  return (
    <AuthLayout mode="signin" returnState={returnState}>
      <form
        noValidate
        onSubmit={onSubmit}
        className="flex flex-col gap-5"
        aria-label="Sign in"
      >
        {serverError && <Alert>{serverMessage}</Alert>}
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
          autoComplete="current-password"
          placeholder="Enter your password"
          value={values.password}
          onChange={update("password")}
          error={errors.password}
          required
        />
        <Button type="submit" block loading={mutation.isPending}>
          Sign in
        </Button>
      </form>
    </AuthLayout>
  );
}
