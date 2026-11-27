import type { Metadata } from "next";
import { PolicyPage } from "@/components/PolicyPage";
import { POLICIES } from "@/lib/policies";

export const metadata: Metadata = { title: POLICIES.refund.title };

export default function RefundPage() {
  return <PolicyPage which="refund" />;
}
