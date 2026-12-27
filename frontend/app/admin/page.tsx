"use client";

import { type FormEvent, useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";

type Category = {
  id: number;
  name: string;
};

type AdminProduct = {
  id: number;
  category_id: number | null;
  category: Category | null;
  name: string;
  slug: string;
  description: string | null;
  price: string;
  stock: number;
  image_url: string | null;
  is_active: boolean;
  updated_at: string;
};

type ProductSummary = {
  total_products: number;
  active_products: number;
  low_stock_products: number;
  stock_units: number;
};

type ProductPage = {
  data: AdminProduct[];
  current_page: number;
  last_page: number;
  total: number;
};

type AdminProductsResponse = {
  data: ProductPage;
  summary: ProductSummary;
};

type OrderStatus = "pending" | "confirmed" | "processing" | "shipped" | "delivered" | "cancelled";

type AdminOrder = {
  id: number;
  status: OrderStatus;
  total: number | string;
  customer_name: string;
  phone: string;
  shipping_address: string;
  note: string | null;
  created_at: string;
  user: { name: string; email: string } | null;
  items: Array<{ id: number; product_name: string; quantity: number }>;
};

type OrderSummary = {
  total_orders: number;
  pending_orders: number;
  fulfillment_orders: number;
  delivered_revenue: number | string;
};

type OrderPage = {
  data: AdminOrder[];
  current_page: number;
  last_page: number;
  total: number;
};

type AdminOrdersResponse = {
  data: OrderPage;
  summary: OrderSummary;
};

type ProductForm = {
  name: string;
  category_id: string;
  description: string;
  price: string;
  stock: string;
  image_url: string;
  is_active: boolean;
};

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000/api";
const EMPTY_FORM: ProductForm = {
  name: "",
  category_id: "",
  description: "",
  price: "",
  stock: "0",
  image_url: "",
  is_active: true,
};
const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: "Chờ xác nhận",
  confirmed: "Đã xác nhận",
  processing: "Đang xử lý",
  shipped: "Đang giao",
  delivered: "Đã giao",
  cancelled: "Đã hủy",
};
const ORDER_STATUS_OPTIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["processing", "cancelled"],
  processing: ["shipped"],
  shipped: ["delivered"],
  delivered: [],
  cancelled: [],
};
const STORAGE_EVENT = "nova-storage-change";

function subscribeToStorage(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(STORAGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(STORAGE_EVENT, callback);
  };
}

function useStoredToken() {
  return useSyncExternalStore(
    subscribeToStorage,
    () => window.localStorage.getItem("nova_token") ?? "",
    () => "",
  );
}

async function apiJson<T>(response: Response): Promise<T> {
  const payload: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const message =
      payload && typeof payload === "object" && "message" in payload &&
      typeof payload.message === "string"
        ? payload.message
        : `Yêu cầu thất bại (${response.status}).`;
    throw new Error(message);
  }
  if (!payload || typeof payload !== "object") {
    throw new Error("API trả về dữ liệu không hợp lệ.");
  }
  return payload as T;
}

function formatCurrency(value: number | string) {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(Number(value));
}

