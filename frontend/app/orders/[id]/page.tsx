import { Suspense } from "react";
import OrderDetailPage from "../order-detail";

async function Order({ params }: PageProps<"/orders/[id]">) {
  const { id } = await params;
  return <OrderDetailPage key={id} id={id} />;
}

export default function Page(props: PageProps<"/orders/[id]">) {
  return <Suspense fallback={<p className="commerce-page">Đang tải đơn hàng…</p>}><Order {...props} /></Suspense>;
}
