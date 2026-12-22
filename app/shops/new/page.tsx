import type { Metadata } from "next";
import { Shell } from "@/components/Shell";
import { ShopForm } from "@/components/ShopForm";
import { pageStore } from "@/lib/server";

export const metadata: Metadata = { title: "Add shop" };
export default async function Page() {
  const { depotLat: lat, depotLng: lng } = (await pageStore()).settings();
  return <Shell title="Add shop"><ShopForm shop={null} centre={{ lat, lng }} /></Shell>;
}
