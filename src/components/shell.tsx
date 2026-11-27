"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Boxes,
  ChartNoAxesCombined,
  ChevronRight,
  ClipboardCheck,
  CreditCard,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Menu,
  Package,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Store,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { useDemo } from "@/store/provider";
import { can, dateLabel, deviceLabel, today } from "@/domain/engine";
import { Button, PageToolbarProvider, Select } from "./ui";
import { FloatingPanel } from "./floating-panel";
import { useFocusBoundary } from "./use-focus-boundary";

const navigation = [
  { label: "Dashboard", path: "/dashboard", icon: LayoutDashboard },
  { label: "Suppliers", path: "/suppliers", icon: Users },
  { label: "Products", path: "/products", icon: Boxes },
  { label: "Inventory", path: "/inventory", icon: Package },
  { label: "Customers", path: "/customers", icon: Users },
  { label: "Sales", path: "/sales", icon: ShoppingBag },
  { label: "Reports", path: "/reports", icon: ChartNoAxesCombined },
  { label: "Settings", path: "/settings", icon: Settings },
];
export function Brand() {
  return (
    <div className="brand">
      <div className="brand-mark">
        <Smartphone size={25} strokeWidth={1.7} />
      </div>
      <div>
        <strong>
          Brother Telecom<span style={{ color: "#7a9bd4" }}>.</span>
        </strong>
        <small>Shop management</small>
      </div>
    </div>
  );
}
export function Entry() {
  const { ready, s, login, storageError } = useDemo();
  const router = useRouter();
  if (!ready) return <Loading />;
  return (
    <div className="login-page">
      <section className="login-story">
        <Brand />
        <div>
          <div
            className="business-label"
            style={{
              background: "#ffffff15",
              color: "#d5e2ff",
              borderColor: "#ffffff25",
            }}
          >
            BUILT FOR YOUR EVERYDAY BUSINESS
          </div>
          <h1>
            Your shop.
            <br />
            Every phone.
            <br />
            One clear picture.
          </h1>
          <p>
            From your first purchase to your next sale, keep every device and
            every taka accounted for.
          </p>
          <div className="login-features">
            <div>
              <ClipboardCheck size={18} />
              Know your stock, down to the IMEI
            </div>
            <div>
              <Wallet size={18} />
              Keep supplier payments in order
            </div>
            <div>
              <ChartNoAxesCombined size={18} />
              See the story behind your sales
            </div>
          </div>
        </div>
        <footer>
          Brother Telecom · Dhaka, Bangladesh
          <br />
          <br />
          Simple to use. Made for the way you work.
        </footer>
      </section>
      <section className="login-content">
        <div className="login-box">
          <h2>Welcome to your shop</h2>
          <p>Select your account to continue.</p>
          {s.users
            .filter((u) => u.active)
            .map((u) => (
              <button
                className="role-card"
                key={u.id}
                onClick={() => {
                  login(u.id);
                  router.push(u.role === "Owner" ? "/dashboard" : "/inventory");
                }}
              >
                {u.role === "Owner" ? <ShieldCheck /> : <ShoppingBag />}
                <span>
                  <strong>Continue as {u.role}</strong>
                  <small>
                    {u.name} ·{" "}
                    {u.role === "Owner"
                      ? "Full shop overview and management"
                      : "Stock, checkout and your sales"}
                  </small>
                </span>
                <ChevronRight size={17} />
              </button>
            ))}
          {storageError && (
            <div className="notice warning" style={{ marginTop: 14 }}>
              {storageError}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
export function Loading() {
  return (
    <div className="loading-page">
      <LoaderCircle className="spin" size={25} />
      <span>Opening your shop…</span>
    </div>
  );
}
export function AccessDenied() {
  return (
    <div className="empty">
      <ShieldCheck size={40} />
      <h1>Owner access required</h1>
      <p>
        This area contains sensitive business information.
        <br />
        Switch to an Owner account to access this area.
      </p>
      <Link
        href="/inventory"
        className="btn btn-primary"
        style={{ marginTop: 20 }}
      >
        View inventory
      </Link>
    </div>
  );
}
export function Shell({ children }: { children: ReactNode }) {
  const { s, user, ready, login, storageError } = useDemo();
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const wasSearchOpen = useRef(false);
  const searchAnchor = useRef<HTMLDivElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  useFocusBoundary(sidebar, drawer && mobile, () => setMobile(false));
  useEffect(() => {
    if (searchOpen) searchAnchor.current?.querySelector("input")?.focus();
    else if (wasSearchOpen.current) {
      const toggle = document.querySelector<HTMLButtonElement>(
        '[aria-label="Open IMEI search"]',
      );
      if (toggle?.getClientRects().length) toggle.focus();
    }
    wasSearchOpen.current = searchOpen;
  }, [searchOpen]);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 1023px)");
    const resetDrawer = () => {
      setMobile(false);
      setDrawer(media.matches);
    };
    resetDrawer();
    media.addEventListener("change", resetDrawer);
    return () => media.removeEventListener("change", resetDrawer);
  }, []);
  if (!ready) return <Loading />;
  if (!user) return <Entry />;
  const visible = navigation.filter(
    (n) =>
      user.role === "Owner" ||
      ["Inventory", "Sales", "Customers"].includes(n.label) ||
      (n.label === "Products" && can(user, "purchase")),
  );
  const matches =
    query.trim().length >= 3
      ? s.devices
          .filter(
            (d) =>
              d.imei1.includes(query.trim()) || d.imei2.includes(query.trim()),
          )
          .slice(0, 7)
      : [];
  const allowed =
    user.role === "Owner" ||
    pathname.startsWith("/sales") ||
    pathname.startsWith("/customers") ||
    (pathname.startsWith("/inventory") &&
      (!pathname.includes("/purchase") || can(user, "purchase"))) ||
    (pathname.startsWith("/products") && can(user, "purchase"));
  return (
    <div
      className={`app-layout ${collapsed ? "collapsed" : ""} ${mobile ? "mobile-open" : ""}`}
    >
      <div
        className="mobile-overlay"
        aria-hidden="true"
        onClick={() => setMobile(false)}
      />
      <aside
        ref={sidebar}
        className="sidebar"
        inert={drawer && !mobile}
        data-focus-boundary={drawer && mobile ? "true" : undefined}
        role={drawer && mobile ? "dialog" : undefined}
        aria-modal={drawer && mobile ? true : undefined}
        aria-label="Workspace navigation"
        tabIndex={-1}
      >
        <button
          className="icon-button drawer-close"
          aria-label="Close navigation"
          onClick={() => setMobile(false)}
        >
          <X size={18} />
        </button>
        <Brand />
        <div className="nav-caption">WORKSPACE</div>
        <nav aria-label="Main navigation">
          {visible.map(({ label, path, icon: Icon }) => (
            <Link
              className={`nav-item ${pathname.startsWith(path) ? "active" : ""}`}
              key={path}
              href={path}
              onClick={() => setMobile(false)}
              title={label}
            >
              <span className="nav-icon">
                <Icon size={18} strokeWidth={1.7} />
              </span>
              <span>{label}</span>
              {pathname.startsWith(path) && <ChevronRight size={13} />}
            </Link>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="shop-card">
            <Store size={18} color="#6f8fc7" />
            <h3>One shop. All connected.</h3>
            <small>Dhaka · BDT · Asia/Dhaka</small>
          </div>
          <button
            className="nav-item"
            style={{
              width: "100%",
              border: 0,
              background: "transparent",
              marginTop: 13,
            }}
            onClick={() => {
              login(null);
              router.push("/");
            }}
          >
            <span className="nav-icon">
              <LogOut size={16} />
            </span>
            <span>Sign out</span>
          </button>
        </div>
      </aside>
      <div className="main-shell" inert={drawer && mobile}>
        <header className={`topbar ${searchOpen ? "search-expanded" : ""}`}>
          <div className="topbar-left">
            <button
              className="btn btn-ghost"
              aria-label="Toggle navigation"
              aria-expanded={drawer ? mobile : !collapsed}
              onClick={() => {
                if (window.matchMedia("(max-width: 1023px)").matches)
                  setMobile(!mobile);
                else setCollapsed(!collapsed);
              }}
            >
              <Menu size={20} />
            </button>
            <span>{dateLabel(today())}</span>
          </div>
          <div className="topbar-right">
            <div className="topbar-search">
              <button
                type="button"
                className="icon-button mobile-search-toggle"
                aria-label="Open IMEI search"
                aria-expanded={searchOpen}
                onClick={() => setSearchOpen(true)}
              >
                <Search size={18} />
              </button>
              <div className="search-input" ref={searchAnchor}>
                <Search size={16} />
                <input
                  aria-label="Search any IMEI"
                  placeholder="Search any IMEI…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && matches[0]) {
                      router.push(`/inventory/devices/${matches[0].id}`);
                      setQuery("");
                      setSearchOpen(false);
                    }
                    if (e.key === "Escape") {
                      setQuery("");
                      setSearchOpen(false);
                    }
                  }}
                />
                {(query || searchOpen) && (
                  <button
                    aria-label="Close IMEI search"
                    onClick={() => {
                      setQuery("");
                      setSearchOpen(false);
                    }}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              {query.length >= 3 && (
                <FloatingPanel
                  anchor={searchAnchor}
                  className="global-results"
                  width={380}
                  onDismiss={() => setQuery("")}
                >
                  {matches.map((d) => (
                    <Link
                      key={d.id}
                      href={`/inventory/devices/${d.id}`}
                      onClick={() => {
                        setQuery("");
                        setSearchOpen(false);
                      }}
                    >
                      <strong>{d.imei1}</strong>
                      <small>
                        {deviceLabel(s, d)} · {d.status}
                      </small>
                    </Link>
                  ))}
                  {!matches.length && (
                    <p style={{ padding: 15, fontSize: 12 }}>
                      No device found. Search either 15-digit IMEI.
                    </p>
                  )}
                </FloatingPanel>
              )}
            </div>
            <div className="profile">
              <div className="avatar">
                {user.name
                  .split(" ")
                  .map((x) => x[0])
                  .slice(0, 2)
                  .join("")}
              </div>
              <div>
                <strong title={user.name}>{user.name}</strong>
                <small>{user.role}</small>
              </div>
              <Select
                label="Switch account"
                value={user.id}
                options={s.users
                  .filter((u) => u.active)
                  .map((u) => ({ value: u.id, label: u.role }))}
                onChange={(id) => {
                  if (id) {
                    login(id);
                    router.push(
                      s.users.find((u) => u.id === id)?.role === "Owner"
                        ? "/dashboard"
                        : "/inventory",
                    );
                  }
                }}
              />
            </div>
          </div>
        </header>
        <main className="content">
          <div className="content-inner">
            {storageError && (
              <div className="notice warning" style={{ marginBottom: 20 }}>
                {storageError}
              </div>
            )}
            <PageToolbarProvider key={pathname}>
              {allowed ? children : <AccessDenied />}
            </PageToolbarProvider>
            <footer className="footer">
              <span>
                © {new Date().getFullYear()} <b>Brother Telecom.</b> All rights
                reserved.
              </span>
              <span>Single shop · Every device accounted for</span>
            </footer>
          </div>
        </main>
      </div>
    </div>
  );
}
export function QuickActions() {
  return (
    <div className="quick-actions">
      <div>
        <h3>Your daily essentials</h3>
        <p>Less searching. More getting things done.</p>
      </div>
      <Link className="btn" href="/inventory/purchases/new">
        <Package size={14} />
        New purchase
      </Link>
      <Link className="btn" href="/sales/new">
        <ShoppingBag size={14} />
        New sale
      </Link>
      <Link className="btn" href="/suppliers/payments">
        <CreditCard size={14} />
        Pay supplier
      </Link>
      <Button
        variant="secondary"
        onClick={() => {
          const toggle = document.querySelector<HTMLButtonElement>(
            '[aria-label="Open IMEI search"]',
          );
          if (toggle && getComputedStyle(toggle).display !== "none")
            toggle.click();
          document
            .querySelector<HTMLInputElement>('[aria-label="Search any IMEI"]')
            ?.focus();
        }}
      >
        <Search size={14} />
        Find IMEI
      </Button>
    </div>
  );
}
export function ViewLink({
  href,
  children = "View all",
}: {
  href: string;
  children?: ReactNode;
}) {
  return (
    <Link
      className="link"
      style={{
        fontSize: 11,
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
      }}
      href={href}
    >
      {children}
      <ChevronRight size={13} />
    </Link>
  );
}
