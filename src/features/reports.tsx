"use client";
import { paymentDescription } from "@/domain/payment-details";
import { DatePicker } from "@/components/date-picker";
import {
  SectionNavigation,
  useSectionVisibility,
} from "@/components/section-visibility";

import { useState } from "react";
import Link from "next/link";
import {
  ChartNoAxesCombined,
  Download,
  Printer,
  TrendingUp,
} from "lucide-react";
import toast from "react-hot-toast";
import { saleSettlement } from "@/domain/customers";
import { AccessDenied } from "@/components/shell";
import { today } from "@/domain/engine";
import { useDemo } from "@/store/provider";
import {
  age,
  financialEvents,
  modelFor,
  money,
  paidPurchase,
  purchaseDue,
  supplierBalance,
  variantLabel,
} from "@/domain/engine";
import {
  Button,
  Card,
  FilterLabel,
  PageHead,
  HorizontalScroll,
  Select,
  Stat,
  Table,
  Toolbar,
} from "@/components/ui";
import { csv, excel, type ExportCell } from "@/lib/export";

const reports = [
  {
    id: "customer-dues",
    name: "Customer Dues / Aging",
    description:
      "Outstanding invoices after collections, returns and cancellations, as of the selected date.",
  },
  {
    id: "stock-summary",
    name: "Stock Summary",
    description:
      "Current available and quarantined devices, with their actual acquisition cost.",
  },
  {
    id: "stock-aging",
    name: "Stock Aging",
    description:
      "Time since acquisition for devices still available, using your configured age bands.",
  },
  {
    id: "purchases",
    name: "Purchase Report",
    description:
      "Purchases, allocated payments, supplier credits and remaining dues.",
  },
  {
    id: "supplier-dues",
    name: "Supplier Ledger / Dues",
    description:
      "Current supplier positions, including opening balances, purchases, payments and credits.",
  },
  {
    id: "sales",
    name: "Sales Report",
    description:
      "Sales, returns and cancellations by event date. Open an invoice to inspect its history.",
  },
  {
    id: "gross-profit",
    name: "Gross Profit",
    description:
      "Net sales less actual device costs, adjusted on the date of each return or reversal. Before expenses.",
  },
  {
    id: "payments",
    name: "Daily Payment Summary",
    description:
      "Sales collections, customer refunds, supplier payments and supplier refunds. This is not a cash balance.",
  },
];
interface ReportRow {
  id: string;
  cells: ExportCell[];
  href: string;
}
export default function Reports({
  reportId = "stock-summary",
}: {
  reportId?: string;
}) {
  const { s, user } = useDemo();
  const [asOf, setAsOf] = useState(today());
  const [customer, setCustomer] = useState("");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [product, setProduct] = useState("");
  const [supplier, setSupplier] = useState("");
  const [method, setMethod] = useState("");
  const [status, setStatus] = useState("");
  const config = reports.find((r) => r.id === reportId);
  const sections = useSectionVisibility(
    "reports",
    user?.role === "Owner"
      ? reports.map((report) => ({
          id: report.id,
          label: report.name,
          href: `/reports/${report.id}`,
        }))
      : [],
    reportId,
  );
  if (user?.role !== "Owner") return <AccessDenied />;
  if (!config) return <PageHead title="Report not found" />;
  const inDate = (date: string) =>
    (!from || date >= from) && (!to || date <= to);
  const supplierName = (id: string) =>
    s.suppliers.find((x) => x.id === id)?.name ?? "";
  const modelName = (variantId: string) => modelFor(s, variantId)?.name ?? "";
  let headers: string[] = [],
    amounts: number[] = [],
    rows: ReportRow[] = [];
  const matchingDevices = s.devices.filter(
    (d) =>
      (!product || modelFor(s, d.variantId)?.id === product) &&
      (!supplier || d.supplierId === supplier) &&
      inDate(d.acquired),
  );
  if (reportId === "customer-dues") {
    headers = [
      "Invoice",
      "Customer",
      "Mobile",
      "Sale date",
      "Repayment date",
      "Outstanding BDT",
      "Overdue days",
      "Payment status",
    ];
    amounts = [5];
    rows = s.sales
      .filter(
        (sale) =>
          sale.customerId &&
          (!customer || sale.customerId === customer) &&
          sale.date <= asOf &&
          saleSettlement(s, sale, asOf).due > 0,
      )
      .map((sale) => {
        const balance = saleSettlement(s, sale, asOf);
        return {
          id: sale.id,
          cells: [
            sale.id,
            sale.customer,
            sale.phone,
            sale.date,
            sale.dueDate ?? "",
            balance.due / 100,
            sale.dueDate ? age(sale.dueDate, asOf) : 0,
            balance.status,
          ],
          href: `/sales/${sale.id}`,
        };
      });
  } else if (reportId === "stock-summary" || reportId === "stock-aging") {
    headers = [
      "Model / variant",
      "Supplier",
      "IMEI",
      "Acquired",
      "Age (days)",
      reportId === "stock-aging" ? "Age band" : "Status",
      "Acquisition cost BDT",
    ];
    amounts = [6];
    rows = matchingDevices
      .filter((d) =>
        reportId === "stock-aging"
          ? d.status === "In Stock"
          : ["In Stock", "Quarantined"].includes(d.status),
      )
      .filter((d) => !status || d.status === status)
      .map((d) => {
        const days = age(d.acquired);
        const boundaries = s.settings.aging;
        const band =
          days <= boundaries[0]
            ? `0–${boundaries[0]}`
            : days <= boundaries[1]
              ? `${boundaries[0] + 1}–${boundaries[1]}`
              : days <= boundaries[2]
                ? `${boundaries[1] + 1}–${boundaries[2]}`
                : `${boundaries[2] + 1}+`;
        return {
          id: d.id,
          cells: [
            `${modelName(d.variantId)} · ${variantLabel(s, d.variantId)}`,
            supplierName(d.supplierId),
            d.imei1,
            d.acquired,
            days,
            reportId === "stock-aging" ? band : d.status,
            d.cost / 100,
          ],
          href: `/inventory/devices/${d.id}`,
        };
      });
  } else if (reportId === "purchases") {
    headers = [
      "Purchase",
      "Date",
      "Supplier",
      "Units",
      "Total BDT",
      "Paid BDT",
      "Credits BDT",
      "Due BDT",
    ];
    amounts = [4, 5, 6, 7];
    rows = s.purchases
      .filter(
        (p) =>
          inDate(p.date) &&
          (!supplier || p.supplierId === supplier) &&
          (!product ||
            p.lines.some((l) => modelFor(s, l.variantId)?.id === product)),
      )
      .map((p) => ({
        id: p.id,
        cells: [
          p.id,
          p.date,
          supplierName(p.supplierId),
          p.lines.reduce((a, l) => a + l.quantity, 0),
          p.total / 100,
          paidPurchase(s, p.id) / 100,
          p.credits / 100,
          purchaseDue(s, p.id) / 100,
        ],
        href: `/inventory/purchases/${p.id}`,
      }));
  } else if (reportId === "supplier-dues") {
    headers = [
      "Supplier",
      "Opening BDT",
      "Purchases BDT",
      "Payments BDT",
      "Credits BDT",
      "Corrections BDT",
      "Outstanding BDT",
      "Advance BDT",
    ];
    amounts = [1, 2, 3, 4, 5, 6, 7];
    rows = s.suppliers
      .filter((x) => !supplier || x.id === supplier)
      .map((x) => {
        const ledger = s.ledger.filter((l) => l.supplierId === x.id);
        const sum = (type: string) =>
          ledger
            .filter((l) => l.type === type)
            .reduce((a, l) => a + l.credit - l.debit, 0) / 100;
        const balance = supplierBalance(s, x.id);
        return {
          id: x.id,
          cells: [
            x.name,
            x.opening / 100,
            sum("Purchase"),
            -sum("Payment"),
            -sum("Supplier return credit"),
            sum("Purchase correction"),
            Math.max(0, balance) / 100,
            Math.max(0, -balance) / 100,
          ],
          href: `/suppliers/${x.id}`,
        };
      });
  } else if (reportId === "sales" || reportId === "gross-profit") {
    headers =
      reportId === "gross-profit"
        ? [
            "Event date",
            "Invoice",
            "Product",
            "IMEI",
            "Event",
            "Net sales BDT",
            "Cost BDT",
            "Gross profit BDT",
          ]
        : [
            "Event date",
            "Invoice",
            "Customer",
            "Product",
            "IMEI",
            "Event",
            "Method",
            "Net revenue BDT",
          ];
    amounts = reportId === "gross-profit" ? [5, 6, 7] : [7];
    rows = financialEvents(s)
      .filter((e) => {
        const d = s.devices.find((d) => d.id === e.deviceId)!;
        return (
          inDate(e.date) &&
          (!product || modelFor(s, d.variantId)?.id === product) &&
          (!supplier || d.supplierId === supplier) &&
          (!method || e.method === method)
        );
      })
      .map((e) => {
        const d = s.devices.find((d) => d.id === e.deviceId)!;
        const sale = s.sales.find((x) => x.id === e.saleId)!;
        return {
          id: e.id,
          cells:
            reportId === "gross-profit"
              ? [
                  e.date,
                  e.saleId,
                  modelName(d.variantId),
                  d.imei1,
                  e.type,
                  e.revenue / 100,
                  e.cost / 100,
                  (e.revenue - e.cost) / 100,
                ]
              : [
                  e.date,
                  e.saleId,
                  sale.customer || "Walk-in",
                  modelName(d.variantId),
                  d.imei1,
                  e.type,
                  e.method,
                  e.revenue / 100,
                ],
          href: `/sales/${e.saleId}`,
        };
      });
  } else {
    headers = [
      "Date",
      "Type",
      "Reference",
      "Method",
      "Received BDT",
      "Paid / refunded BDT",
      "Transaction ID",
      "Account details",
    ];
    amounts = [4, 5];
    rows = s.payments
      .filter(
        (p) =>
          inDate(p.date) &&
          (!method || p.method === method) &&
          (!supplier || p.supplierId === supplier),
      )
      .map((p) => ({
        id: p.id,
        cells: [
          p.date,
          p.kind,
          p.saleId ?? p.id,
          p.method,
          [
            "Sales collection",
            "Customer collection",
            "Supplier refund",
          ].includes(p.kind)
            ? p.amount / 100
            : 0,
          ["Supplier payment", "Customer refund"].includes(p.kind)
            ? p.amount / 100
            : 0,
          p.reference,
          paymentDescription(p.paymentDetails),
        ],
        href:
          p.kind === "Customer collection"
            ? `/customers/payments/${p.id}`
            : p.saleId
              ? `/sales/${p.saleId}`
              : `/suppliers/${p.supplierId}`,
      }));
  }
  rows = rows.filter((r) =>
    r.cells.join(" ").toLowerCase().includes(search.toLowerCase()),
  );
  const data = rows.map((r) => r.cells);
  const sum = (index: number) =>
    rows.reduce(
      (a, r) =>
        a +
        (typeof r.cells[index] === "number" ? (r.cells[index] as number) : 0),
      0,
    ) * 100;
  const mainAmount =
    reportId === "customer-dues"
      ? sum(5)
      : reportId === "gross-profit"
        ? sum(7)
        : reportId === "supplier-dues"
          ? sum(6)
          : reportId === "purchases"
            ? sum(4)
            : reportId === "sales"
              ? sum(7)
              : reportId === "payments"
                ? sum(4)
                : sum(6);
  return (
    <>
      <PageHead
        title="Reports"
        description="Useful answers, drawn from the same transactions as your daily work."
        action={
          <>
            <Button variant="secondary" onClick={() => window.print()}>
              <Printer size={14} />
              Print report
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                excel(config.id, headers, data).catch(() =>
                  toast.error("Excel export failed. Try CSV instead."),
                )
              }
            >
              <Download size={14} />
              Excel
            </Button>
            <Button onClick={() => csv(config.id, headers, data)}>
              <Download size={14} />
              Export CSV
            </Button>
          </>
        }
      />
      <SectionNavigation sections={sections}>
        <HorizontalScroll className="tabs no-print" label="Reports">
          <nav className="report-section-links" aria-label="Reports">
            {sections.visibleItems.map((r) => (
              <Link
                key={r.id}
                href={`/reports/${r.id}`}
                aria-current={r.id === reportId ? "page" : undefined}
                style={{
                  borderBottom:
                    r.id === reportId
                      ? "2px solid #486ab8"
                      : "2px solid transparent",
                  paddingBottom: 13,
                  color: r.id === reportId ? "#486ab8" : "#8b96a8",
                  fontSize: 12,
                  whiteSpace: "nowrap",
                }}
              >
                {r.label}
              </Link>
            ))}
          </nav>
        </HorizontalScroll>
      </SectionNavigation>
      <div className="stats-grid">
        <Stat
          label={
            reportId === "customer-dues"
              ? "Customer outstanding"
              : reportId === "gross-profit"
                ? "Gross profit · before expenses"
                : reportId === "supplier-dues"
                  ? "Current supplier outstanding"
                  : reportId === "payments"
                    ? "Collections & supplier refunds"
                    : reportId === "purchases"
                      ? "Purchase value"
                      : reportId === "sales"
                        ? "Net sales revenue"
                        : "Matching stock value"
          }
          value={money(mainAmount)}
          icon={<TrendingUp size={17} />}
          detail="Calculated from the filtered records"
          color="green"
        />
        <Stat
          label="Matching records"
          value={rows.length}
          icon={<ChartNoAxesCombined size={17} />}
          detail={
            reportId === "supplier-dues"
              ? "Current supplier balances"
              : "Including applicable lifecycle events"
          }
        />
        {reportId === "payments" && (
          <Stat
            label="Supplier payments & customer refunds"
            value={money(sum(5))}
            icon={<Download size={17} />}
            detail="Outgoing recorded transactions"
            color="amber"
          />
        )}
      </div>
      <Card>
        <div className="section-heading">
          <div>
            <h2>{config.name}</h2>
            <p>
              {config.description}
              {reportId === "customer-dues" ? ` As of ${asOf}.` : ""}
            </p>
          </div>
        </div>
        <Toolbar
          search={search}
          onSearch={setSearch}
          placeholder="Search this report..."
        />
        <div className="filter-bar no-print">
          <FilterLabel />
          {!["supplier-dues", "customer-dues"].includes(reportId) && (
            <>
              <DatePicker
                aria-label="Report from date"

                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
              <DatePicker
                aria-label="Report to date"

                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </>
          )}
          {!["supplier-dues", "payments", "customer-dues"].includes(
            reportId,
          ) && (
            <Select
              label="All products"
              value={product}
              onChange={setProduct}
              options={s.models.map((m) => ({ value: m.id, label: m.name }))}
            />
          )}
          {reportId === "customer-dues" ? (
            <>
              <DatePicker
                aria-label="Customer dues as of date"
                max={today()}
                required
                value={asOf}
                onChange={(e) => setAsOf(e.target.value || today())}
              />
              <Select
                label="All customers"
                value={customer}
                onChange={setCustomer}
                options={(s.customers ?? []).map((c) => ({
                  value: c.id,
                  label: `${c.name} · ${c.phone}`,
                }))}
              />
            </>
          ) : (
            <Select
              label="All suppliers"
              value={supplier}
              onChange={setSupplier}
              options={s.suppliers.map((x) => ({ value: x.id, label: x.name }))}
            />
          )}
          {["sales", "gross-profit", "payments"].includes(reportId) && (
            <Select
              label="All payment methods"
              value={method}
              onChange={setMethod}
              options={["Cash", "Bank transfer", "Mobile wallet"].map(
                (value) => ({ value, label: value }),
              )}
            />
          )}{" "}
          {reportId === "stock-summary" && (
            <Select
              label="Saleable + quarantined"
              value={status}
              onChange={setStatus}
              options={["In Stock", "Quarantined"].map((value) => ({
                value,
                label: value,
              }))}
            />
          )}
        </div>
        <Table
          rows={rows}
          rowKey={(r) => r.id}
          columns={[
            ...headers.map((label, i) => ({
              label,
              sort: (r: ReportRow) => r.cells[i],
              render: (r: ReportRow) =>
                i === 0 ? (
                  <Link className="link" href={r.href}>
                    {String(r.cells[i])}
                  </Link>
                ) : reportId === "customer-dues" && i === 1 ? (
                  <Link
                    className="link"
                    href={`/customers/${s.sales.find((sale) => sale.id === r.id)?.customerId}`}
                  >
                    {String(r.cells[i])}
                  </Link>
                ) : amounts.includes(i) ? (
                  money(Number(r.cells[i]) * 100)
                ) : (
                  String(r.cells[i])
                ),
            })),
            {
              label: "Details",
              render: (r) => (
                <Link className="link" href={r.href}>
                  Open
                </Link>
              ),
            },
          ]}
        />
      </Card>
      <div className="notice no-print" style={{ marginTop: 18 }}>
        {reportId === "gross-profit"
          ? "Gross profit excludes operating expenses. Write-offs are recorded separately in stock adjustments."
          : reportId === "purchases" && product
            ? "Product filters select purchase invoices containing that model. Amounts shown are the full invoice totals."
            : reportId.startsWith("stock")
              ? "Stock reflects the current position. Date filters select acquisition dates."
              : reportId === "supplier-dues"
                ? "Balances are current. Opening balances are recorded separately from purchase transactions."
                : "CSV and Excel exports contain the same filtered records as this report, across all pages."}
      </div>
    </>
  );
}
