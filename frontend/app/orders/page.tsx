"use client";

import Link from "next/link";
import { formatCurrency, formatOrderDate, getOrderStatusLabel, useCommerceResource, useStoredValue } from "../commerce-client";

type OrderListItem = { id: number; status: string; total: string | number; created_at: string; items: { id: number; product_name: string; quantity: number }[] };

export default function OrdersPage() {
  const token = useStoredValue("nova_token");
  const { data, error, loading } = useCommerceResource<{ data: OrderListItem[] }>("/orders", token);

  return (
    <main className="commerce-page">
      <Link className="catalog-back" href="/products">← Tiếp tục mua sắm</Link>
      <header className="commerce-heading"><h1>Đơn hàng của tôi</h1></header>
      {!token ? <p>Vui lòng <Link className="catalog-back" href="/">đăng nhập tại cửa hàng</Link> để xem đơn.</p>
        : loading ? <p role="status">Đang tải đơn hàng…</p>
        : error ? <p role="alert">{error}</p>
        : !data?.data.length ? <p>Bạn chưa có đơn hàng nào.</p>
        : <div className="commerce-order-list">
          {data.data.map((order) => <article className="commerce-panel" key={order.id}>
            <div className="commerce-panel-heading"><h2>Đơn #{order.id}</h2><span className={`order-status order-status-${order.status}`}>{getOrderStatusLabel(order.status)}</span></div>
            <p>{formatOrderDate(order.created_at)}</p>
            <ul className="commerce-line-items">{order.items.map((item) => <li key={item.id}>{item.product_name} × {item.quantity}</li>)}</ul>
            <div className="commerce-panel-heading"><Link className="catalog-back" href={`/orders/${order.id}`}>Theo dõi đơn →</Link><strong>{formatCurrency(order.total)}</strong></div>
          </article>)}
        </div>}
    </main>
  );
}
