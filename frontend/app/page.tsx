"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import Image from "next/image";

type Category = {
  id: number;
  name: string;
  slug: string;
  products_count: number;
};

type Product = {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  price: number | string;
  stock: number;
  image_url: string | null;
  category?: Category;
};

type ProductPage = {
  data: Product[];
  current_page: number;
  last_page: number;
  total: number;
};

type CartItem = {
  id: number;
  quantity: number;
  product: Product;
};

type Cart = {
  items: CartItem[];
  subtotal: number;
  count: number;
};

type OrderItem = {
  id: number;
  product_name: string;
  unit_price: number | string;
  quantity: number;
  line_total: number | string;
};

type Order = {
  id: number;
  status: string;
  subtotal: number | string;
  shipping_fee: number | string;
  total: number | string;
  customer_name: string;
  shipping_address: string;
  created_at: string;
  items: OrderItem[];
};

type PendingPurchase = {
  productId: number;
  quantity: number;
  openCart: boolean;
};

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000/api";
const STORAGE_EVENT = "nova-storage-change";

class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ApiError";
  }
}

function subscribeToStorage(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(STORAGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(STORAGE_EVENT, callback);
  };
}

function useStoredValue(key: string) {
  const getSnapshot = useCallback(() => window.localStorage.getItem(key) ?? "", [key]);
  return useSyncExternalStore(subscribeToStorage, getSnapshot, () => "");
}

function clearStoredSession() {
  localStorage.removeItem("nova_token");
  localStorage.removeItem("nova_name");
  localStorage.removeItem("nova_is_admin");
  window.dispatchEvent(new Event(STORAGE_EVENT));
}

