import { redirect } from "next/navigation";

/**
 * Temporary entry point. Once the login flow exists this should route based
 * on the session: authenticated users -> /dashboard, others -> /login.
 */
export default function RootPage(): never {
  redirect("/register");
}
