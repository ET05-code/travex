// components/auth/register-form.tsx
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
import { registerAction } from "@/app/(auth)/register/actions";
import { DEFAULT_COUNTRY } from "@/lib/countries";
import {
  validateRegistration,
  type RegisterField,
  type RegisterFieldErrors,
  type RegisterInput,
  type RegistrationMethod,
} from "@/lib/validation/register";

interface FieldProps {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}

function Field({ id, label, error, hint, children }: FieldProps) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function describedBy(id: string, error?: string, hint?: string) {
  if (error) return `${id}-error`;
  return hint ? `${id}-hint` : undefined;
}

export function RegisterForm() {
  const router = useRouter();
  const uid = useId();
  const formRef = useRef<HTMLFormElement>(null);

  const [method, setMethod] = useState<RegistrationMethod>("email");
  const [fullName, setFullName] = useState("");
  const [organisation, setOrganisation] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState<PhoneValue>({
    country: DEFAULT_COUNTRY,
    national: "",
  });
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);

  const [errors, setErrors] = useState<RegisterFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const ids = {
    email: `${uid}-email`,
    phone: `${uid}-phone`,
    fullName: `${uid}-full-name`,
    organisation: `${uid}-organisation`,
    password: `${uid}-password`,
    terms: `${uid}-terms`,
  } as const;

  function clearError(field: RegisterField): void {
    setErrors((current) => {
      if (!current[field]) return current;
      const { [field]: _removed, ...rest } = current;
      return rest;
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

    const input: RegisterInput = {
      method,
      fullName,
      organisation,
      email,
      phoneCountry: phone.country,
      phoneNational: phone.national,
      password,
      acceptTerms,
    };

    const clientErrors = validateRegistration(input);
    setErrors(clientErrors);
    if (Object.keys(clientErrors).length > 0) {
      focusFirstInvalid();
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await registerAction(input);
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
        <TabsList aria-label="Registration method">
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
              autoComplete="email"
              placeholder="you@farm.com"
              value={email}
              disabled={isSubmitting}
              aria-invalid={Boolean(errors.email)}
              aria-describedby={describedBy(ids.email, errors.email)}
              onChange={(event) => {
                setEmail(event.target.value);
                clearError("email");
              }}
            />
          </Field>
        </TabsContent>

        <TabsContent value="phone" className="mt-5">
          <Field
            id={ids.phone}
            label="Mobile number"
            error={errors.phone}
            hint="We'll send a one-time code by SMS to verify it."
          >
            <PhoneInput
              id={ids.phone}
              value={phone}
              disabled={isSubmitting}
              invalid={Boolean(errors.phone)}
              aria-describedby={describedBy(
                ids.phone,
                errors.phone,
                "We'll send a one-time code by SMS to verify it.",
              )}
              onChange={(next) => {
                setPhone(next);
                clearError("phone");
              }}
            />
          </Field>
        </TabsContent>
      </Tabs>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field id={ids.fullName} label="Full name" error={errors.fullName}>
          <Input
            id={ids.fullName}
            autoComplete="name"
            placeholder="Amina Tchoua"
            value={fullName}
            disabled={isSubmitting}
            aria-invalid={Boolean(errors.fullName)}
            aria-describedby={describedBy(ids.fullName, errors.fullName)}
            onChange={(event) => {
              setFullName(event.target.value);
              clearError("fullName");
            }}
          />
        </Field>

        <Field
          id={ids.organisation}
          label="Organisation / farm"
          error={errors.organisation}
        >
          <Input
            id={ids.organisation}
            autoComplete="organization"
            placeholder="Bamenda Ranch Co."
            value={organisation}
            disabled={isSubmitting}
            aria-invalid={Boolean(errors.organisation)}
            aria-describedby={describedBy(ids.organisation, errors.organisation)}
            onChange={(event) => {
              setOrganisation(event.target.value);
              clearError("organisation");
            }}
          />
        </Field>
      </div>

      <Field
        id={ids.password}
        label="Password"
        error={errors.password}
        hint="At least 8 characters, with a letter and a number."
      >
        <div className="relative">
          <Input
            id={ids.password}
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            className="pr-11"
            value={password}
            disabled={isSubmitting}
            aria-invalid={Boolean(errors.password)}
            aria-describedby={describedBy(
              ids.password,
              errors.password,
              "At least 8 characters, with a letter and a number.",
            )}
            onChange={(event) => {
              setPassword(event.target.value);
              clearError("password");
            }}
          />
          <button
            type="button"
            onClick={() => setShowPassword((current) => !current)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            className="text-sm font-normal leading-snug text-muted-foreground"
            <Link
              prefetch={false}
            >
              Terms of Service
            and{" "}
            <Link
            >
            </Link>
            .
          </Label>
        </div>
          <p
            id={`${ids.terms}-error`}
            role="alert"
            className="text-xs text-destructive"
          >
            {errors.acceptTerms}
          </p>
        ) : null}
      </div>

      <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? (
          <>
            <Loader2 className="animate-spin" aria-hidden="true" />
            Creating workspace…
          </>
        ) : (
          "Create workspace"
        )}
      </Button>

      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link
          href="/login"
          prefetch={false}
          className="font-medium text-primary hover:underline"
        >
          Sign in
        </Link>
      </p>
    </form>
  );
}        {errors.acceptTerms ? (
              Privacy Policy
              className="text-primary hover:underline"
              href="/privacy"
              prefetch={false}
            </Link>{" "}
              className="text-primary hover:underline"
              href="/terms"
            I agree to the{" "}
          >
          <Label
            htmlFor={ids.terms}
            aria-pressed={showPassword}
          />
            }}
            className="mt-0.5 size-4 shrink-0 rounded border-input bg-background accent-emerald-500 aria-[invalid=true]:outline aria-[invalid=true]:outline-1 aria-[invalid=true]:outline-destructive"
              clearError("acceptTerms");
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:text-foreground"
              setAcceptTerms(event.target.checked);
          >
            {showPassword ? (
              <EyeOff className="size-4" aria-hidden="true" />
            ) : (
            onChange={(event) => {
            aria-invalid={Boolean(errors.acceptTerms)}
            aria-describedby={errors.acceptTerms ? `${ids.terms}-error` : undefined}
            checked={acceptTerms}
            disabled={isSubmitting}
            id={ids.terms}
            type="checkbox"
              <Eye className="size-4" aria-hidden="true" />
          <input
      <div className="space-y-2">
        <div className="flex items-start gap-3">
            )}
          </button>

      </Field>

