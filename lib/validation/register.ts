// lib/validation/register.ts
import {
  getCountries,
  isValidPhoneNumber,
  type CountryCode,
} from "libphonenumber-js/mobile";

export type RegistrationMethod = "email" | "phone";

export interface RegisterInput {
  method: RegistrationMethod;
  fullName: string;
  /** Tenant display name (farm, ranch, cooperative or company). */
  organisation: string;
  email: string;
  phoneCountry: CountryCode;
  /** National part of the phone number as typed by the user. */
  phoneNational: string;
  password: string;
  acceptTerms: boolean;
}

export type RegisterField =
  | "fullName"
  | "organisation"
  | "email"
  | "phone"
  | "password"
  | "acceptTerms";

export type RegisterFieldErrors = Partial<Record<RegisterField, string>>;

export type RegisterResult =
  | { ok: true; tenantSlug: string; redirectTo: string }
  | { ok: false; errors: RegisterFieldErrors; formError?: string };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const KNOWN_COUNTRIES: ReadonlySet<string> = new Set<string>(getCountries());

/** URL-safe tenant identifier derived from the organisation name. */
export function slugifyTenant(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

/**
 * Runtime shape check for untrusted input (server actions are public HTTP
 * endpoints, so compile-time types alone are not enough).
 */
export function parseRegisterInput(raw: unknown): RegisterInput | null {
  if (typeof raw !== "object" || raw === null) return null;
  const value = raw as Record<string, unknown>;

  const { method, fullName, organisation, email } = value;
  const { phoneCountry, phoneNational, password, acceptTerms } = value;

  if (method !== "email" && method !== "phone") return null;
  if (
    typeof fullName !== "string" ||
    typeof organisation !== "string" ||
    typeof email !== "string" ||
    typeof phoneNational !== "string" ||
    typeof password !== "string" ||
    typeof acceptTerms !== "boolean"
  ) {
    return null;
  }
  if (typeof phoneCountry !== "string" || !KNOWN_COUNTRIES.has(phoneCountry)) {
    return null;
  }

  return {
    method,
    fullName,
    organisation,
    email,
    phoneCountry: phoneCountry as CountryCode,
    phoneNational,
    password,
    acceptTerms,
  };
}

/**
 * Pure validation shared by the client form (instant feedback) and the
 * server action (the source of truth).
 */
export function validateRegistration(
  input: RegisterInput,
): RegisterFieldErrors {
  const errors: RegisterFieldErrors = {};

  const fullName = input.fullName.trim();
  if (fullName.length < 2) {
    errors.fullName = "Enter your full name.";
  } else if (fullName.length > 80) {
    errors.fullName = "Name must be 80 characters or fewer.";
  }

  const organisation = input.organisation.trim();
  if (organisation.length < 2) {
    errors.organisation = "Enter your organisation or farm name.";
  } else if (organisation.length > 80) {
    errors.organisation = "Name must be 80 characters or fewer.";
  } else if (slugifyTenant(organisation).length < 2) {
    errors.organisation = "Use letters or numbers in the organisation name.";
  }

  if (input.method === "email") {
    const email = input.email.trim();
    if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
      errors.email = "Enter a valid email address.";
    }
  } else if (!isValidPhoneNumber(input.phoneNational, input.phoneCountry)) {
    errors.phone = "Enter a valid mobile number for the selected country.";
  }

  if (input.password.length < 8) {
    errors.password = "Use at least 8 characters.";
  } else if (input.password.length > 128) {
    errors.password = "Password must be 128 characters or fewer.";
  } else if (!/[A-Za-z]/.test(input.password) || !/\d/.test(input.password)) {
    errors.password = "Include at least one letter and one number.";
  }

  if (!input.acceptTerms) {
    errors.acceptTerms = "Accept the terms to create your workspace.";
  }

  return errors;
}
