import { Prisma, type SensorStatus } from "@prisma/client";
import { generateDeviceKey, hashDeviceKey, looksLikeDeviceKey } from "@/lib/devices/keys";
import { normalizeHardwareId } from "@/lib/devices/mac";
import { isOnline } from "@/lib/devices/status";
import { assertUuid, type Db } from "@/lib/spatial/geo";

/**
 * Device (tracker / collar) management for ONE farm. Every function takes the
 * farm id from the signed-in session, never from request input, and every
 * query filters on it.
 */

export class DeviceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeviceError";
  }
}

export interface DeviceSummary {
  id: string;
  macAddress: string;
  model: string | null;
  firmwareVersion: string | null;
  status: SensorStatus;
  online: boolean;
  batteryLevel: number | null;
  lastPingAt: Date | null;
  keyPrefix: string | null;
  keyCreatedAt: Date | null;
  animal: { id: string; tagNumber: string; name: string | null } | null;
}

export async function listDevices(db: Db, farmId: string): Promise<DeviceSummary[]> {
  assertUuid(farmId, "farmId");
  const rows = await db.sensor.findMany({
    where: { farmId, status: { not: "DECOMMISSIONED" } },
    include: { livestock: { select: { id: true, tagNumber: true, name: true } } },
    orderBy: [{ createdAt: "desc" }],
  });
  const now = new Date();
  return rows.map((row) => ({
    id: row.id,
    macAddress: row.macAddress,
    model: row.model,
    firmwareVersion: row.firmwareVersion,
    status: row.status,
    online: isOnline(row.lastPingAt, now),
    batteryLevel: row.batteryLevel,
    lastPingAt: row.lastPingAt,
    keyPrefix: row.apiKeyPrefix,
    keyCreatedAt: row.apiKeyCreatedAt,
    animal: row.livestock,
  }));
}

export interface RegisteredDevice {
  id: string;
  macAddress: string;
  /** Shown once. It cannot be recovered later, only replaced by rotating. */
  apiKey: string;
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export async function registerDevice(
  db: Db,
  farmId: string,
  input: { macAddress: string; model?: string | null; firmwareVersion?: string | null },
): Promise<RegisteredDevice> {
  assertUuid(farmId, "farmId");
  const mac = normalizeHardwareId(input.macAddress);
  if (!mac) {
    throw new DeviceError(
      "Enter a MAC (A4:C1:38:0F:22:9B), a 16-digit DevEUI, or an IMEI/serial of 4 to 32 letters, digits or . _ : -",
    );
  }
  const generated = generateDeviceKey();

  try {
    const sensor = await db.sensor.create({
      data: {
        farmId,
        macAddress: mac,
        model: input.model?.trim() || null,
        firmwareVersion: input.firmwareVersion?.trim() || null,
        apiKeyHash: generated.hash,
        apiKeyPrefix: generated.prefix,
        apiKeyCreatedAt: new Date(),
      },
      select: { id: true, macAddress: true },
    });
    return { id: sensor.id, macAddress: sensor.macAddress, apiKey: generated.key };
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new DeviceError("A device with this ID is already registered on this farm.");
    }
    throw error;
  }
}

/** Issues a new key and invalidates the old one immediately. Null when the device is not on this farm. */
export async function rotateDeviceKey(
  db: Db,
  farmId: string,
  sensorId: string,
): Promise<{ apiKey: string; macAddress: string } | null> {
  assertUuid(farmId, "farmId");
  assertUuid(sensorId, "sensorId");
  const generated = generateDeviceKey();

  const updated = await db.sensor.updateMany({
    where: { id: sensorId, farmId, status: { not: "DECOMMISSIONED" } },
    data: {
      apiKeyHash: generated.hash,
      apiKeyPrefix: generated.prefix,
      apiKeyCreatedAt: new Date(),
    },
  });
  if (updated.count === 0) return null;

  const sensor = await db.sensor.findFirst({
    where: { id: sensorId, farmId },
    select: { macAddress: true },
  });
  return sensor ? { apiKey: generated.key, macAddress: sensor.macAddress } : null;
}

