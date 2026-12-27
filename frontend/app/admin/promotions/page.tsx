"use client";

import Link from "next/link";
import { type FormEvent, useRef, useState } from "react";
import { API_URL, apiJson, formatCurrency, formatOrderDate, useCommerceResource, useStoredValue } from "../../commerce-client";

type Promotion = {
  id: number;
  code: string;
  type: "percent" | "fixed";
  value: number;
  minimum_subtotal: number;
  usage_limit: number | null;
  used_count: number;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
};

type PromotionPage = { data: Promotion[]; current_page: number; last_page: number };

function dateInputValue(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.valueOf() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function PromotionForm({ promotion, saving, onSubmit }: {
  promotion: Promotion | null;
  saving: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const [type, setType] = useState(promotion?.type ?? "percent");
  return (
    <form className="inventory-form" onSubmit={onSubmit}>
      <fieldset disabled={saving}>
        <label>Mã ưu đãi<input name="code" required readOnly={Boolean(promotion)} defaultValue={promotion?.code ?? ""} pattern={"[A-Za-z0-9_\\x2D]{3,32}"} maxLength={32} autoCapitalize="characters" /></label>
        <label>Hình thức<select name="type" value={type} onChange={(event) => setType(event.target.value === "fixed" ? "fixed" : "percent")}>
          <option value="percent">Giảm theo phần trăm</option><option value="fixed">Giảm số tiền cố định</option>
        </select></label>
        <label>{type === "percent" ? "Mức giảm (%)" : "Mức giảm (₫)"}
          <input name="value" type="number" step="1" min="1" max={type === "percent" ? 100 : 9999999999} required defaultValue={promotion?.value} />
        </label>
        <label>Giá trị giỏ tối thiểu (₫)<input name="minimum_subtotal" type="number" step="1" min="0" max="9999999999" required defaultValue={promotion?.minimum_subtotal ?? 0} /></label>
        <label>Giới hạn lượt dùng<input name="usage_limit" type="number" step="1" min={Math.max(1, promotion?.used_count ?? 0)} max="1000000000" defaultValue={promotion?.usage_limit ?? ""} placeholder="Không giới hạn" /></label>
        <div className="promotion-dates">
          <label>Bắt đầu<input name="starts_at" type="datetime-local" defaultValue={dateInputValue(promotion?.starts_at)} /></label>
          <label>Kết thúc<input name="ends_at" type="datetime-local" defaultValue={dateInputValue(promotion?.ends_at)} /></label>
        </div>
        <label className="promotion-active"><input name="is_active" type="checkbox" defaultChecked={promotion?.is_active ?? true} /> Cho phép sử dụng</label>
        <button className="checkout-button" type="submit" disabled={saving}>{saving ? "Đang lưu…" : promotion ? "Lưu thay đổi" : "Tạo mã ưu đãi"}</button>
      </fieldset>
    </form>
  );
}

export default function AdminPromotionsPage() {
  const token = useStoredValue("nova_token");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Promotion | null>(null);
  const [formVersion, setFormVersion] = useState(0);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string }>();
  const inFlight = useRef(false);
  const resource = useCommerceResource<{ data: PromotionPage }>(`/admin/promotions?page=${page}`, token);
  const list = resource.data?.data;

  function edit(promotion: Promotion | null) {
    setEditing(promotion);
    setFormVersion((value) => value + 1);
    setFeedback(undefined);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || inFlight.current) return;
    const values = new FormData(event.currentTarget);
    const payload = {
      code: String(values.get("code")).trim().toUpperCase(),
      type: values.get("type"),
      value: Number(values.get("value")),
      minimum_subtotal: Number(values.get("minimum_subtotal")),
      usage_limit: values.get("usage_limit") ? Number(values.get("usage_limit")) : null,
      starts_at: values.get("starts_at") ? new Date(String(values.get("starts_at"))).toISOString() : null,
      ends_at: values.get("ends_at") ? new Date(String(values.get("ends_at"))).toISOString() : null,
      is_active: values.has("is_active"),
    };
    inFlight.current = true;
    setSaving(true);
    setFeedback(undefined);
    try {
      const response = await fetch(`${API_URL}/admin/promotions${editing ? `/${editing.id}` : ""}`, {
        method: editing ? "PUT" : "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await apiJson<{ data: Promotion }>(response);
      if (!editing) setPage(1);
      edit(null);
      setFeedback({ error: false, text: `Đã lưu mã ${result.data.code}.` });
      resource.refresh();
    } catch (error) {
      setFeedback({ error: true, text: error instanceof Error ? error.message : "Không thể lưu mã ưu đãi." });
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return (
    <main className="commerce-page">
      <Link className="catalog-back" href="/admin">← Quản trị</Link>
      <header className="commerce-heading"><h1>Chương trình ưu đãi</h1></header>
      {!token ? <p>Vui lòng <Link className="catalog-back" href="/">đăng nhập</Link> bằng tài khoản quản trị.</p>
        : resource.error ? <p role="alert">{resource.error}</p>
        : !list ? <p role="status">Đang tải ưu đãi…</p>
        : <div className="commerce-split">
          <section className="commerce-panel">
            <h2>Mã ưu đãi</h2>
            {list.data.length ? <ul className="promotion-list">
              {list.data.map((promotion) => <li key={promotion.id}>
                <div className="commerce-panel-heading">
                  <strong>{promotion.code}</strong>
                  <span className={`admin-product-status ${promotion.is_active ? "is-active" : "is-inactive"}`}>{promotion.is_active ? "Đã bật" : "Đã tắt"}</span>
                  <button type="button" disabled={saving} onClick={() => edit(promotion)}>Chỉnh sửa</button>
                </div>
                <p>Giảm {promotion.type === "percent" ? `${promotion.value}%` : formatCurrency(promotion.value)} · Giỏ từ {formatCurrency(promotion.minimum_subtotal)}</p>
                <p>Đã dùng {promotion.used_count}{promotion.usage_limit !== null && ` / ${promotion.usage_limit}`}{promotion.ends_at && ` · Hết hạn ${formatOrderDate(promotion.ends_at)}`}</p>
              </li>)}
            </ul> : <p>Chưa có mã ưu đãi.</p>}
            {list.last_page > 1 && <nav className="commerce-panel-heading" aria-label="Phân trang mã ưu đãi">
              <button type="button" disabled={resource.loading || page <= 1} onClick={() => setPage(page - 1)}>Trang trước</button>
              <span>{list.current_page} / {list.last_page}</span>
              <button type="button" disabled={resource.loading || page >= list.last_page} onClick={() => setPage(page + 1)}>Trang sau</button>
            </nav>}
          </section>
          <section className="commerce-panel">
            <div className="commerce-panel-heading">
              <h2>{editing ? `Chỉnh sửa ${editing.code}` : "Tạo mã mới"}</h2>
              {editing && <button type="button" disabled={saving} onClick={() => edit(null)}>Quay lại tạo mã</button>}
            </div>
            {feedback && <p role={feedback.error ? "alert" : "status"} className={feedback.error ? "checkout-error" : undefined}>{feedback.text}</p>}
            <PromotionForm key={formVersion} promotion={editing} saving={saving} onSubmit={save} />
          </section>
        </div>}
    </main>
  );
}
