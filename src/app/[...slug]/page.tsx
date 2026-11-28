"use client";
import { use } from "react";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { PageHead } from "@/components/ui";
import Dashboard from "@/features/dashboard";
import Customers from "@/features/customers";
import Suppliers from "@/features/suppliers";
import Products from "@/features/products";
import Inventory, { DeviceDetails } from "@/features/inventory";
import Purchases, { NewPurchase } from "@/features/purchases";
import Sales, { NewSale } from "@/features/sales";
import Reports from "@/features/reports";
import Settings from "@/features/settings";

function Content({ slug }: { slug: string[] }) {
  const [module, section, id, extra] = slug;
  if (module === "reports" && section === "customer-dues")
    redirect("/reports/sales");
  if (module === "reports" && section === "supplier-dues")
    redirect("/reports/purchases");
  if (module === "dashboard" && !section) return <Dashboard />;
  if (module === "suppliers" && !id)
    return <Suppliers key={section} id={section} />;
  if (module === "customers" && section === "payments" && id && !extra)
    return <Customers key={id} receiptId={id} />;
  if (module === "customers" && !id)
    return <Customers key={section} id={section} />;
  if (module === "products" && !id)
    return <Products key={section} id={section} />;
  if (module === "inventory") {
    if (section === "purchases" && id === "new" && !extra)
      return <NewPurchase />;
    if (section === "purchases" && !extra)
      return <Purchases key={id} id={id} />;
    if (section === "devices" && id && !extra)
      return <DeviceDetails key={id} id={id} />;
    if (section === "models" && id && !extra)
      return <Inventory key={id} modelId={id} />;
    if (!section || (["verification", "adjustments"].includes(section) && !id))
      return <Inventory key={section} mode={section} />;
  }
  if (module === "sales") {
    if (section === "new" && id === "exchange" && extra)
      return <NewSale key={extra} exchangeId={extra} />;
    if (section === "new" && !extra) return <NewSale key={id} deviceId={id} />;
    if (!id || id === "invoice")
      return (
        <Sales
          key={`${section}-${id}`}
          id={section}
          invoiceOnly={id === "invoice"}
        />
      );
  }
  if (module === "reports" && !id)
    return <Reports key={section} reportId={section} />;
  if (module === "settings" && !section) return <Settings />;
  return (
    <PageHead
      title="Page not found"
      description="Choose a module from the sidebar to return to your shop."
    />
  );
}
export default function WorkspacePage({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}) {
  const { slug } = use(params);
  return (
    <Shell>
      <Content slug={slug} />
    </Shell>
  );
}