function formatAdminDate(value: string) {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export default function AdminPage() {
  const token = useStoredToken();
  const [accessStatus, setAccessStatus] = useState<"checking" | "allowed" | "denied">("checking");
  const [verifiedToken, setVerifiedToken] = useState("");
  const [accessMessage, setAccessMessage] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [dashboard, setDashboard] = useState<AdminProductsResponse | null>(null);
  const [ordersDashboard, setOrdersDashboard] = useState<AdminOrdersResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<"products" | "orders">("products");
  const [search, setSearch] = useState("");
  const [orderStatusFilter, setOrderStatusFilter] = useState("");
  const [orderStatusSelections, setOrderStatusSelections] = useState<Record<number, OrderStatus>>({});
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);
  const [pageError, setPageError] = useState("");
  const [notice, setNotice] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<AdminProduct | null>(null);
  const [productForm, setProductForm] = useState<ProductForm>(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [updatingOrderId, setUpdatingOrderId] = useState<number | null>(null);

  const isAuthorized = token !== "" && verifiedToken === token && accessStatus === "allowed";

  useEffect(() => {
    let active = true;
    if (!token) return () => { active = false; };

    fetch(`${API_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(apiJson<{ user: { is_admin: boolean } }>)
      .then(({ user }) => {
        if (!active) return;
        setVerifiedToken(token);
        if (!user.is_admin) {
          setAccessMessage("Tài khoản hiện tại không có quyền quản trị.");
          setAccessStatus("denied");
          return;
        }
        setAccessStatus("allowed");
      })
      .catch((error: unknown) => {
        if (!active) return;
        setVerifiedToken(token);
        setAccessMessage(error instanceof Error ? error.message : "Không thể xác minh quyền quản trị.");
        setAccessStatus("denied");
      });

    return () => { active = false; };
  }, [token]);

  useEffect(() => {
    if (!isAuthorized || activeTab !== "products") return;
    const controller = new AbortController();
    fetch(`${API_URL}/categories`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then(apiJson<{ data: Category[] }>)
      .then((result) => setCategories(result.data))
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setPageError(error instanceof Error ? error.message : "Không tải được danh mục.");
      });
    return () => controller.abort();
  }, [activeTab, isAuthorized, token]);

  useEffect(() => {
    if (!isAuthorized || activeTab !== "products") return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      const query = new URLSearchParams({ page: String(page) });
      if (search.trim()) query.set("search", search.trim());
      setLoading(true);
      setPageError("");
      fetch(`${API_URL}/admin/products?${query}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      })
        .then(apiJson<AdminProductsResponse>)
        .then((result) => setDashboard(result))
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === "AbortError") return;
          setPageError(error instanceof Error ? error.message : "Không tải được sản phẩm.");
        })
        .finally(() => setLoading(false));
    }, 180);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [activeTab, isAuthorized, page, refreshKey, search, token]);

  useEffect(() => {
    if (!isAuthorized || activeTab !== "orders") return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      const query = new URLSearchParams({ page: String(page) });
      if (search.trim()) query.set("search", search.trim());
      if (orderStatusFilter) query.set("status", orderStatusFilter);
      setLoading(true);
      setPageError("");
      fetch(`${API_URL}/admin/orders?${query}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      })
        .then(apiJson<AdminOrdersResponse>)
        .then((result) => setOrdersDashboard(result))
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === "AbortError") return;
          setPageError(error instanceof Error ? error.message : "Không tải được đơn hàng.");
        })
        .finally(() => setLoading(false));
    }, 180);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [activeTab, isAuthorized, orderStatusFilter, page, refreshKey, search, token]);

  function startCreate() {
    setEditingProduct(null);
    setProductForm(EMPTY_FORM);
    setFormError("");
    setFormOpen(true);
  }

  function startEdit(product: AdminProduct) {
    setEditingProduct(product);
    setProductForm({
      name: product.name,
      category_id: product.category_id ? String(product.category_id) : "",
      description: product.description ?? "",
      price: String(product.price),
      stock: String(product.stock),
      image_url: product.image_url ?? "",
      is_active: product.is_active,
    });
    setFormError("");
    setFormOpen(true);
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;

    setSaving(true);
    setFormError("");
    const payload = {
      name: productForm.name.trim(),
      category_id: productForm.category_id ? Number(productForm.category_id) : null,
      description: productForm.description.trim() || null,
      price: Number(productForm.price),
      ...(!editingProduct && { stock: Number(productForm.stock) }),
      image_url: productForm.image_url.trim() || null,
      is_active: productForm.is_active,
    };

    try {
      const endpoint = editingProduct
        ? `${API_URL}/admin/products/${editingProduct.id}`
        : `${API_URL}/admin/products`;
      const response = await fetch(endpoint, {
        method: editingProduct ? "PUT" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const result = await apiJson<{ data: AdminProduct }>(response);
      setNotice(editingProduct ? `Đã cập nhật ${result.data.name}.` : `Đã thêm ${result.data.name}.`);
      setFormOpen(false);
      setPage(1);
      setRefreshKey((current) => current + 1);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Không thể lưu sản phẩm.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteProduct(product: AdminProduct) {
    if (!token || !window.confirm(`Xóa sản phẩm "${product.name}"?`)) return;

    setDeletingId(product.id);
    setPageError("");
    try {
      const response = await fetch(`${API_URL}/admin/products/${product.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      await apiJson<{ message: string }>(response);
      setNotice(`Đã xóa ${product.name}.`);
      setPage(1);
      setRefreshKey((current) => current + 1);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "Không thể xóa sản phẩm.");
    } finally {
      setDeletingId(null);
    }
  }

  async function updateOrderStatus(order: AdminOrder) {
    if (!token) return;
    const nextStatus = orderStatusSelections[order.id] ?? ORDER_STATUS_OPTIONS[order.status][0];
    if (!nextStatus) return;
    if (nextStatus === "cancelled" && !window.confirm(`Hủy đơn hàng #${order.id}? Tồn kho sẽ được hoàn lại.`)) {
      return;
    }

    setUpdatingOrderId(order.id);
    setPageError("");
    try {
      const response = await fetch(`${API_URL}/admin/orders/${order.id}/status`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      const result = await apiJson<{ data: AdminOrder }>(response);
      setOrdersDashboard((current) => current && ({
        ...current,
        data: {
          ...current.data,
          data: current.data.data.map((item) => item.id === order.id ? result.data : item),
        },
      }));
      setOrderStatusSelections((current) => {
        const next = { ...current };
        delete next[order.id];
        return next;
      });
      setNotice(`Đơn hàng #${order.id}: ${ORDER_STATUS_LABELS[result.data.status]}.`);
      setRefreshKey((current) => current + 1);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "Không thể cập nhật đơn hàng.");
    } finally {
      setUpdatingOrderId(null);
    }
  }

  if (!token || (verifiedToken === token && accessStatus === "denied")) {
    return (
      <main className="admin-gate">
        <div className="admin-gate-card">
          <span className="brand-mark">N</span>
          <h1>Không thể truy cập</h1>
          <p>{accessMessage || "Đăng nhập bằng tài khoản quản trị để sử dụng trang này."}</p>
          <Link className="admin-primary-button" href="/">Về cửa hàng</Link>
        </div>
      </main>
    );
  }

  if (!isAuthorized) {
    return <main className="admin-gate"><p>Đang xác minh quyền truy cập...</p></main>;
  }

  const products = dashboard?.data.data ?? [];
  const adminOrders = ordersDashboard?.data.data ?? [];
  const productSummary = dashboard?.summary;
  const orderSummary = ordersDashboard?.summary;
  const pagination = activeTab === "products" ? dashboard?.data : ordersDashboard?.data;

  return (
    <div className="admin-shell">
      <header className="admin-topbar">
        <Link className="admin-brand" href="/">
          <span className="brand-mark">N</span>
          <span>NOVA <small>COMMERCE</small></span>
        </Link>
        <div className="admin-header-right">
          <span className="admin-role">QUẢN TRỊ VIÊN</span>
          <Link href="/">← Về cửa hàng</Link>
        </div>
      </header>

      <main className="admin-main">
        <nav className="admin-tabs" aria-label="Khu vực quản trị">
          <button className={activeTab === "products" ? "active" : ""} onClick={() => { setActiveTab("products"); setPage(1); setSearch(""); }}>
            Sản phẩm
          </button>
          <button className={activeTab === "orders" ? "active" : ""} onClick={() => { setActiveTab("orders"); setPage(1); setSearch(""); }}>
            Đơn hàng
            {(orderSummary?.pending_orders ?? 0) > 0 && <span>{orderSummary?.pending_orders}</span>}
          </button>
          <Link href="/admin/promotions">Ưu đãi</Link>
          <Link href="/admin/reports">Báo cáo</Link>
        </nav>

        <section className="admin-title-row">
          <div>
            <span className="admin-eyebrow">{activeTab === "products" ? "CATALOG · INVENTORY" : "SALES · FULFILLMENT"}</span>
            <h1>{activeTab === "products" ? "Quản lý sản phẩm" : "Quản lý đơn hàng"}</h1>
            <p>{activeTab === "products" ? "Kiểm soát danh mục, giá bán và tồn kho trong cửa hàng." : "Xác nhận đơn, theo dõi đóng gói và cập nhật giao hàng."}</p>
          </div>
          {activeTab === "products" && <button className="admin-primary-button" onClick={startCreate}>＋ Thêm sản phẩm</button>}
        </section>

        {notice && <button className="admin-notice" onClick={() => setNotice("")}>{notice}</button>}
        {pageError && <div className="admin-error" role="alert">{pageError}</div>}

        <section className="admin-stats" aria-label={activeTab === "products" ? "Tổng quan kho hàng" : "Tổng quan đơn hàng"}>
          {activeTab === "products" ? (
            <>
              <article><span>Tổng sản phẩm</span><strong>{productSummary?.total_products ?? "—"}</strong></article>
              <article><span>Đang kinh doanh</span><strong>{productSummary?.active_products ?? "—"}</strong></article>
              <article><span>Sắp hết hàng <small>(≤ 5)</small></span><strong>{productSummary?.low_stock_products ?? "—"}</strong></article>
              <article><span>Tổng tồn kho</span><strong>{productSummary?.stock_units ?? "—"} <small>đơn vị</small></strong></article>
            </>
          ) : (
            <>
              <article><span>Tổng đơn hàng</span><strong>{orderSummary?.total_orders ?? "—"}</strong></article>
              <article><span>Chờ xác nhận</span><strong>{orderSummary?.pending_orders ?? "—"}</strong></article>
              <article><span>Đang xử lý / giao</span><strong>{orderSummary?.fulfillment_orders ?? "—"}</strong></article>
              <article><span>Doanh thu đã giao</span><strong className="admin-revenue">{formatCurrency(orderSummary?.delivered_revenue ?? 0)}</strong></article>
            </>
          )}
        </section>

        {activeTab === "products" ? <section className="admin-panel">
          <div className="admin-panel-heading">
            <div>
              <span className="admin-eyebrow">PRODUCT CATALOG</span>
              <h2>Sản phẩm</h2>
            </div>
            <label className="admin-search">
              <span className="sr-only">Tìm sản phẩm</span>
              <input
                value={search}
                onChange={(event) => { setSearch(event.target.value); setPage(1); }}
                placeholder="Tìm theo tên hoặc mã..."
              />
            </label>
          </div>

          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Sản phẩm</th>
                  <th>Danh mục</th>
                  <th>Giá bán</th>
                  <th>Tồn kho</th>
                  <th>Trạng thái</th>
                  <th><span className="sr-only">Thao tác</span></th>
                </tr>
              </thead>
              <tbody>
                {products.map((product) => (
                  <tr key={product.id}>
                    <td>
                      <div className="admin-product-cell">
                        <span className="admin-product-mark">{product.name.slice(0, 1).toUpperCase()}</span>
                        <div><strong>{product.name}</strong><small>/{product.slug}</small></div>
                      </div>
                    </td>
                    <td>{product.category?.name ?? "Chưa phân loại"}</td>
                    <td>{formatCurrency(product.price)}</td>
                    <td>
                      <span className={product.stock <= 5 ? "admin-stock-low" : ""}>{product.stock}</span>
                    </td>
                    <td>
                      <span className={`admin-product-status ${product.is_active ? "is-active" : "is-inactive"}`}>
                        {product.is_active ? "Đang bán" : "Đã ẩn"}
                      </span>
                    </td>
                    <td className="admin-row-actions">
                      <Link className="catalog-back" href={`/admin/inventory/${product.id}`}>Tồn kho</Link>
                      <button onClick={() => startEdit(product)}>Sửa</button>
                      <button
                        className="admin-delete-button"
                        disabled={deletingId === product.id}
                        onClick={() => deleteProduct(product)}
                      >
                        {deletingId === product.id ? "Đang xóa..." : "Xóa"}
                      </button>
                    </td>
                  </tr>
                ))}
                {!loading && products.length === 0 && (
                  <tr><td className="admin-empty-row" colSpan={6}>Không tìm thấy sản phẩm phù hợp.</td></tr>
                )}
              </tbody>
            </table>
            {loading && <div className="admin-loading">Đang tải dữ liệu...</div>}
          </div>

          {pagination && pagination.last_page > 1 && (
            <div className="admin-pagination">
              <span>{pagination.total} sản phẩm · Trang {pagination.current_page}/{pagination.last_page}</span>
              <div>
                <button disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Trước</button>
                <button disabled={page >= pagination.last_page} onClick={() => setPage((current) => current + 1)}>Sau</button>
              </div>
            </div>
          )}
        </section> : (
          <section className="admin-panel">
            <div className="admin-panel-heading">
              <div>
                <span className="admin-eyebrow">ORDER QUEUE</span>
                <h2>Danh sách đơn</h2>
              </div>
              <div className="admin-order-filters">
                <label className="admin-search">
                  <span className="sr-only">Tìm đơn hàng hoặc khách hàng</span>
                  <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Tên, email, số điện thoại..." />
                </label>
                <select aria-label="Lọc trạng thái đơn hàng" value={orderStatusFilter} onChange={(event) => { setOrderStatusFilter(event.target.value); setPage(1); }}>
                  <option value="">Tất cả trạng thái</option>
                  {(Object.keys(ORDER_STATUS_LABELS) as OrderStatus[]).map((status) => (
                    <option key={status} value={status}>{ORDER_STATUS_LABELS[status]}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="admin-table-wrap">
              <table className="admin-table admin-orders-table">
                <thead>
                  <tr><th>Đơn / khách hàng</th><th>Sản phẩm</th><th>Ngày đặt</th><th>Tổng tiền</th><th>Trạng thái</th><th>Thao tác</th></tr>
                </thead>
                <tbody>
                  {adminOrders.map((order) => {
                    const nextStatuses = ORDER_STATUS_OPTIONS[order.status];
                    return (
                      <tr key={order.id}>
                        <td>
                          <div className="admin-order-customer">
                            <strong><Link className="catalog-back" href={`/admin/orders/${order.id}`}>#{order.id} · {order.customer_name}</Link></strong>
                            <span>{order.user?.email ?? "Tài khoản không còn tồn tại"}</span>
                            <span>{order.phone}</span>
                            <small>{order.shipping_address}</small>
                            {order.note && <small>Ghi chú: {order.note}</small>}
                          </div>
                        </td>
                        <td>
                          <div className="admin-order-items">
                            {order.items.map((item) => <span key={item.id}>{item.product_name} × {item.quantity}</span>)}
                          </div>
                        </td>
                        <td>{formatAdminDate(order.created_at)}</td>
                        <td><strong>{formatCurrency(order.total)}</strong></td>
                        <td><span className={`admin-product-status admin-order-status status-${order.status}`}>{ORDER_STATUS_LABELS[order.status]}</span></td>
                        <td>
                          {nextStatuses.length > 0 && (
                            <div className="admin-order-actions">
                              <select
                                aria-label={`Trạng thái tiếp theo cho đơn ${order.id}`}
                                value={orderStatusSelections[order.id] ?? nextStatuses[0]}
                                onChange={(event) => {
                                  const selectedStatus = nextStatuses.find((status) => status === event.target.value);
                                  if (selectedStatus) {
                                    setOrderStatusSelections((current) => ({ ...current, [order.id]: selectedStatus }));
                                  }
                                }}
                              >
                                {nextStatuses.map((status) => <option key={status} value={status}>{ORDER_STATUS_LABELS[status]}</option>)}
                              </select>
                              <button disabled={updatingOrderId === order.id} onClick={() => updateOrderStatus(order)}>
                                {updatingOrderId === order.id ? "Đang lưu..." : "Cập nhật"}
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {!loading && adminOrders.length === 0 && <tr><td className="admin-empty-row" colSpan={6}>Không tìm thấy đơn hàng phù hợp.</td></tr>}
                </tbody>
              </table>
              {loading && <div className="admin-loading">Đang tải dữ liệu...</div>}
            </div>

            {pagination && pagination.last_page > 1 && (
              <div className="admin-pagination">
                <span>{pagination.total} đơn hàng · Trang {pagination.current_page}/{pagination.last_page}</span>
                <div>
                  <button disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Trước</button>
                  <button disabled={page >= pagination.last_page} onClick={() => setPage((current) => current + 1)}>Sau</button>
                </div>
              </div>
            )}
          </section>
        )}
      </main>

      {formOpen && (
        <div className="overlay admin-form-overlay" onMouseDown={(event) => event.target === event.currentTarget && setFormOpen(false)}>
          <section className="admin-form-modal" role="dialog" aria-modal="true" aria-labelledby="admin-form-title">
            <div className="admin-form-heading">
              <div>
                <span className="admin-eyebrow">{editingProduct ? "EDIT PRODUCT" : "NEW PRODUCT"}</span>
                <h2 id="admin-form-title">{editingProduct ? "Cập nhật sản phẩm" : "Thêm sản phẩm mới"}</h2>
              </div>
              <button onClick={() => setFormOpen(false)} aria-label="Đóng biểu mẫu">×</button>
            </div>
            <form onSubmit={saveProduct}>
              <div className="admin-form-grid">
                <label className="admin-form-field admin-form-wide">
                  Tên sản phẩm
                  <input required maxLength={255} value={productForm.name} onChange={(event) => setProductForm((current) => ({ ...current, name: event.target.value }))} />
                </label>
                <label className="admin-form-field">
                  Danh mục
                  <select value={productForm.category_id} onChange={(event) => setProductForm((current) => ({ ...current, category_id: event.target.value }))}>
                    <option value="">Chưa phân loại</option>
                    {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                  </select>
                </label>
                <label className="admin-form-field">
                  Giá (₫)
                  <input required type="number" min="0" step="1000" value={productForm.price} onChange={(event) => setProductForm((current) => ({ ...current, price: event.target.value }))} />
                </label>
                <label className="admin-form-field">
                  Tồn kho
                  {editingProduct
                    ? <Link className="catalog-back" href={`/admin/inventory/${editingProduct.id}`}>Điều chỉnh tồn kho →</Link>
                    : <input required type="number" min="0" step="1" value={productForm.stock} onChange={(event) => setProductForm((current) => ({ ...current, stock: event.target.value }))} />}
                </label>
                <label className="admin-form-field admin-form-wide">
                  URL hình ảnh
                  <input type="url" maxLength={255} value={productForm.image_url} onChange={(event) => setProductForm((current) => ({ ...current, image_url: event.target.value }))} placeholder="https://..." />
                </label>
                <label className="admin-form-field admin-form-wide">
                  Mô tả
                  <textarea rows={4} maxLength={5000} value={productForm.description} onChange={(event) => setProductForm((current) => ({ ...current, description: event.target.value }))} />
                </label>
                <label className="admin-active-toggle admin-form-wide">
                  <input type="checkbox" checked={productForm.is_active} onChange={(event) => setProductForm((current) => ({ ...current, is_active: event.target.checked }))} />
                  Hiển thị sản phẩm trên cửa hàng
                </label>
              </div>
              {formError && <div className="admin-error" role="alert">{formError}</div>}
              <div className="admin-form-actions">
                <button type="button" className="admin-secondary-button" onClick={() => setFormOpen(false)}>Hủy</button>
                <button type="submit" className="admin-primary-button" disabled={saving}>
                  {saving ? "Đang lưu..." : editingProduct ? "Lưu thay đổi" : "Tạo sản phẩm"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
