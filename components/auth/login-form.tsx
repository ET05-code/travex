"use client";

import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, Eye, EyeOff, Loader2, Mail, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PhoneInput, type PhoneValue } from "@/components/auth/phone-input";
import { loginAction } from "@/app/(auth)/login/actions";
import { DEFAULT_COUNTRY } from "@/lib/countries";
import {
  validateLogin,
  type LoginField,
  type LoginFieldErrors,
  type LoginInput,
} from "@/lib/validation/login";
import type { RegistrationMethod } from "@/lib/validation/register";

interface FieldProps {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}

function Field({ id, label, error, children }: FieldProps) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function LoginForm() {
  const router = useRouter();
  const uid = useId();
  const formRef = useRef<HTMLFormElement>(null);

  const [method, setMethod] = useState<RegistrationMethod>("email");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState<PhoneValue>({
    country: DEFAULT_COUNTRY,
    national: "",
  });
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [errors, setErrors] = useState<LoginFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const ids = {
    email: `${uid}-email`,
    phone: `${uid}-phone`,
    password: `${uid}-password`,
  } as const;

  function clearError(field: LoginField): void {
    setErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  function focusFirstInvalid(): void {
    requestAnimationFrame(() => {
      formRef.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;
    setFormError(null);

    const input: LoginInput = {
      method,
      email,
      phoneCountry: phone.country,
      phoneNational: phone.national,
      password,
    };

    const clientErrors = validateLogin(input);
    setErrors(clientErrors);
    if (Object.keys(clientErrors).length > 0) {
      focusFirstInvalid();
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await loginAction(input);
      if (!result.ok) {
        setErrors(result.errors);
        setFormError(result.formError ?? null);
        setIsSubmitting(false);
        focusFirstInvalid();
        return;
      }
      // Keep the button disabled while the navigation happens.
      router.push(result.redirectTo);
    } catch {
      setFormError("Something went wrong on our side. Please try again.");
      setIsSubmitting(false);
    }
  }

  function handleMethodChange(next: string): void {
    if (next === "email" || next === "phone") {
      setMethod(next);
      setErrors({});
    }
  }

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      noValidate
      className="space-y-5"
    >
      {formError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-red-300"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      ) : null}

      <Tabs value={method} onValueChange={handleMethodChange}>
        <TabsList aria-label="Sign-in method">
          <TabsTrigger value="email">
            <Mail aria-hidden="true" />
            Email
          </TabsTrigger>
          <TabsTrigger value="phone">
            <Phone aria-hidden="true" />
            Phone
          </TabsTrigger>
        </TabsList>

        <TabsContent value="email" className="mt-5">
          <Field id={ids.email} label="Work email" error={errors.email}>
            <Input
              id={ids.email}
              type="email"
              inputMode="email"
              autoComplete="username"
              placeholder="you@farm.com"
              value={email}
              disabled={isSubmitting}
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? `${ids.email}-error` : undefined}
              onChange={(event) => {
                setEmail(event.target.value);
                clearError("email");
              }}
            />
          </Field>
        </TabsContent>

        <TabsContent value="phone" className="mt-5">
          <Field id={ids.phone} label="Mobile number" error={errors.phone}>
            <PhoneInput
              id={ids.phone}
              value={phone}
              disabled={isSubmitting}
              invalid={Boolean(errors.phone)}
              aria-describedby={errors.phone ? `${ids.phone}-error` : undefined}
              onChange={(next) => {
                setPhone(next);
                clearError("phone");
              }}
            />
          </Field>
        </TabsContent>
      </Tabs>

      <Field id={ids.password} label="Password" error={errors.password}>
        <div className="relative">
          <Input
            id={ids.password}
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            className="pr-11"
            value={password}
            disabled={isSubmitting}
            aria-invalid={Boolean(errors.password)}
            aria-describedby={
              errors.password ? `${ids.password}-error` : undefined
            }
            onChange={(event) => {
              setPassword(event.target.value);
              clearError("password");
            }}
          />
          <button
            type="button"
            onClick={() => setShowPassword((current) => !current)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:text-foreground"
          >
            {showPassword ? (
              <EyeOff className="size-4" aria-hidden="true" />
            ) : (
              <Eye className="size-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </Field>

      <p className="-mt-2 text-right text-sm">
        <Link href="/forgot-password" prefetch={false} className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          Forgot your password?
        </Link>
      </p>

      <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? (
          <>
            <Loader2 className="animate-spin" aria-hidden="true" />
            Signing in…
          </>
        ) : (
          "Sign in"
        )}
      </Button>

      <p className="text-center text-sm text-muted-foreground">
        New to Travex?{" "}
        <Link
          href="/register"
          prefetch={false}
          className="font-medium text-primary hover:underline"
        >
          Create a workspace
        </Link>
      </p>
    </form>
  );
}