/** Retires a device: unassigns it, disables its key and keeps its history. */
export async function decommissionDevice(db: Db, farmId: string, sensorId: string): Promise<boolean> {
  assertUuid(farmId, "farmId");
  assertUuid(sensorId, "sensorId");
  await db.livestock.updateMany({ where: { sensorId, farmId }, data: { sensorId: null } });
  const result = await db.sensor.updateMany({
    where: { id: sensorId, farmId },
    data: {
      status: "DECOMMISSIONED",
      apiKeyHash: null,
      apiKeyPrefix: null,
      apiKeyCreatedAt: null,
    },
  });
  return result.count > 0;
}

/** Puts a device on an animal, or removes it (`sensorId` null). One device per animal. */
export async function assignDevice(
  db: Db,
  farmId: string,
  livestockId: string,
  sensorId: string | null,
): Promise<void> {
  assertUuid(farmId, "farmId");
  assertUuid(livestockId, "livestockId");
  if (sensorId !== null) assertUuid(sensorId, "sensorId");

  if (sensorId !== null) {
    const sensor = await db.sensor.findFirst({
      where: { id: sensorId, farmId, status: { not: "DECOMMISSIONED" } },
      select: { id: true, livestock: { select: { tagNumber: true, id: true } } },
    });
    if (!sensor) throw new DeviceError("That device was not found on this farm.");
    if (sensor.livestock && sensor.livestock.id !== livestockId) {
      throw new DeviceError(`That device is already on animal ${sensor.livestock.tagNumber}. Remove it there first.`);
    }
  }

  try {
    const result = await db.livestock.updateMany({
      where: { id: livestockId, farmId },
      data: { sensorId },
    });
    if (result.count === 0) throw new DeviceError("That animal was not found on this farm.");
  } catch (error) {
    if (isUniqueViolation(error)) throw new DeviceError("That device is already assigned to another animal.");
    throw error;
  }
}

export interface AuthenticatedDevice {
  sensorId: string;
  farmId: string;
  macAddress: string;
}

/**
 * Resolves an API key to its device. The farm comes from the DEVICE ROW, so a
 * tracker can only ever write into the farm that issued its key.
 */
export async function authenticateDevice(db: Db, key: string): Promise<AuthenticatedDevice | null> {
  if (!looksLikeDeviceKey(key)) return null;
  const sensor = await db.sensor.findUnique({
    where: { apiKeyHash: hashDeviceKey(key) },
    select: { id: true, farmId: true, macAddress: true, status: true },
  });
  if (!sensor || sensor.status === "DECOMMISSIONED") return null;
  return { sensorId: sensor.id, farmId: sensor.farmId, macAddress: sensor.macAddress };
}


/**
 * Finds a device of ONE farm by the identifier a bridge reports (Traccar uniqueId,
 * ChirpStack devEui). The id is normalised the same way as at registration.
 */
export async function findDeviceByHardwareId(
  db: Db,
  farmId: string,
  hardwareId: string,
): Promise<AuthenticatedDevice | null> {
  assertUuid(farmId, "farmId");
  const normalized = normalizeHardwareId(hardwareId);
  if (!normalized) return null;
  const sensor = await db.sensor.findUnique({
    where: { farmId_macAddress: { farmId, macAddress: normalized } },
    select: { id: true, farmId: true, macAddress: true, status: true },
  });
  if (!sensor || sensor.status === "DECOMMISSIONED") return null;
  return { sensorId: sensor.id, farmId: sensor.farmId, macAddress: sensor.macAddress };
}

/**
 * A signal without a position (for example a ChirpStack status event): the device is alive and
 * may report its battery. Keeps the device online and its battery figure fresh.
 */
export async function recordHeartbeat(
  db: Db,
  device: AuthenticatedDevice,
  batteryLevel: number | null,
): Promise<void> {
  await db.sensor.updateMany({
    where: { id: device.sensorId, farmId: device.farmId },
    data: {
      lastPingAt: new Date(),
      ...(batteryLevel !== null ? { batteryLevel: Math.max(0, Math.min(100, Math.round(batteryLevel))) } : {}),
    },
  });
}