async function apiJson<T>(response: Response): Promise<T> {
  const payload: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const message = response.status === 401
      ? "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
      : payload && typeof payload === "object" && "message" in payload &&
        typeof payload.message === "string"
        ? payload.message
        : `Yêu cầu thất bại (${response.status}).`;
    throw new ApiError(message, response.status);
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

function formatOrderDate(value: string) {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function getOrderStatusLabel(status: string) {
  const labels: Record<string, string> = {
    pending: "Chờ xác nhận",
    confirmed: "Đã xác nhận",
    processing: "Đang xử lý",
    shipped: "Đang giao",
    delivered: "Đã giao",
    cancelled: "Đã hủy",
  };
  return labels[status] ?? status;
}

export default function Home() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<Cart>({ items: [], subtotal: 0, count: 0 });
  const [orders, setOrders] = useState<Order[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [selectedQuantity, setSelectedQuantity] = useState(1);
  const [pendingPurchase, setPendingPurchase] = useState<PendingPurchase | null>(null);
  const [addingProduct, setAddingProduct] = useState(false);
  const token = useStoredValue("nova_token");
  const userName = useStoredValue("nova_name");
  const isAdmin = useStoredValue("nova_is_admin") === "true";
  const savedFavorites = useStoredValue("nova_favorites");
  const favoriteIds = useMemo(() => {
    try {
      const parsed: unknown = JSON.parse(savedFavorites || "[]");
      return Array.isArray(parsed)
        ? parsed.filter((id): id is number => Number.isInteger(id))
        : [];
    } catch {
      return [];
    }
  }, [savedFavorites]);
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<"featured" | "price-asc" | "price-desc" | "name">("featured");
  const [priceRange, setPriceRange] = useState("all");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [showFavorites, setShowFavorites] = useState(false);
  const [page, setPage] = useState(1);
  const [lastPage, setLastPage] = useState(1);
  const [totalProducts, setTotalProducts] = useState(0);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [cartError, setCartError] = useState("");
  const cartDialog = useRef<HTMLDialogElement>(null);
  const cartTitle = useRef<HTMLHeadingElement>(null);
  const checkoutInFlight = useRef(false);
  const showCheckout = checkoutOpen && Boolean(token) && cart.items.length > 0;
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [cancellingOrderId, setCancellingOrderId] = useState<number | null>(null);
  const [ordersError, setOrdersError] = useState("");
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [message, setMessage] = useState("");
  const [apiError, setApiError] = useState("");

  useEffect(() => {
    const dialog = cartDialog.current;
    if (!cartOpen || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [cartOpen]);

  useEffect(() => {
    if (cartOpen) cartTitle.current?.focus();
  }, [cartOpen, showCheckout]);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_URL}/categories`, { signal: controller.signal })
      .then(apiJson<{ data: Category[] }>)
      .then((result) => setCategories(result.data))
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setApiError(error instanceof Error ? error.message : "Không tải được danh mục.");
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    const sortValues = {
      featured: "featured",
      "price-asc": "price_asc",
      "price-desc": "price_desc",
      name: "name_asc",
    } as const;
    if (category) params.set("category", category);
    if (search) params.set("search", search);
    if (showFavorites) {
      if (!favoriteIds.length) {
        return () => controller.abort();
      }
      favoriteIds.forEach((id) => params.append("favorite_ids[]", String(id)));
    }
    if (priceRange === "under-500") params.set("max_price", "500000");
    if (priceRange === "500-1500") {
      params.set("min_price", "500000");
      params.set("max_price", "1500000");
    }
    if (priceRange === "over-1500") params.set("min_price", "1500000");
    if (inStockOnly) params.set("in_stock", "1");
    params.set("sort", sortValues[sortBy]);
    params.set("page", String(page));
    const timeout = window.setTimeout(() => {
      fetch(`${API_URL}/products?${params.toString()}`, { signal: controller.signal })
        .then(apiJson<ProductPage>)
        .then((result) => {
          setProducts(result.data);
          setTotalProducts(result.total);
          setLastPage(result.last_page);
          setApiError("");
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === "AbortError") return;
          setApiError(error instanceof Error ? error.message : "Không tải được sản phẩm.");
        })
        .finally(() => {
          if (!controller.signal.aborted) setCatalogLoading(false);
        });
    }, search ? 250 : 0);
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [category, favoriteIds, inStockOnly, page, priceRange, search, showFavorites, sortBy]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    fetch(`${API_URL}/cart`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then(apiJson<{ data: Cart }>)
      .then((result) => setCart(result.data))
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        if (error instanceof ApiError && error.status === 401) {
          clearStoredSession();
          setCart({ items: [], subtotal: 0, count: 0 });
        }
        setMessage(error instanceof Error ? error.message : "Không tải được giỏ hàng.");
      });
    return () => controller.abort();
  }, [token]);

  const apiHeaders = (authToken = token) => ({
    "Content-Type": "application/json",
    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
  });

  async function handleAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const endpoint = authMode === "login" ? "login" : "register";
    const payload =
      authMode === "login"
        ? { email: form.get("email"), password: form.get("password") }
        : {
            name: form.get("name"),
            email: form.get("email"),
            password: form.get("password"),
          };

    try {
      const response = await fetch(`${API_URL}/auth/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await apiJson<{ user: { name: string; is_admin: boolean }; token: string }>(response);
      localStorage.setItem("nova_token", result.token);
      localStorage.setItem("nova_name", result.user.name);
      localStorage.setItem("nova_is_admin", String(result.user.is_admin));
      window.dispatchEvent(new Event(STORAGE_EVENT));
      setAuthOpen(false);
      setMessage("");
      if (pendingPurchase) {
        const purchase = pendingPurchase;
        setPendingPurchase(null);
        await addToCart(purchase.productId, purchase.quantity, purchase.openCart, result.token);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Đăng nhập không thành công.");
      return;
    }
  }

  async function addToCart(
    productId: number,
    quantity = 1,
    openCart = true,
    authToken = token,
  ) {
    if (!authToken) {
      setPendingPurchase({ productId, quantity, openCart });
      setAuthMode("login");
      setAuthOpen(true);
      setMessage("Đăng nhập để thêm sản phẩm vào giỏ hàng.");
      return;
    }

    try {
      setAddingProduct(true);
      const response = await fetch(`${API_URL}/cart/items`, {
        method: "POST",
        headers: apiHeaders(authToken),
        body: JSON.stringify({ product_id: productId, quantity }),
      });
      const result = await apiJson<{ data: Cart }>(response);
      setCart(result.data);
      if (openCart) {
        setSelectedProduct(null);
        setCartOpen(true);
        setMessage("");
      } else {
        setMessage("Đã thêm sản phẩm vào giỏ hàng.");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không thể thêm sản phẩm.");
    } finally {
      setAddingProduct(false);
    }
  }

  function showProduct(product: Product) {
    setSelectedProduct(product);
    setSelectedQuantity(1);
    setMessage("");
  }

  function closeAuth() {
    setAuthOpen(false);
    setPendingPurchase(null);
    setMessage("");
  }

  async function updateCartItem(itemId: number, quantity: number) {
    if (quantity < 1) return;
    setCartError("");
    try {
      const response = await fetch(`${API_URL}/cart/items/${itemId}`, {
        method: "PATCH",
        headers: apiHeaders(),
        body: JSON.stringify({ quantity }),
      });
      const result = await apiJson<{ data: Cart }>(response);
      setCart(result.data);
    } catch (error) {
      setCartError(error instanceof Error ? error.message : "Không thể cập nhật giỏ hàng.");
    }
  }

  async function removeCartItem(itemId: number) {
    setCartError("");
    try {
      const response = await fetch(`${API_URL}/cart/items/${itemId}`, {
        method: "DELETE",
        headers: apiHeaders(),
      });
      const result = await apiJson<{ data: Cart }>(response);
      setCart(result.data);
    } catch (error) {
      setCartError(error instanceof Error ? error.message : "Không thể xóa sản phẩm.");
    }
  }

  async function loadOrders() {
    if (!token) {
      setAuthMode("login");
      setAuthOpen(true);
      setMessage("Đăng nhập để xem đơn hàng của bạn.");
      return;
    }

    setOrdersOpen(true);
    setOrdersLoading(true);
    setOrdersError("");
    try {
      const response = await fetch(`${API_URL}/orders`, {
        headers: apiHeaders(),
      });
      const result = await apiJson<{ data: Order[] }>(response);
      setOrders(result.data);
    } catch (error) {
      setOrdersError(error instanceof Error ? error.message : "Không tải được lịch sử đơn hàng.");
    } finally {
      setOrdersLoading(false);
    }
  }

  async function cancelOrder(orderId: number) {
    if (!token || !window.confirm(`Bạn có chắc muốn hủy đơn hàng #${orderId}?`)) return;

    setCancellingOrderId(orderId);
    try {
      const response = await fetch(`${API_URL}/orders/${orderId}/cancel`, {
        method: "POST",
        headers: apiHeaders(),
      });
      const result = await apiJson<{ data: Order }>(response);
      setOrders((currentOrders) =>
        currentOrders.map((order) => order.id === orderId ? result.data : order),
      );
      setMessage(`Đơn hàng #${orderId} đã được hủy.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không thể hủy đơn hàng.");
    } finally {
      setCancellingOrderId(null);
    }
  }

  async function logout() {
    try {
      const response = await fetch(`${API_URL}/auth/logout`, {
        method: "POST",
        headers: apiHeaders(),
      });
      await apiJson<{ message: string }>(response);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không thể đăng xuất khỏi máy chủ.");
    }
    clearStoredSession();
    setCart({ items: [], subtotal: 0, count: 0 });
    setOrders([]);
    setOrdersOpen(false);
  }

  function closeCart() {
    cartDialog.current?.close();
    setCartOpen(false);
    setCheckoutOpen(false);
    setCartError("");
  }

  async function checkout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (checkoutInFlight.current) return;
    const form = new FormData(event.currentTarget);
    checkoutInFlight.current = true;
    setPlacingOrder(true);
    setCartError("");
    try {
      const response = await fetch(`${API_URL}/orders`, {
        method: "POST",
        headers: apiHeaders(),
        body: JSON.stringify({
          customer_name: form.get("customer_name"),
          phone: form.get("phone"),
          shipping_address: form.get("shipping_address"),
          note: form.get("note"),
        }),
      });
      const result = await apiJson<{ data: { id: number } }>(response);
      setCart({ items: [], subtotal: 0, count: 0 });
      closeCart();
      setMessage(`Đặt hàng thành công! Mã đơn: #${result.data.id}`);
    } catch (error) {
      setCartError(error instanceof Error ? error.message : "Không thể tạo đơn hàng.");
    } finally {
      checkoutInFlight.current = false;
      setPlacingOrder(false);
    }
  }

  const shippingFee = cart.subtotal >= 500000 ? 0 : cart.subtotal ? 30000 : 0;
  const emptyFavorites = showFavorites && favoriteIds.length === 0;
  const visibleProducts = emptyFavorites ? [] : products;
  const catalogTotal = emptyFavorites ? 0 : totalProducts;
  const catalogLastPage = emptyFavorites ? 1 : lastPage;
  const cartQuantityFor = (productId: number) =>
    cart.items.find((item) => item.product.id === productId)?.quantity ?? 0;
  const availableStockFor = (product: Product) =>
    Math.max(0, product.stock - cartQuantityFor(product.id));

  function toggleFavorite(productId: number) {
    const next = new Set(favoriteIds);
    if (next.has(productId)) next.delete(productId);
    else next.add(productId);
    localStorage.setItem("nova_favorites", JSON.stringify([...next]));
    window.dispatchEvent(new Event(STORAGE_EVENT));
    setPage(1);
    setCatalogLoading(true);
  }

  function chooseCategory(slug: string) {
    setPage(1);
    setCategory(slug);
    setShowFavorites(false);
    setCatalogLoading(true);
  }

  function toggleFavoritesFilter() {
    setPage(1);
    setShowFavorites((current) => !current);
    setCatalogLoading(true);
  }

  return (
    <div className="store-shell">
      <div className="promo-strip">
        <span>MIỄN PHÍ VẬN CHUYỂN</span> cho đơn từ 500.000₫
        <button type="button" onClick={() => document.getElementById("products")?.scrollIntoView({ behavior: "smooth" })}>
          Mua sắm ngay <span aria-hidden="true">→</span>
        </button>
      </div>
      <header className="topbar">
        <button className="brand" onClick={() => { chooseCategory(""); setSearch(""); }}>
          <span className="brand-mark">N</span>
          <span>NOVA</span>
        </button>

        <label className="search-box">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.5 18a7.5 7.5 0 1 1 5.1-13 7.5 7.5 0 0 1-5.1 13Zm0-2.5a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm6.1-.7 4.1 4.1-1.4 1.4-4.1-4.1 1.4-1.4Z" /></svg>
          <input value={search} onChange={(event) => { setPage(1); setCatalogLoading(true); setSearch(event.target.value); }} placeholder="Tìm tai nghe, áo khoác, gia dụng..." />
        </label>

        <div className="header-actions">
          {token ? (
            <div className="account-chip">
              <span>Xin chào, <strong>{userName}</strong></span>
              <button className="orders-button" onClick={loadOrders}>Đơn hàng</button>
              {isAdmin && <Link className="admin-link" href="/admin">Quản trị</Link>}
              <button onClick={logout}>Thoát</button>
            </div>
          ) : (
            <button className="text-button" onClick={() => setAuthOpen(true)}>Đăng nhập</button>
          )}
          <button className="cart-button" onClick={() => setCartOpen(true)} aria-label="Mở giỏ hàng">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm10 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM3 4h2l2.2 9.2A2 2 0 0 0 9.1 15H18a2 2 0 0 0 1.9-1.4L21 9H6.1L5.3 6H3V4Zm4.4 4H19l-.8 3.5H9.1L7.4 8Z" /></svg>
            <span>Giỏ hàng</span>
            {cart.count > 0 && <b>{cart.count}</b>}
          </button>
        </div>
      </header>

      {message && (
        <button className="toast" onClick={() => setMessage("")}>{message}</button>
      )}

      <main>
        <section className="hero">
          <div className="hero-copy">
            <span className="eyebrow">BỘ SƯU TẬP MỚI · 2026</span>
            <h1>Chọn điều<br /><em>đáng yêu.</em></h1>
            <p>Sản phẩm tinh tuyển cho cuộc sống hàng ngày — thiết kế hiện đại, chất lượng bền bỉ và giao hàng nhanh.</p>
            <button className="primary-button" onClick={() => document.getElementById("products")?.scrollIntoView({ behavior: "smooth" })}>
              Khám phá ngay <span>→</span>
            </button>
          </div>
          <div className="hero-art" aria-label="Sản phẩm nổi bật">
            <div className="orb orb-one" />
            <div className="orb orb-two" />
            <div className="hero-product-image">
              <Image src="https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=900&q=90" alt="Giày thể thao Nova" fill priority sizes="(max-width: 760px) 60vw, 36vw" />
            </div>
            <div className="hero-badge"><strong>FREESHIP</strong><span>đơn từ 500K</span></div>
          </div>
        </section>

        <section className="store-benefits" aria-label="Quyền lợi mua sắm">
          <div><strong>Miễn phí giao hàng</strong><span>cho đơn từ 500.000₫</span></div>
          <div><strong>Đơn hàng được theo dõi</strong><span>xem trạng thái bất cứ lúc nào</span></div>
          <div><strong>Tồn kho cập nhật</strong><span>giỏ hàng kiểm tra số lượng thực</span></div>
        </section>

        <section className="collection-section" aria-labelledby="collection-title">
          <div className="collection-heading">
            <div><span>MUA SẮM THEO DANH MỤC</span><h2 id="collection-title">Tìm món hợp gu</h2></div>
            <p>Chọn một danh mục để khám phá</p>
          </div>
          <div className="collection-grid">
            {categories.map((item, index) => {
              const collectionProduct = products.find((product) => product.category?.id === item.id && product.image_url);
              return (
                <button
                  type="button"
                  key={item.id}
                  className={`collection-card collection-card-${index % 3}${category === item.slug ? " is-active" : ""}`}
                  onClick={() => {
                    chooseCategory(item.slug);
                    document.getElementById("products")?.scrollIntoView({ behavior: "smooth" });
                  }}
                  aria-pressed={category === item.slug}
                >
                  {collectionProduct?.image_url && (
                    <Image src={collectionProduct.image_url} alt="" fill sizes="(max-width: 760px) 90vw, 30vw" />
                  )}
                  <span className="collection-overlay" />
                  <span className="collection-card-copy">
                    <small>0{index + 1} / NOVA</small>
                    <strong>{item.name}</strong>
                    <span>{item.products_count} sản phẩm <b aria-hidden="true">→</b></span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <nav className="categories" aria-label="Danh mục">
          <button className={!category ? "active" : ""} onClick={() => chooseCategory("")}>Tất cả</button>
          {categories.map((item) => (
            <button key={item.id} className={category === item.slug ? "active" : ""} onClick={() => chooseCategory(item.slug)}>
              {item.name}
            </button>
          ))}
        </nav>

        <section className="product-section" id="products">
          <div className="section-heading">
            <div>
              <span>DANH MỤC SẢN PHẨM</span>
              <h2>{showFavorites ? "Sản phẩm đã lưu" : category ? categories.find((item) => item.slug === category)?.name ?? "Sản phẩm" : "Khám phá bộ sưu tập"}</h2>
            </div>
            <p>{catalogTotal} sản phẩm</p>
          </div>

          <div className="catalog-controls">
            <button
              type="button"
              className={`favorites-filter${showFavorites ? " active" : ""}`}
              aria-pressed={showFavorites}
              onClick={toggleFavoritesFilter}
            >
              <span aria-hidden="true">♥</span> Đã lưu ({favoriteIds.length})
            </button>
            <div className="catalog-filters">
              <label>
                <span>Khoảng giá</span>
                <select value={priceRange} onChange={(event) => { setPage(1); setCatalogLoading(true); setPriceRange(event.target.value); }}>
                  <option value="all">Tất cả mức giá</option>
                  <option value="under-500">Dưới 500.000₫</option>
                  <option value="500-1500">500.000₫ – 1.500.000₫</option>
                  <option value="over-1500">Trên 1.500.000₫</option>
                </select>
              </label>
              <label className="stock-filter">
                <input type="checkbox" checked={inStockOnly} onChange={(event) => { setPage(1); setCatalogLoading(true); setInStockOnly(event.target.checked); }} />
                Còn hàng
              </label>
              <label>
                <span>Sắp xếp</span>
                <select value={sortBy} onChange={(event) => { setPage(1); setCatalogLoading(true); setSortBy(event.target.value as typeof sortBy); }}>
                  <option value="featured">Nổi bật</option>
                  <option value="price-asc">Giá: thấp đến cao</option>
                  <option value="price-desc">Giá: cao đến thấp</option>
                  <option value="name">Tên: A đến Z</option>
                </select>
              </label>
            </div>
          </div>

          {apiError && <div className="api-error" role="alert">{apiError}</div>}
          {emptyFavorites ? (
            <div className="empty-state">
              <strong>Chưa có sản phẩm yêu thích</strong>
              <p>Nhấn biểu tượng trái tim ở sản phẩm để lưu lại.</p>
            </div>
          ) : catalogLoading && !visibleProducts.length ? (
            <div className="catalog-loading" role="status">Đang tìm sản phẩm phù hợp…</div>
          ) : visibleProducts.length ? (
            <div className="product-grid" aria-busy={catalogLoading}>
              {visibleProducts.map((product) => (
                <article className="product-card" key={product.id}>
                  <div className="product-image">
                    <button className="product-preview" onClick={() => showProduct(product)} aria-label={`Xem chi tiết ${product.name}`}>
                      {product.stock > 0 && product.stock <= 5 && <span className="tag">SẮP HẾT</span>}
                      <Image src={product.image_url || "/file.svg"} alt={product.name} fill sizes="(max-width: 760px) 45vw, (max-width: 1050px) 30vw, 22vw" />
                    </button>
                    <button
                      type="button"
                      className={`favorite-button${favoriteIds.includes(product.id) ? " is-favorite" : ""}`}
                      aria-label={favoriteIds.includes(product.id) ? `Bỏ lưu ${product.name}` : `Lưu ${product.name} yêu thích`}
                      aria-pressed={favoriteIds.includes(product.id)}
                      onClick={() => toggleFavorite(product.id)}
                    >
                      <span aria-hidden="true">♥</span>
                    </button>
                    <button
                      type="button"
                      className="add-to-cart"
                      disabled={availableStockFor(product) < 1}
                      onClick={() => addToCart(product.id)}
                      aria-label={`Thêm ${product.name} vào giỏ hàng`}
                    >
                      <span>+</span>
                    </button>
                  </div>
                  <div className="product-info">
                    <span>{product.category?.name ?? "Nova Commerce"}</span>
                    <h3>
                      <button className="product-name" onClick={() => showProduct(product)}>
                        {product.name}
                      </button>
                    </h3>
                    {product.description && <p className="product-description">{product.description}</p>}
                    <div>
                      <strong>{formatCurrency(product.price)}</strong>
                      <small>{product.stock > 0 ? `Còn ${product.stock}` : "Hết hàng"}</small>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <strong>Không tìm thấy sản phẩm phù hợp</strong>
              <p>Thử đổi từ khóa hoặc nới rộng bộ lọc của bạn.</p>
              <button type="button" onClick={() => {
                setPage(1);
                setCatalogLoading(true);
                chooseCategory("");
                setSearch("");
                setPriceRange("all");
                setInStockOnly(false);
                setShowFavorites(false);
              }}>Xóa bộ lọc</button>
            </div>
          )}
          {catalogLastPage > 1 && (
            <nav className="product-pagination" aria-label="Phân trang sản phẩm">
              <span>Trang {page} / {catalogLastPage} · {catalogTotal} sản phẩm</span>
              <div>
                <button type="button" disabled={page <= 1 || catalogLoading} onClick={() => { setCatalogLoading(true); setPage((current) => current - 1); }}>Trước</button>
                <button type="button" disabled={page >= catalogLastPage || catalogLoading} onClick={() => { setCatalogLoading(true); setPage((current) => current + 1); }}>Tiếp theo</button>
              </div>
            </nav>
          )}
        </section>
      </main>

      <footer className="store-footer">
        <div className="footer-main">
          <div className="footer-brand">
            <span className="brand-mark">N</span>
            <strong>NOVA</strong>
            <p>Những món đồ hữu ích, được chọn cho nhịp sống mỗi ngày.</p>
          </div>
          <div>
            <h2>Khám phá</h2>
            <button type="button" onClick={() => { chooseCategory(""); document.getElementById("products")?.scrollIntoView({ behavior: "smooth" }); }}>Tất cả sản phẩm</button>
            {categories.map((item) => (
              <button type="button" key={item.id} onClick={() => { chooseCategory(item.slug); document.getElementById("products")?.scrollIntoView({ behavior: "smooth" }); }}>{item.name}</button>
            ))}
          </div>
          <div>
            <h2>Mua sắm an tâm</h2>
            <p>Phí giao hàng 30.000₫</p>
            <p>Miễn phí giao hàng từ 500.000₫</p>
            <p>Đăng nhập để theo dõi đơn hàng</p>
          </div>
        </div>
        <div className="footer-bottom"><span>© 2026 Nova Commerce</span><span>Website thương mại điện tử demo</span></div>
      </footer>

      {selectedProduct && (
        <div
          className="overlay product-overlay"
          onMouseDown={(event) => event.target === event.currentTarget && setSelectedProduct(null)}
        >
          <section className="product-modal" role="dialog" aria-modal="true" aria-labelledby="product-title">
            <button className="modal-close" onClick={() => setSelectedProduct(null)} aria-label="Đóng chi tiết">×</button>
            <div className="product-modal-image">
              <Image
                src={selectedProduct.image_url || "/file.svg"}
                alt={selectedProduct.name}
                fill
                sizes="(max-width: 760px) 90vw, 42vw"
              />
            </div>
            <div className="product-modal-content">
              <span className="product-category">{selectedProduct.category?.name ?? "Nova Commerce"}</span>
              <h2 id="product-title">{selectedProduct.name}</h2>
              <strong className="product-modal-price">{formatCurrency(selectedProduct.price)}</strong>
              <p>{selectedProduct.description || "Sản phẩm chất lượng được tuyển chọn bởi Nova Commerce."}</p>
              <div className="product-stock">
                {selectedProduct.stock < 1
                  ? "Tạm hết hàng"
                  : availableStockFor(selectedProduct) > 0
                    ? `Có thể thêm ${availableStockFor(selectedProduct)} sản phẩm vào giỏ`
                    : "Giỏ hàng đã đạt giới hạn tồn kho"}
              </div>
              <div className="product-modal-quantity">
                <span>Số lượng</span>
                <div className="quantity">
                  <button
                    disabled={selectedQuantity <= 1}
                    onClick={() => setSelectedQuantity((quantity) => Math.max(1, quantity - 1))}
                    aria-label="Giảm số lượng"
                  >−</button>
                  <span>{selectedQuantity}</span>
                  <button
                    disabled={selectedQuantity >= Math.min(availableStockFor(selectedProduct), 99)}
                    onClick={() => setSelectedQuantity((quantity) => quantity + 1)}
                    aria-label="Tăng số lượng"
                  >+</button>
                </div>
              </div>
              <div className="product-modal-actions">
                <button
                  className="add-to-cart-button"
                  type="button"
                  disabled={availableStockFor(selectedProduct) < selectedQuantity || addingProduct}
                  onClick={() => addToCart(selectedProduct.id, selectedQuantity, false)}
                >
                  {addingProduct ? "Đang thêm..." : "Thêm vào giỏ"}
                </button>
                <button
                  className="buy-now-button"
                  type="button"
                  disabled={availableStockFor(selectedProduct) < selectedQuantity || addingProduct}
                  onClick={() => addToCart(selectedProduct.id, selectedQuantity, true)}
                >
                  Mua ngay
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {cartOpen && (
        <dialog
          ref={cartDialog}
          className="cart-dialog"
          aria-labelledby="cart-title"
          onCancel={(event) => { event.preventDefault(); closeCart(); }}
          onClick={(event) => { if (event.target === event.currentTarget) closeCart(); }}
        >
          <div className="cart-drawer">
            <div className="cart-heading">
              <div>
                <h2 id="cart-title" ref={cartTitle} tabIndex={-1}>{showCheckout ? "Thông tin giao hàng" : "Giỏ hàng"}</h2>
                <p>{cart.count} sản phẩm</p>
              </div>
              <button type="button" className="cart-close" onClick={closeCart} aria-label="Đóng giỏ hàng">×</button>
            </div>

            <div className="cart-items cart-scroll" hidden={showCheckout}>
              {cart.items.length ? cart.items.map((item) => (
                <div className="cart-item" key={item.id}>
                  <Image src={item.product.image_url || "/file.svg"} alt="" width={72} height={72} />
                  <div>
                    <h3>{item.product.name}</h3>
                    <strong>{formatCurrency(item.product.price)}</strong>
                    <div className="quantity">
                      <button
                        type="button"
                        disabled={item.quantity === 1}
                        onClick={() => updateCartItem(item.id, item.quantity - 1)}
                        aria-label={`Giảm số lượng ${item.product.name}`}
                      >−</button>
                      <span>{item.quantity}</span>
                      <button
                        type="button"
                        disabled={item.quantity >= item.product.stock}
                        onClick={() => updateCartItem(item.id, item.quantity + 1)}
                        aria-label={`Tăng số lượng ${item.product.name}`}
                      >+</button>
                    </div>
                    {item.quantity > item.product.stock && (
                      <small className="stock-warning">Chỉ còn {item.product.stock} sản phẩm trong kho.</small>
                    )}
                  </div>
                  <button type="button" className="remove" onClick={() => removeCartItem(item.id)} aria-label={`Xóa ${item.product.name} khỏi giỏ hàng`}>×</button>
                </div>
              )) : (
                <div className="empty-cart">
                  <p>Giỏ hàng của bạn đang trống.</p>
                  <button type="button" onClick={closeCart}>Tiếp tục mua sắm</button>
                </div>
              )}
            </div>

            {cart.items.length > 0 && token && (
              <div className="cart-scroll checkout-fields" hidden={!checkoutOpen}>
                <button type="button" className="checkout-back" onClick={() => { setCheckoutOpen(false); setCartError(""); }}>‹ Quay lại giỏ hàng</button>
                <form id="cart-checkout-form" onSubmit={checkout} aria-busy={placingOrder}>
                  <label>Họ và tên<input name="customer_name" required autoComplete="name" defaultValue={userName} /></label>
                  <label>Số điện thoại<input name="phone" type="tel" required autoComplete="tel" /></label>
                  <label>Địa chỉ nhận hàng<textarea name="shipping_address" required autoComplete="street-address" rows={2} /></label>
                  <label>Ghi chú <span>(không bắt buộc)</span><textarea name="note" rows={2} /></label>
                </form>
              </div>
            )}

            {cart.items.length > 0 && (
              <div className="cart-footer">
                <div className="totals">
                  <p><span>Tạm tính</span><strong>{formatCurrency(cart.subtotal)}</strong></p>
                  <p><span>Vận chuyển</span><strong>{shippingFee ? formatCurrency(shippingFee) : "Miễn phí"}</strong></p>
                  <p className="total"><span>Tổng cộng</span><strong>{formatCurrency(cart.subtotal + shippingFee)}</strong></p>
                </div>
                {cartError && <p className="checkout-error" role="alert">{cartError}</p>}
                {showCheckout ? (
                  <button className="checkout-button" type="submit" form="cart-checkout-form" disabled={placingOrder}>
                    {placingOrder ? "Đang đặt hàng…" : "Đặt hàng ngay"}
                  </button>
                ) : (
                  <button
                    className="checkout-button"
                    type="button"
                    onClick={() => {
                      if (token) {
                        setCheckoutOpen(true);
                      } else {
                        closeCart();
                        setAuthMode("login");
                        setAuthOpen(true);
                      }
                    }}
                  >
                    {token ? "Tiếp tục đặt hàng" : "Đăng nhập để đặt hàng"}
                  </button>
                )}
              </div>
            )}
          </div>
        </dialog>
      )}

      {ordersOpen && (
        <div className="overlay orders-overlay" onMouseDown={(event) => event.target === event.currentTarget && setOrdersOpen(false)}>
          <section className="orders-modal" role="dialog" aria-modal="true" aria-labelledby="orders-title">
            <div className="drawer-heading">
              <div><span>TÀI KHOẢN CỦA BẠN</span><h2 id="orders-title">Lịch sử đơn hàng</h2></div>
              <button onClick={() => setOrdersOpen(false)} aria-label="Đóng lịch sử đơn hàng">×</button>
            </div>
            <div className="orders-content">
              {ordersLoading ? (
                <p className="orders-message">Đang tải đơn hàng...</p>
              ) : ordersError ? (
                <div className="orders-error" role="alert">
                  <p>{ordersError}</p>
                  <button onClick={loadOrders}>Thử lại</button>
                </div>
              ) : orders.length ? (
                <div className="orders-list">
                  {orders.map((order) => (
                    <article className="order-card" key={order.id}>
                      <div className="order-card-heading">
                        <div>
                          <strong>Đơn hàng #{order.id}</strong>
                          <time dateTime={order.created_at}>{formatOrderDate(order.created_at)}</time>
                        </div>
                        <span className={`order-status order-status-${order.status}`}>
                          {getOrderStatusLabel(order.status)}
                        </span>
                      </div>
                      <ul>
                        {order.items.map((item) => (
                          <li key={item.id}>
                            <span>{item.product_name} <small>× {item.quantity}</small></span>
                            <strong>{formatCurrency(item.line_total)}</strong>
                          </li>
                        ))}
                      </ul>
                      <div className="order-card-total">
                        <span>Tổng cộng</span>
                        <strong>{formatCurrency(order.total)}</strong>
                      </div>
                      {order.status === "pending" && (
                        <button
                          className="cancel-order-button"
                          disabled={cancellingOrderId === order.id}
                          onClick={() => cancelOrder(order.id)}
                        >
                          {cancellingOrderId === order.id ? "Đang hủy..." : "Hủy đơn hàng"}
                        </button>
                      )}
                    </article>
                  ))}
                </div>
              ) : (
                <div className="orders-empty">
                  <strong>Bạn chưa có đơn hàng nào</strong>
                  <p>Đơn hàng bạn đặt sẽ xuất hiện tại đây.</p>
                  <button onClick={() => setOrdersOpen(false)}>Tiếp tục mua sắm</button>
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {authOpen && (
        <div className="overlay auth-overlay" onMouseDown={(event) => event.target === event.currentTarget && closeAuth()}>
          <div className="auth-modal">
            <button className="modal-close" onClick={closeAuth}>×</button>
            <span className="brand-mark">N</span>
            <h2>{authMode === "login" ? "Chào mừng trở lại" : "Tạo tài khoản Nova"}</h2>
            <p>{authMode === "login" ? "Đăng nhập để quản lý giỏ hàng và đơn hàng." : "Chỉ mất vài giây để bắt đầu mua sắm."}</p>
            <form onSubmit={handleAuth}>
              {authMode === "register" && <input name="name" required placeholder="Họ và tên" />}
              <input name="email" type="email" required placeholder="Email" />
              <input name="password" type="password" required minLength={8} placeholder="Mật khẩu" />
              {message && <div className="form-message">{message}</div>}
              <button type="submit">{authMode === "login" ? "Đăng nhập" : "Tạo tài khoản"}</button>
            </form>
            <button className="switch-auth" onClick={() => { setAuthMode(authMode === "login" ? "register" : "login"); setMessage(""); }}>
              {authMode === "login" ? "Chưa có tài khoản? Đăng ký" : "Đã có tài khoản? Đăng nhập"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
