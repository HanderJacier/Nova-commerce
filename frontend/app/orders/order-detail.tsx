"use client";

import Link from "next/link";
import { useState } from "react";
import { API_URL, apiJson, formatCurrency, formatOrderDate, getOrderStatusLabel, useCommerceResource, useStoredValue } from "../commerce-client";

type OrderDetail = {
  id: number;
  status: string;
  created_at: string;
  customer_name: string;
  phone: string;
  shipping_address: string;
  note: string | null;
  subtotal: number | string;
  shipping_fee: number | string;
  promotion_code?: string | null;
  discount_total?: number | string;
  total: number | string;
  items: { id: number; product_name: string; quantity: number; line_total: number | string }[];
  status_events: { id: number; status: string; created_at: string }[];
};

export default function OrderDetailPage({ id, admin = false }: { id: string; admin?: boolean }) {
  const token = useStoredValue("nova_token");
  const resource = useCommerceResource<{ data: OrderDetail }>(`${admin ? "/admin" : ""}/orders/${encodeURIComponent(id)}`, token);
  const [cancelling, setCancelling] = useState(false);
  const [actionError, setActionError] = useState("");
  const order = resource.data?.data;

  async function cancelOrder() {
    if (cancelling || !window.confirm("Bạn muốn hủy đơn này?")) return;
    setCancelling(true);
    setActionError("");
    try {
      await apiJson(await fetch(`${API_URL}/orders/${encodeURIComponent(id)}/cancel`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      }));
      resource.refresh();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Không thể hủy đơn.");
    } finally {
      setCancelling(false);
    }
  }

  return (
    <main className="commerce-page">
      <Link className="catalog-back" href={admin ? "/admin" : "/orders"}>← {admin ? "Quản trị" : "Đơn hàng của tôi"}</Link>
      <header className="commerce-heading">
        <div><h1>Đơn hàng #{id}</h1>{order && <p>Đặt ngày {formatOrderDate(order.created_at)}</p>}</div>
        {order && <span className={`order-status order-status-${order.status}`}>{getOrderStatusLabel(order.status)}</span>}
      </header>
      {!token ? <p>Vui lòng <Link className="catalog-back" href="/">đăng nhập tại cửa hàng</Link> để xem đơn.</p>
        : resource.loading && !order ? <p role="status">Đang tải đơn hàng…</p>
        : resource.error ? <p role="alert">{resource.error}</p>
        : order && (
          <div className="commerce-split">
            <section className="commerce-panel">
              <div className="commerce-panel-heading"><h2>Tiến độ đơn hàng</h2><button type="button" onClick={resource.refresh} disabled={resource.loading}>Làm mới</button></div>
              <ol className="order-timeline">
                {order.status_events[0]?.status !== "pending" && (
                  <li><strong>Đã đặt hàng</strong><time dateTime={order.created_at}>{formatOrderDate(order.created_at)}</time></li>
                )}
                {order.status_events.map((event) => (
                  <li key={event.id}><strong>{getOrderStatusLabel(event.status)}</strong><time dateTime={event.created_at}>{formatOrderDate(event.created_at)}</time></li>
                ))}
              </ol>
              {!order.status_events.length && <p>Đơn này được tạo trước khi hệ thống bắt đầu lưu lịch sử trạng thái.</p>}
              {actionError && <p className="checkout-error" role="alert">{actionError}</p>}
              {!admin && order.status === "pending" && (
                <button className="cancel-order-button" type="button" disabled={cancelling || resource.loading} onClick={cancelOrder}>
                  {cancelling ? "Đang hủy…" : "Hủy đơn hàng"}
                </button>
              )}
            </section>
            <section className="commerce-panel">
              <h2>Thông tin giao hàng</h2>
              <p>{order.customer_name} · {order.phone}</p>
              <p>{order.shipping_address}</p>
              {order.note && <p>Ghi chú: {order.note}</p>}
              <ul className="commerce-line-items">
                {order.items.map((item) => <li key={item.id}><span>{item.product_name} × {item.quantity}</span><strong>{formatCurrency(item.line_total)}</strong></li>)}
              </ul>
              <div className="totals">
                <p><span>Tạm tính</span><strong>{formatCurrency(order.subtotal)}</strong></p>
                <p><span>Vận chuyển</span><strong>{Number(order.shipping_fee) ? formatCurrency(order.shipping_fee) : "Miễn phí"}</strong></p>
                {order.promotion_code && <p className="promotion-savings"><span>Ưu đãi {order.promotion_code}</span><strong>−{formatCurrency(order.discount_total ?? 0)}</strong></p>}
                <p className="total"><span>Tổng cộng</span><strong>{formatCurrency(order.total)}</strong></p>
              </div>
            </section>
          </div>
        )}
    </main>
  );
}
