import {
  getCountries,
  isValidPhoneNumber,
  type CountryCode,
} from "libphonenumber-js/mobile";
import type { RegistrationMethod } from "@/lib/validation/register";

export interface LoginInput {
  method: RegistrationMethod;
  email: string;
  phoneCountry: CountryCode;
  /** National part of the phone number as typed by the user. */
  phoneNational: string;
  password: string;
}

export type LoginField = "email" | "phone" | "password";
export type LoginFieldErrors = Partial<Record<LoginField, string>>;

export type LoginResult =
  | { ok: true; redirectTo: string }
  | { ok: false; errors: LoginFieldErrors; formError?: string };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const KNOWN_COUNTRIES: ReadonlySet<string> = new Set<string>(getCountries());

/** Runtime shape check: server actions are public HTTP endpoints. */
export function parseLoginInput(raw: unknown): LoginInput | null {
  if (typeof raw !== "object" || raw === null) return null;
  const value = raw as Record<string, unknown>;

  const { method, email, phoneCountry, phoneNational, password } = value;

  if (method !== "email" && method !== "phone") return null;
  if (
    typeof email !== "string" ||
    typeof phoneNational !== "string" ||
    typeof password !== "string"
  ) {
    return null;
  }
  if (typeof phoneCountry !== "string" || !KNOWN_COUNTRIES.has(phoneCountry)) {
    return null;
  }

  return {
    method,
    email,
    phoneCountry: phoneCountry as CountryCode,
    phoneNational,
    password,
  };
}

/**
 * Format-only validation. Password strength rules are deliberately NOT
 * checked here: sign-in must accept whatever the account was created with.
 */
export function validateLogin(input: LoginInput): LoginFieldErrors {
  const errors: LoginFieldErrors = {};

  if (input.method === "email") {
    const email = input.email.trim();
    if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
      errors.email = "Enter a valid email address.";
    }
  } else if (!isValidPhoneNumber(input.phoneNational, input.phoneCountry)) {
    errors.phone = "Enter a valid mobile number for the selected country.";
  }

  if (input.password.length === 0) {
    errors.password = "Enter your password.";
  } else if (input.password.length > 128) {
    errors.password = "Password must be 128 characters or fewer.";
  }

  return errors;
}
