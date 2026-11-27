import type { Metadata } from "next";
import { PolicyPage } from "@/components/PolicyPage";
import { POLICIES } from "@/lib/policies";

export const metadata: Metadata = { title: POLICIES.privacy.title };

export default function PrivacyPage() {
  return <PolicyPage which="privacy" />;
}
