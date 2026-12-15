import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/mobile";

/** Emails are stored lower-cased, so "Amina@Farm.com" and "amina@farm.com" are one account. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** E.164 form ("+237671234567") of a national number, or null if it is not a valid number. */
export function toE164(country: CountryCode, national: string): string | null {
  const parsed = parsePhoneNumberFromString(national, country);
  return parsed?.isValid() ? parsed.number : null;
}
