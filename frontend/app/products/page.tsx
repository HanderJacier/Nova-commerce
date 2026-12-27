import { Suspense } from "react";
import Storefront from "../storefront";

export const metadata = { title: "Sản phẩm · Nova Commerce" };

async function Catalog({ searchParams }: PageProps<"/products">) {
  const { category } = await searchParams;
  const initialCategory = typeof category === "string" ? category : "";

  return <Storefront key={initialCategory} catalogOnly initialCategory={initialCategory} />;
}

export default function ProductsPage(props: PageProps<"/products">) {
  return <Suspense fallback={<p className="commerce-page">Đang tải danh mục…</p>}><Catalog {...props} /></Suspense>;
}
