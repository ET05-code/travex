/**
 * Hardware addresses are stored as upper-case colon form `AA:BB:CC:DD:EE:FF`
 * (the database enforces that with a CHECK constraint).
 */
export function normalizeMac(input: string): string | null {
  const hex = input.trim().replace(/[:\-.\s]/g, "").toUpperCase();
  if (!/^[0-9A-F]{12}$/.test(hex)) return null;
  return hex.match(/.{2}/g)!.join(":");
}
