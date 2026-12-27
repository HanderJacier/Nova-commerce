import { Suspense } from "react";
import Storefront from "../../storefront";

async function Product({ params }: PageProps<"/products/[slug]">) {
  const { slug } = await params;
  return <Storefront key={slug} productSlug={slug} />;
}

export default function ProductPage(props: PageProps<"/products/[slug]">) {
  return <Suspense fallback={<p className="commerce-page">Đang tải sản phẩm…</p>}><Product {...props} /></Suspense>;
}
