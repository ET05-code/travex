import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";

export const metadata: Metadata = { title: "Privacy Policy" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <p>
        This policy will explain what data Travex collects (account details and
        device telemetry), how each tenant&apos;s data is isolated, and how long
        it is retained.
      </p>
    </LegalPage>
  );
}
