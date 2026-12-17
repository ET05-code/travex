/**
 * Hardware identifiers.
 *
 * A device is known by one identifier that is unique within its farm:
 *   - a MAC address, stored as upper-case colon form `AA:BB:CC:DD:EE:FF`
 *   - a LoRaWAN DevEUI: 16 hex digits, upper case, no separators
 *   - anything else a tracker or Traccar uses (IMEI, serial): 4 to 32 characters
 *     from A-Z 0-9 . _ : -, stored upper case
 *
 * The same function normalises what a person types at registration and what an
 * adapter (Traccar, ChirpStack) receives, so the two always compare equal.
 * The database enforces the final stored shape with a CHECK constraint.
 */
export const HARDWARE_ID_PATTERN = /^[A-Z0-9][A-Z0-9._:-]{3,31}$/;

/** Strict MAC parsing (12 hex digits in any common spelling), or null. */
export function normalizeMac(input: string): string | null {
  const hex = input.trim().replace(/[:\-.\s]/g, "").toUpperCase();
  if (!/^[0-9A-F]{12}$/.test(hex)) return null;
  return hex.match(/.{2}/g)!.join(":");
}

export function normalizeHardwareId(input: string): string | null {
  const trimmed = input.trim().toUpperCase();
  if (trimmed === "") return null;

  const mac = normalizeMac(trimmed);
  if (mac) return mac;

  const compact = trimmed.replace(/[:\-.\s]/g, "");
  if (/^[0-9A-F]{16}$/.test(compact)) return compact; // DevEUI / EUI-64

  return HARDWARE_ID_PATTERN.test(trimmed) ? trimmed : null;
}
