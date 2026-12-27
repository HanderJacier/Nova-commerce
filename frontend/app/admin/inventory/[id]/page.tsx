import { Suspense } from "react";
import Inventory from "../inventory";

async function InventoryProduct({ params }: PageProps<"/admin/inventory/[id]">) {
  const { id } = await params;
  return <Inventory id={id} key={id} />;
}

export default function Page(props: PageProps<"/admin/inventory/[id]">) {
  return <Suspense fallback={<p className="commerce-page">Đang tải tồn kho…</p>}><InventoryProduct {...props} /></Suspense>;
}
