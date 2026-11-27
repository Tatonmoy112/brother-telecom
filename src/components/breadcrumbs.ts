import type { DemoState, User } from "@/domain/types";
import { can, modelFor } from "@/domain/engine";

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

const reportNames: Record<string, string> = {
  "stock-summary": "Stock Summary",
  "stock-aging": "Stock Aging",
  purchases: "Purchase Report",
  "supplier-dues": "Supplier Ledger / Dues",
  sales: "Sales Report",
  "gross-profit": "Gross Profit",
  payments: "Daily Payment Summary",
  "customer-dues": "Customer Dues / Aging",
};

/** Resolve actual records, rather than exposing route identifiers as labels. */
export function pageBreadcrumbs(
  pathname: string,
  title: string,
  state: DemoState,
  user: User | undefined,
): BreadcrumbItem[] {
  const [module, section, id] = pathname.split("/").filter(Boolean);
  const items: BreadcrumbItem[] = [];
  const add = (label: string, href?: string) => items.push({ label, href });
  if (user?.role === "Owner") add("Dashboard", "/dashboard");
  switch (module) {
    case "dashboard":
      if (!items.length) add("Dashboard");
      break;
    case "suppliers":
      add("Suppliers", "/suppliers");
      if (section)
        add(
          section === "payments"
            ? "Payments"
            : (state.suppliers.find((s) => s.id === section)?.name ?? title),
        );
      break;
    case "customers":
      add("Customers", "/customers");
      if (section === "payments") add("Collection receipt");
      else if (section)
        add(state.customers?.find((c) => c.id === section)?.name ?? title);
      break;
    case "products":
      add("Products", "/products");
      if (section)
        add(state.models.find((m) => m.id === section)?.name ?? title);
      break;
    case "inventory": {
      add("Inventory", "/inventory");
      if (section === "purchases" && can(user, "purchase")) {
        add("Purchases", "/inventory/purchases");
        if (id)
          add(
            id === "new"
              ? "New purchase"
              : (state.purchases.find((p) => p.id === id)?.id ?? title),
          );
      } else if (section === "models") {
        add(state.models.find((m) => m.id === id)?.name ?? title);
      } else if (section === "devices") {
        const device = state.devices.find((d) => d.id === id);
        const model = device && modelFor(state, device.variantId);
        if (model) add(model.name, `/inventory/models/${model.id}`);
        add(device?.imei1 ?? title);
      } else if (section) {
        add(
          section === "verification"
            ? "Stock verification"
            : section === "adjustments"
              ? "Adjustments"
              : title,
        );
      }
      break;
    }
    case "sales":
      add("Sales", "/sales");
      if (section === "new") {
        add(id === "exchange" ? "New exchange sale" : "New sale");
      } else if (section) {
        add(
          state.sales.find((s) => s.id === section)?.id ?? title,
          `/sales/${section}`,
        );
        if (id === "invoice") add("Invoice");
      }
      break;
    case "reports":
      add("Reports", "/reports");
      add(reportNames[section ?? "stock-summary"] ?? title);
      break;
    case "settings":
      add("Settings");
      break;
    default:
      add(title);
  }
  // A current-page crumb is always text, including module index pages.
  if (items.length)
    items[items.length - 1] = { label: items[items.length - 1].label };
  return items;
}
