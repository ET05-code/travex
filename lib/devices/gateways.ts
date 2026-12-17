import type { GatewayKind } from "@prisma/client";
import { generateGatewayKey, hashDeviceKey, looksLikeGatewayKey } from "@/lib/devices/keys";
import { assertUuid, type Db } from "@/lib/spatial/geo";

/**
 * Gateway keys: credentials for a bridge (Traccar, ChirpStack) that forwards data for many
 * devices of one farm. The farm comes from the key record, never from the request.
 */
export class GatewayError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GatewayError";
  }
}

export interface GatewaySummary {
  id: string;
  kind: GatewayKind;
  name: string;
  keyPrefix: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}

export interface AuthenticatedGateway {
  gatewayId: string;
  farmId: string;
  kind: GatewayKind;
}

/** How often `lastUsedAt` is refreshed, so a busy bridge does not cause a write per request. */
const TOUCH_EVERY_MS = 5 * 60_000;
const MAX_ACTIVE_GATEWAYS_PER_FARM = 20;

export async function listGateways(db: Db, farmId: string): Promise<GatewaySummary[]> {
  assertUuid(farmId, "farmId");
  return db.gatewayKey.findMany({
    where: { farmId },
    orderBy: { createdAt: "desc" },
    select: { id: true, kind: true, name: true, keyPrefix: true, createdAt: true, lastUsedAt: true, revokedAt: true },
  });
}

export async function createGatewayKey(
  db: Db,
  farmId: string,
  input: { kind: GatewayKind; name: string },
): Promise<{ id: string; apiKey: string }> {
  assertUuid(farmId, "farmId");
  const name = input.name.trim();
  if (name.length < 2 || name.length > 80) throw new GatewayError("Give the connection a name of 2 to 80 characters.");
  if (input.kind !== "TRACCAR" && input.kind !== "CHIRPSTACK") throw new GatewayError("Choose Traccar or ChirpStack.");

  const active = await db.gatewayKey.count({ where: { farmId, revokedAt: null } });
  if (active >= MAX_ACTIVE_GATEWAYS_PER_FARM) {
    throw new GatewayError(`A farm can have at most ${MAX_ACTIVE_GATEWAYS_PER_FARM} active connections. Revoke one first.`);
  }

  const generated = generateGatewayKey();
  const row = await db.gatewayKey.create({
    data: { farmId, kind: input.kind, name, keyHash: generated.hash, keyPrefix: generated.prefix },
    select: { id: true },
  });
  return { id: row.id, apiKey: generated.key };
}

/** Revokes a key of this farm. Returns false when it does not exist (or belongs to another farm). */
export async function revokeGatewayKey(db: Db, farmId: string, gatewayId: string): Promise<boolean> {
  assertUuid(farmId, "farmId");
  assertUuid(gatewayId, "gatewayId");
  const result = await db.gatewayKey.updateMany({
    where: { id: gatewayId, farmId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count > 0;
}

export async function authenticateGateway(db: Db, key: string): Promise<AuthenticatedGateway | null> {
  if (!looksLikeGatewayKey(key)) return null;
  const row = await db.gatewayKey.findUnique({
    where: { keyHash: hashDeviceKey(key) },
    select: { id: true, farmId: true, kind: true, revokedAt: true, lastUsedAt: true },
  });
  if (!row || row.revokedAt) return null;

  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > TOUCH_EVERY_MS) {
    // Best effort: failing to record usage must not fail the request.
    await db.gatewayKey.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
  }
  return { gatewayId: row.id, farmId: row.farmId, kind: row.kind };
}
