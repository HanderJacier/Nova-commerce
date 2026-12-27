"use client";

import Link from "next/link";
import { type FormEvent, useRef, useState } from "react";
import { API_URL, apiJson, formatOrderDate, useCommerceResource, useStoredValue } from "../../commerce-client";

type Movement = { id: number; stock_before: number; stock_after: number; order_id: number | null; reason: string; note: string | null; actor: { name: string } | null; created_at: string };
type Inventory = { product: { id: number; name: string; stock: number }; data: { data: Movement[]; current_page: number; last_page: number } };
const reasons: Record<string, string> = { opening: "Tồn đầu kỳ", adjustment: "Điều chỉnh", order_placed: "Đặt hàng", order_cancelled: "Hủy đơn" };

export default function Inventory({ id }: { id: string }) {
  const token = useStoredValue("nova_token");
  const [page, setPage] = useState(1);
  const endpoint = `/admin/products/${encodeURIComponent(id)}/inventory`;
  const { data, loading, error, refresh } = useCommerceResource<Inventory>(`${endpoint}?page=${page}`, token);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string }>();
  const inFlight = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const delta = Number(values.get("delta"));
    if (!Number.isInteger(delta) || !delta) {
      setFeedback({ error: true, text: "Nhập số lượng thay đổi khác 0." });
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setFeedback(undefined);
    try {
      await apiJson(await fetch(`${API_URL}${endpoint}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ delta, note: values.get("note") }),
      }));
      form.reset();
      setFeedback({ error: false, text: "Đã cập nhật tồn kho." });
      setPage(1);
      refresh();
    } catch (error) {
      setFeedback({ error: true, text: error instanceof Error ? error.message : "Không thể điều chỉnh tồn kho." });
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return (
    <main className="commerce-page">
      <Link className="catalog-back" href="/admin">← Quản lý sản phẩm</Link>
      <header className="commerce-heading"><div><h1>{data?.product.name ?? "Quản lý tồn kho"}</h1>{data && <p>Tồn hiện tại <strong>{data.product.stock}</strong></p>}</div></header>
      {!token ? <p>Vui lòng <Link className="catalog-back" href="/">đăng nhập</Link> bằng tài khoản quản trị.</p>
        : error ? <p role="alert">{error}</p>
        : !data ? <p role="status">Đang tải tồn kho…</p>
        : <div className="commerce-split">
          <section className="commerce-panel">
            <div className="commerce-panel-heading"><h2>Lịch sử tồn kho</h2><button type="button" onClick={refresh} disabled={loading}>Làm mới</button></div>
            {!data.data.data.length ? <p>Chưa có biến động được ghi nhận.</p> : <ol className="order-timeline">
              {data.data.data.map((movement) => {
                const delta = movement.stock_after - movement.stock_before;
                return <li key={movement.id}>
                  <div className="commerce-panel-heading"><strong>{reasons[movement.reason] ?? movement.reason}</strong><strong>{delta > 0 ? "+" : ""}{delta}</strong></div>
                  <span>{movement.stock_before} → {movement.stock_after}{movement.actor && ` · ${movement.actor.name}`}</span>
                  <time dateTime={movement.created_at}>{formatOrderDate(movement.created_at)}</time>
                  {movement.note && <span>{movement.note}</span>}
                  {movement.order_id && <Link className="catalog-back" href={`/admin/orders/${movement.order_id}`}>Đơn #{movement.order_id} →</Link>}
                </li>;
              })}
            </ol>}
            {data.data.last_page > 1 && <nav className="commerce-panel-heading" aria-label="Phân trang tồn kho">
              <button type="button" disabled={loading || page <= 1} onClick={() => setPage(page - 1)}>Trang trước</button>
              <span>{page} / {data.data.last_page}</span>
              <button type="button" disabled={loading || page >= data.data.last_page} onClick={() => setPage(page + 1)}>Trang sau</button>
            </nav>}
          </section>
          <section className="commerce-panel">
            <h2>Điều chỉnh số lượng</h2>
            <form className="inventory-form" onSubmit={submit}>
              <label>Số lượng thay đổi<input name="delta" type="number" step="1" required aria-describedby="inventory-hint" /></label>
              <p id="inventory-hint">Nhập số dương để tăng, số âm để giảm.</p>
              <label>Lý do<textarea name="note" rows={3} required maxLength={255} /></label>
              {feedback && <p role={feedback.error ? "alert" : "status"} className={feedback.error ? "checkout-error" : undefined}>{feedback.text}</p>}
              <button className="checkout-button" type="submit" disabled={saving || loading}>{saving ? "Đang lưu…" : "Lưu điều chỉnh"}</button>
            </form>
          </section>
        </div>}
    </main>
  );
}
