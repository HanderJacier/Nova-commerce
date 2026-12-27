"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import { API_URL, apiJson, formatCurrency, getOrderStatusLabel, useCommerceResource, useStoredValue } from "../../commerce-client";

type Metrics = {
  orders: number;
  delivered_orders: number;
  cancelled_orders: number;
  items_subtotal: number;
  discounts: number;
  shipping: number;
  revenue: number;
};

type SalesReport = {
  range: { from: string; to: string };
  summary: Metrics & { by_status: Record<string, number> };
  daily: Array<Metrics & { date: string }>;
  top_products: Array<{ product_id: number | null; name: string; units: number; items_subtotal: number }>;
};

function shortDate(value: string) {
  const [, month, day] = value.split("-");
  return `${day}/${month}`;
}

function RevenueChart({ daily }: { daily: SalesReport["daily"] }) {
  const maximum = Math.max(...daily.map((day) => day.revenue), 0);
  return (
    <>
      {maximum > 0 ? <div className="report-chart" aria-hidden="true">
        {daily.map((day) => (
          <div className="report-chart-column" key={day.date} title={`${shortDate(day.date)} · ${formatCurrency(day.revenue)}`}>
            <div className="report-chart-track"><span style={{ height: `${100 * day.revenue / maximum}%` }} /></div>
            <span className="report-chart-date">{shortDate(day.date)}</span>
          </div>
        ))}
      </div> : <p className="report-empty">Chưa có doanh thu từ đơn đã giao trong khoảng này.</p>}
      <details className="report-data">
        <summary>Xem số liệu theo ngày</summary>
        <DailyTable rows={daily} />
      </details>
    </>
  );
}

function DailyTable({ rows }: { rows: SalesReport["daily"] }) {
  return (
    <div className="report-table-scroll">
      <table className="report-table">
        <thead><tr><th scope="col">Ngày</th><th scope="col">Số đơn</th><th scope="col">Đã giao</th><th scope="col">Đã hủy</th><th scope="col">Doanh thu</th></tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.date}><th scope="row">{shortDate(row.date)}</th><td>{row.orders}</td><td>{row.delivered_orders}</td><td>{row.cancelled_orders}</td><td>{formatCurrency(row.revenue)}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function SalesReportPage() {
  const token = useStoredValue("nova_token");
  const [query, setQuery] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const resource = useCommerceResource<{ data: SalesReport }>(`/admin/reports/sales${query}`, token);
  const report = resource.data?.data;

  function applyRange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const params = new URLSearchParams({ from: String(values.get("from")), to: String(values.get("to")) });
    const nextQuery = `?${params}`;
    setExportError("");
    if (query === nextQuery) resource.refresh();
    else setQuery(nextQuery);
  }

  async function download() {
    if (exporting || !report) return;
    setExporting(true);
    setExportError("");
    try {
      const params = new URLSearchParams({ from: report.range.from, to: report.range.to });
      const response = await fetch(`${API_URL}/admin/reports/sales.csv?${params}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: "text/csv" },
      });
      if (!response.ok) await apiJson(response);
      const url = URL.createObjectURL(await response.blob());
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = `nova-sales-${report.range.from}-${report.range.to}.csv`;
        document.body.append(link);
        link.click();
        link.remove();
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "Không thể xuất báo cáo.");
    } finally {
      setExporting(false);
    }
  }

  const inputValues = new URLSearchParams(query);
  const summary = report?.summary;
  return (
    <main className="commerce-page sales-report">
      <Link className="catalog-back" href="/admin">← Quản trị</Link>
      <header className="commerce-heading">
        <div><h1>Báo cáo bán hàng</h1><p>Theo ngày đặt đơn · Giờ Việt Nam</p></div>
        {token && <button className="report-button" type="button" onClick={download} disabled={!report || resource.loading || exporting}>
          {exporting ? "Đang xuất…" : "Xuất CSV"}
        </button>}
      </header>
      {!token ? <p>Vui lòng <Link className="catalog-back" href="/">đăng nhập</Link> bằng tài khoản quản trị.</p> : (
        <>
          <form className="report-filters" key={report ? `${report.range.from}:${report.range.to}` : query} onSubmit={applyRange}>
            <label>Từ ngày<input name="from" type="date" defaultValue={report?.range.from ?? inputValues.get("from") ?? ""} required /></label>
            <label>Đến ngày<input name="to" type="date" defaultValue={report?.range.to ?? inputValues.get("to") ?? ""} required /></label>
            <button className="report-button" type="submit" disabled={resource.loading}>Áp dụng</button>
          </form>
          {exportError && <p className="checkout-error" role="alert">{exportError}</p>}
          {resource.error && <p className="checkout-error" role="alert">{resource.error}</p>}
          {resource.loading && <p className="report-loading" role="status">Đang tải báo cáo…</p>}
          {report && summary && (
            <>
              <dl className="report-metrics">
                <div><dt>Doanh thu đã giao</dt><dd>{formatCurrency(summary.revenue)}</dd></div>
                <div><dt>Đơn đã tạo</dt><dd>{summary.orders}</dd></div>
                <div><dt>Đơn đã giao</dt><dd>{summary.delivered_orders}</dd></div>
                <div><dt>Đơn đã hủy</dt><dd>{summary.cancelled_orders}</dd></div>
              </dl>
              <div className="report-split">
                <section className="commerce-panel">
                  <h2>Doanh thu theo ngày</h2>
                  <RevenueChart daily={report.daily} />
                </section>
                <section className="commerce-panel">
                  <h2>Đối soát doanh thu</h2>
                  <dl className="report-breakdown">
                    <div><dt>Tiền hàng</dt><dd>{formatCurrency(summary.items_subtotal)}</dd></div>
                    <div><dt>Giảm giá</dt><dd>−{formatCurrency(summary.discounts)}</dd></div>
                    <div><dt>Phí vận chuyển</dt><dd>{formatCurrency(summary.shipping)}</dd></div>
                    <div><dt>Doanh thu đã giao</dt><dd>{formatCurrency(summary.revenue)}</dd></div>
                  </dl>
                </section>
                <section className="commerce-panel">
                  <h2>Sản phẩm bán chạy</h2>
                  {!report.top_products.length ? <p className="report-empty">Chưa có sản phẩm đã giao trong khoảng này.</p> : (
                    <div className="report-table-scroll">
                      <table className="report-table">
                        <thead><tr><th scope="col">Sản phẩm</th><th scope="col">Đã giao</th><th scope="col">Tiền hàng</th></tr></thead>
                        <tbody>
                          {report.top_products.map((item) => (
                            <tr key={`${item.product_id}-${item.name}`}><th scope="row">{item.name}</th><td>{item.units}</td><td>{formatCurrency(item.items_subtotal)}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
                <section className="commerce-panel">
                  <h2>Trạng thái đơn hàng</h2>
                  <dl className="report-breakdown">
                    {Object.entries(summary.by_status).map(([status, count]) => (
                      <div key={status}><dt>{getOrderStatusLabel(status)}</dt><dd>{count}</dd></div>
                    ))}
                  </dl>
                </section>
              </div>
            </>
          )}
        </>
      )}
    </main>
  );
}
