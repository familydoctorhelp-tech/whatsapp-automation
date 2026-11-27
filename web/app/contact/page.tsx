import type { Metadata } from "next";
import { PolicyPage } from "@/components/PolicyPage";
import { POLICIES } from "@/lib/policies";

export const metadata: Metadata = { title: POLICIES.contact.title };

export default function ContactPage() {
  return <PolicyPage which="contact" />;
}
