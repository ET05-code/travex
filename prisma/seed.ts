import { db } from "@/lib/db";
import { DEMO_FARM_SLUG, seedDemoData } from "@/lib/demo/sample-herd";

async function main(): Promise<void> {
  const { farmId, created } = await seedDemoData(db);
  console.log(
    created
      ? `Seeded demo farm "${DEMO_FARM_SLUG}" (${farmId}).`
      : `Demo farm "${DEMO_FARM_SLUG}" already exists (${farmId}); nothing changed.`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
