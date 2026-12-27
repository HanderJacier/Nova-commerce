import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000/api";
export const STORAGE_EVENT = "nova-storage-change";

export class ApiError extends Error {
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

export function useStoredValue(key: string) {
  const getSnapshot = useCallback(() => window.localStorage.getItem(key) ?? "", [key]);
  return useSyncExternalStore(subscribeToStorage, getSnapshot, () => "");
}

export function clearStoredSession() {
  localStorage.removeItem("nova_token");
  localStorage.removeItem("nova_name");
  localStorage.removeItem("nova_is_admin");
  window.dispatchEvent(new Event(STORAGE_EVENT));
}

export async function apiJson<T>(response: Response): Promise<T> {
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

export function formatCurrency(value: number | string) {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 2,
  }).format(Number(value));
}

export function formatOrderDate(value: string) {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function getOrderStatusLabel(status: string) {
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

export function useCommerceResource<T>(endpoint: string, token: string) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ endpoint: string; token: string; revision: number; data?: T; error?: string }>();
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    fetch(`${API_URL}${endpoint}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: controller.signal,
    })
      .then(apiJson<T>)
      .then((data) => {
        if (!controller.signal.aborted) setResult({ endpoint, token, revision, data });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) clearStoredSession();
        setResult({ endpoint, token, revision, error: error instanceof Error ? error.message : "Không tải được dữ liệu." });
      });
    return () => controller.abort();
  }, [endpoint, token, revision]);

  const current = result?.token === token && result.endpoint === endpoint ? result : undefined;
  return { data: current?.data, error: current?.error, loading: current?.revision !== revision, refresh: () => setRevision((value) => value + 1) };
}
