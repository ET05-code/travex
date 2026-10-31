// lib/countries.ts
import {
  getCountries,
  getCountryCallingCode,
  type CountryCode,
} from "libphonenumber-js/mobile";

export interface CountryOption {
  /** ISO 3166-1 alpha-2 code, e.g. "CM". */
  code: CountryCode;
  /** Localised country name, e.g. "Cameroon". */
  name: string;
  /** International dial code including the plus sign, e.g. "+237". */
  dialCode: string;
  /** Flag emoji derived from the ISO code, e.g. "🇨🇲". */
  flag: string;
}

/** Travex launches in Central Africa, so Cameroon is the default region. */
export const DEFAULT_COUNTRY: CountryCode = "CM";

/** Countries pinned to the top of the dropdown under "Suggested". */
export const PINNED_COUNTRIES: readonly CountryCode[] = ["CM"];

/** Convert an ISO alpha-2 code into its regional-indicator flag emoji. */
export function flagEmoji(code: string): string {
  const REGIONAL_INDICATOR_A = 0x1f1e6;
  const points = Array.from(code.toUpperCase(), (char) =>
    REGIONAL_INDICATOR_A + char.charCodeAt(0) - "A".charCodeAt(0),
  );
  return String.fromCodePoint(...points);
}

let cachedOptions: CountryOption[] | null = null;

/**
 * Every country supported by libphonenumber-js, sorted by name.
 * Built from the library's metadata so dial codes never drift from the
 * validator used on the server.
 */
export function getCountryOptions(locale: string = "en"): CountryOption[] {
  if (cachedOptions) return cachedOptions;

  const regionNames = new Intl.DisplayNames([locale], { type: "region" });

  cachedOptions = getCountries()
    .map<CountryOption>((code) => ({
      code,
      name: regionNames.of(code) ?? code,
      dialCode: `+${getCountryCallingCode(code)}`,
      flag: flagEmoji(code),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));

  return cachedOptions;
}
