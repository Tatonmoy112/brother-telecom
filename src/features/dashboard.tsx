"use client";
import { useState } from "react";
import Link from "next/link";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Boxes,
  CalendarDays,
  CircleDollarSign,
  Package,
  ShoppingBag,
  TrendingUp,
  Users,
} from "lucide-react";
import { useDemo } from "@/store/provider";
import {
  age,
  dateLabel,
  money,
  purchaseDue,
  financialEvents,
  supplierBalance,
  today,
} from "@/domain/engine";
import { Badge, PageHead, Section, Select, Stat, Table } from "@/components/ui";
import { saleSettlement } from "@/domain/customers";
import { QuickActions, ViewLink } from "@/components/shell";

export default function Dashboard() {
  const { s, user } = useDemo();
  const [period, setPeriod] = useState("today");
  const days = period === "today" ? 1 : period === "week" ? 7 : 30;
  const start = new Date(Date.parse(today()) - (days - 1) * 86400000)
    .toISOString()
    .slice(0, 10);
  const events = financialEvents(s);
  const selected = events.filter((x) => x.date >= start);
  const stock = s.devices.filter((d) => d.status === "In Stock");
  const net = selected.reduce((a, x) => a + x.revenue, 0);
  const profit = selected.reduce((a, x) => a + x.revenue - x.cost, 0);
  const units = selected.reduce((a, x) => a + x.units, 0);
  const due = s.suppliers.reduce(
    (a, x) => a + Math.max(0, supplierBalance(s, x.id)),
    0,
  );
  const chart = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(Date.parse(today()) - (6 - i) * 86400000)
      .toISOString()
      .slice(0, 10);
    return {
      date: dateLabel(date).slice(0, 6),
      sales: events
        .filter((x) => x.date === date)
        .reduce((a, x) => a + x.revenue / 100, 0),
      purchases: s.purchases
        .filter((x) => x.date === date)
        .reduce((a, x) => a + x.total / 100, 0),
    };
  });
  const low = s.models
    .map((m) => ({
      ...m,
      count: stock.filter(
        (d) => s.variants.find((v) => v.id === d.variantId)?.modelId === m.id,
      ).length,
    }))
    .filter((m) => m.count <= s.settings.lowStock);
  const title =
    period === "today"
      ? "Today’s"
      : period === "week"
        ? "This week’s"
        : "This month’s";
  return (
    <>
      <PageHead
        title={`A clear view of your business`}
        description={`Welcome back, ${user?.name.split(" ")[0]}. Here’s how your shop is doing.`}
        action={
          <>
            <CalendarDays size={15} color="#8b99ae" />
            <Select
              label="Sales period"
              value={period}
              onChange={setPeriod}
              options={[
                { value: "today", label: "Today" },
                { value: "week", label: "Last 7 days" },
                { value: "month", label: "Last 30 days" },
              ]}
            />
          </>
        }
      />
      <div className="stats-grid">
        <Stat
          label={`${title} sales`}
          value={money(net)}
          icon={<ShoppingBag size={17} />}
          detail="Net of linked refunds"
        />
        <Stat
          label={`${title} units sold`}
          value={units}
          icon={<Boxes size={17} />}
          detail="Exact devices · IMEI tracked"
          color="purple"
        />
        <Stat
          label={`${title} gross profit`}
          value={money(profit)}
          icon={<TrendingUp size={17} />}
          detail={
            <>
              <span className="up">Owner view</span> · Before expenses
            </>
          }
          color="green"
        />
        <Stat
          label="Available inventory"
          value={stock.length}
          icon={<Package size={17} />}
          detail="Current position · Saleable devices"
          color="blue"
        />
        <Stat
          label="Stock cost value"
          value={money(stock.reduce((a, d) => a + d.cost, 0))}
          icon={<CircleDollarSign size={17} />}
          detail="Current position · Acquisition cost"
          color="green"
        />
        <Stat
          label="Supplier outstanding"
          value={money(due)}
          icon={<Users size={17} />}
          detail="Current position · Across suppliers"
          color="amber"
        />
        {user?.role === "Owner" && (
          <>
            <Stat
              label="Customer outstanding"
              value={money(
                s.sales.reduce(
                  (sum, sale) => sum + saleSettlement(s, sale).due,
                  0,
                ),
              )}
              icon={<Users size={17} />}
              detail={
                <Link className="link" href="/reports/customer-dues">
                  Current position · Customer dues
                </Link>
              }
              color="amber"
            />
            <Stat
              label="Customer overdue"
              value={money(
                s.sales.reduce(
                  (sum, sale) =>
                    sum +
                    (saleSettlement(s, sale).overdue
                      ? saleSettlement(s, sale).due
                      : 0),
                  0,
                ),
              )}
              icon={<CalendarDays size={17} />}
              detail="Current position · Past repayment date"
              color="purple"
            />
          </>
        )}
      </div>
      <QuickActions />
      <div className="dashboard-main">
        <Section
          title="Business activity"
          subtitle="Sales and purchases over the last 7 days"
          action={
            <div
              style={{
                display: "flex",
                gap: 15,
                fontSize: 10,
                color: "#8c99ac",
              }}
            >
              <span style={{ color: "#486ab8" }}>● Sales</span>
              <span style={{ color: "#b6c9e6" }}>● Purchases</span>
            </div>
          }
        >
          {!s.purchases.length && !s.sales.length ? (
            <div className="empty">
              <h3>No business activity yet</h3>
              <p>Record your first purchase to start receiving stock.</p>
              <Link href="/inventory/purchases/new" className="btn btn-primary">
                New purchase
              </Link>
            </div>
          ) : (
            <div className="chart-wrap">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chart} margin={{ left: 0, right: 15 }}>
                  <defs>
                    <linearGradient
                      id="salesGradient"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop
                        offset="0%"
                        stopColor="#486ab8"
                        stopOpacity={0.15}
                      />
                      <stop offset="100%" stopColor="#486ab8" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 5"
                    vertical={false}
                    stroke="#edf0f5"
                  />
                  <XAxis
                    dataKey="date"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: "#a0aabb", fontSize: 10 }}
                    dy={8}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: "#a0aabb", fontSize: 10 }}
                    tickFormatter={(v) => `${v / 1000}k`}
                  />
                  <Tooltip
                    content={({ active, payload, label }) =>
                      active && payload?.length ? (
                        <div className="chart-tooltip">
                          <strong>{label}</strong>
                          {payload.map((entry, index) => (
                            <div key={index}>
                              <span
                                className="chart-tooltip-dot"
                                style={{ background: String(entry.color) }}
                              />
                              <span>{entry.name}</span>
                              <b>{money(Number(entry.value) * 100)}</b>
                            </div>
                          ))}
                        </div>
                      ) : null
                    }
                  />
                  <Area
                    type="monotone"
                    dataKey="purchases"
                    name="Purchases"
                    stroke="#c1d1e9"
                    fill="#f7f9fd"
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="sales"
                    name="Sales"
                    stroke="#486ab8"
                    fill="url(#salesGradient)"
                    strokeWidth={2.5}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </Section>
        <Section
          title="Supplier outstanding"
          subtitle="Current dues, highest balances first"
          action={<ViewLink href="/reports/supplier-dues" />}
        >
          {!s.suppliers.length && (
            <div className="empty">No supplier balances yet.</div>
          )}
          {[...s.suppliers]
            .sort((a, b) => supplierBalance(s, b.id) - supplierBalance(s, a.id))
            .slice(0, 4)
            .map((x, i) => (
              <Link href={`/suppliers/${x.id}`} className="list-row" key={x.id}>
                <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
                  <div className="avatar" style={{ borderRadius: 9 }}>
                    {String(i + 1).padStart(2, "0")}
                  </div>
                  <div>
                    <strong>{x.name}</strong>
                    <small>
                      {
                        s.purchases.filter(
                          (p) =>
                            p.supplierId === x.id && purchaseDue(s, p.id) > 0,
                        ).length
                      }{" "}
                      unpaid purchases
                    </small>
                  </div>
                </div>
                <span className="amount">
                  {money(Math.max(0, supplierBalance(s, x.id)))}
                </span>
              </Link>
            ))}
        </Section>
      </div>
      <div className="grid-2" style={{ marginTop: 22 }}>
        <Section
          title="Recent sales"
          subtitle="The latest transactions at your counter"
          action={<ViewLink href="/sales" />}
        >
          <Table
            pageSize={4}
            rows={[...s.sales]
              .filter((x) => x.date >= start)
              .sort((a, b) => b.date.localeCompare(a.date))}
            rowKey={(r) => r.id}
            columns={[
              {
                label: "Invoice / customer",
                render: (r) => (
                  <>
                    <Link className="link" href={`/sales/${r.id}`}>
                      {r.id}
                    </Link>
                    <small>{r.customer}</small>
                  </>
                ),
              },
              { label: "Date", render: (r) => dateLabel(r.date) },
              {
                label: "Amount",
                render: (r) => <strong>{money(r.total)}</strong>,
              },
              { label: "Status", render: (r) => <Badge>{r.status}</Badge> },
            ]}
          />
        </Section>
        <Section
          title="Recent purchases"
          subtitle="Stock received during the selected period"
          action={<ViewLink href="/inventory/purchases" />}
        >
          <Table
            pageSize={4}
            rows={[...s.purchases]
              .filter((x) => x.date >= start)
              .sort((a, b) => b.date.localeCompare(a.date))}
            rowKey={(r) => r.id}
            columns={[
              {
                label: "Purchase / supplier",
                render: (r) => (
                  <>
                    <Link
                      className="link"
                      href={`/inventory/purchases/${r.id}`}
                    >
                      {r.id}
                    </Link>
                    <small>
                      {s.suppliers.find((x) => x.id === r.supplierId)?.name}
                    </small>
                  </>
                ),
              },
              {
                label: "Units",
                render: (r) => r.lines.reduce((a, l) => a + l.quantity, 0),
              },
              { label: "Total", render: (r) => money(r.total) },
              {
                label: "Status",
                render: (r) => (
                  <Badge>
                    {purchaseDue(s, r.id) === 0
                      ? "Paid"
                      : purchaseDue(s, r.id) === r.total
                        ? "Unpaid"
                        : "Partially Paid"}
                  </Badge>
                ),
              },
            ]}
          />
        </Section>
      </div>
      <div className="grid-2" style={{ marginTop: 22 }}>
        <Section
          title="Stock needs attention"
          subtitle={`Low-stock threshold: ${s.settings.lowStock} devices`}
          action={<ViewLink href="/inventory" />}
        >
          {!s.models.length && (
            <div className="empty">
              No products yet. Products appear after you create them or record a
              purchase.
            </div>
          )}
          {low.map((m) => (
            <Link
              className="list-row"
              key={m.id}
              href={`/inventory/models/${m.id}`}
            >
              <div>
                <strong>{m.name}</strong>
                <small>Available across all variants</small>
              </div>
              <Badge>{`${m.count} left · Low stock`}</Badge>
            </Link>
          ))}
        </Section>
        <Section
          title="Aging stock"
          subtitle={`Available devices older than ${s.settings.aging[0]} days`}
          action={<ViewLink href="/reports/stock-aging" />}
        >
          {!s.devices.length && (
            <div className="empty">No stock received yet.</div>
          )}
          {stock
            .filter((d) => age(d.acquired) > s.settings.aging[0])
            .slice(0, 3)
            .map((d) => (
              <Link
                key={d.id}
                className="list-row"
                href={`/inventory/devices/${d.id}`}
              >
                <div>
                  <strong>
                    {
                      s.models.find(
                        (m) =>
                          m.id ===
                          s.variants.find((v) => v.id === d.variantId)?.modelId,
                      )?.name
                    }
                  </strong>
                  <small className="mono">{d.imei1}</small>
                </div>
                <span className="badge badge-amber">
                  {age(d.acquired)} days
                </span>
              </Link>
            ))}
        </Section>
      </div>
    </>
  );
}
