import { Suspense } from "react";
import OrderDetailPage from "../../../orders/order-detail";

async function Order({ params }: PageProps<"/admin/orders/[id]">) {
  const { id } = await params;
  return <OrderDetailPage key={id} id={id} admin />;
}

export default function Page(props: PageProps<"/admin/orders/[id]">) {
  return <Suspense fallback={<p className="commerce-page">Đang tải đơn hàng…</p>}><Order {...props} /></Suspense>;
}
