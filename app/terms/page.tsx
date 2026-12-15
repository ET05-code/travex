import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";

export const metadata: Metadata = { title: "Terms of Service" };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service">
      <p>
        These terms will describe how organisations may use the Travex livestock
        tracking platform, including account responsibilities, acceptable use
        and service availability.
      </p>
    </LegalPage>
  );
}
