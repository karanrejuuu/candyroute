import type { Metadata } from "next";
import Link from "next/link";
import { Shell } from "@/components/Shell";
import { ImportForm } from "@/components/forms";
import { pageStore } from "@/lib/server";

export const metadata: Metadata = { title: "Add a list of shops" };
export default async function Page() {
  await pageStore();
  return <Shell title="Add a list of shops"><ImportForm /><p><Link href="/shops">Back to shops</Link></p></Shell>;
}
