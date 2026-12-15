import { redirect } from "next/navigation";
import { getOptionalSession } from "@/lib/session";

/** Entry point: signed-in users go to the dashboard, everyone else to sign in. */
export default async function RootPage(): Promise<never> {
  redirect((await getOptionalSession()) ? "/dashboard" : "/login");
}
