import type { Metadata } from "next";
import { PolicyPage } from "@/components/PolicyPage";
import { POLICIES } from "@/lib/policies";

export const metadata: Metadata = { title: POLICIES.terms.title };

export default function TermsPage() {
  return <PolicyPage which="terms" />;
}
