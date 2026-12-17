import type { PrismaClient } from "@prisma/client";

/**
 * Deletes farms (and everything under them) for test clean-up. The audit log refuses deletes unless a
 * transaction declares an intentional purge, so this one does.
 */
export async function purgeFarms(db: PrismaClient, farmIds: readonly string[]): Promise<void> {
  for (const id of farmIds) {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('travex.audit_purge', 'on', true)`;
      await tx.$executeRaw`DELETE FROM "AuditEvent" WHERE "farmId" = ${id}::uuid`;
      await tx.$executeRaw`DELETE FROM "GeofenceAlert" WHERE "farmId" = ${id}::uuid`;
      await tx.$executeRaw`DELETE FROM "LocationHistory" WHERE "farmId" = ${id}::uuid`;
      await tx.$executeRaw`DELETE FROM "Invitation" WHERE "farmId" = ${id}::uuid`;
      await tx.$executeRaw`DELETE FROM "AuthToken" WHERE "farmId" = ${id}::uuid`;
      await tx.$executeRaw`DELETE FROM "Session" WHERE "farmId" = ${id}::uuid`;
      await tx.$executeRaw`DELETE FROM "GatewayKey" WHERE "farmId" = ${id}::uuid`;
      await tx.$executeRaw`UPDATE "Livestock" SET "sensorId" = NULL WHERE "farmId" = ${id}::uuid`;
      await tx.$executeRaw`DELETE FROM "Livestock" WHERE "farmId" = ${id}::uuid`;
      await tx.$executeRaw`DELETE FROM "Sensor" WHERE "farmId" = ${id}::uuid`;
      await tx.$executeRaw`DELETE FROM "Geofence" WHERE "farmId" = ${id}::uuid`;
      await tx.$executeRaw`DELETE FROM "User" WHERE "farmId" = ${id}::uuid`;
      await tx.$executeRaw`DELETE FROM "Farm" WHERE "id" = ${id}::uuid`;
    });
  }
}
