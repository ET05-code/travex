/**
 * Practice dataset for local testing.
 *
 *   npm run load:dataset -- --tier small            3 farms x 100 animals x 3 days
 *   npm run load:dataset -- --tier medium           10 farms x 500 animals x 7 days (about 3.4 million fixes)
 *   npm run load:dataset -- --tier large            20 farms x 2000 animals x 7 days (about 27 million fixes)
 *   npm run load:dataset -- --farms 2 --animals 300 --days 5 --interval 10 --fences 6 [--first 10]
 *   npm run load:dataset -- --purge                 remove all practice farms
 *
 * Sign in to any farm with practice-0@example.test … and the password printed at the end.
 * LOCAL DATABASES ONLY: the device keys are predictable.
 */
import { db } from "../../lib/db";
import { PRACTICE_PASSWORD, TIERS, assertLocalDatabase, createDataset, practiceEmail, purgeDataset, type DatasetSpec } from "../../lib/load/dataset";

async function main(): Promise<void> {
  assertLocalDatabase(process.env.DATABASE_URL);
  const args = process.argv.slice(2);
  const value = (flag: string): number | undefined => {
    const at = args.indexOf(flag);
    return at >= 0 ? Number(args[at + 1]) : undefined;
  };
  if (args.includes("--purge")) {
    console.log(`Removed ${await purgeDataset(db)} practice farm(s).`);
    return;
  }
  const tierName = args[args.indexOf("--tier") + 1] as keyof typeof TIERS | undefined;
  const base: DatasetSpec = args.includes("--tier") && tierName && TIERS[tierName] ? TIERS[tierName] : TIERS.small;
  if (args.includes("--tier") && !(tierName && TIERS[tierName])) throw new Error(`Unknown tier. Choose: ${Object.keys(TIERS).join(", ")}.`);
  const spec: DatasetSpec = {
    farms: value("--farms") ?? base.farms,
    animalsPerFarm: value("--animals") ?? base.animalsPerFarm,
    days: value("--days") ?? base.days,
    intervalMinutes: value("--interval") ?? base.intervalMinutes,
    fencesPerFarm: value("--fences") ?? base.fencesPerFarm,
    firstFarm: value("--first"),
  };
  console.log("Creating", JSON.stringify(spec));
  const report = await createDataset(db, spec, (line) => console.log(" ", line));
  console.log(`Done in ${report.seconds.toFixed(1)} s: ${report.farms} farms, ${report.animals.toLocaleString("en")} animals, ${report.fixes.toLocaleString("en")} fixes, ${report.fences} fences.`);
  console.log(`Sign in as ${practiceEmail(0)} (farm 0 .. ${report.farms - 1}) with password: ${PRACTICE_PASSWORD}`);
}

main()
  .catch((error: unknown) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; })
  .finally(() => db.$disconnect());
