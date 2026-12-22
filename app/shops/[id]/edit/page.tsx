import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Shell } from "@/components/Shell";
import { ShopForm } from "@/components/ShopForm";
import { pageStore } from "@/lib/server";

export const metadata: Metadata = { title: "Edit shop" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const s = await pageStore();
  const id = Number((await params).id);
  const shop = s.views(true).find((v) => v.id === id);
  if (!shop) notFound();
  const { depotLat: lat, depotLng: lng } = s.settings();
  return <Shell title={`Edit ${shop.name}`}><ShopForm shop={shop} centre={{ lat, lng }} /></Shell>;
}
