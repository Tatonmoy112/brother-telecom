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
  Menu,
  Package,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { useDemo } from "@/store/provider";
import { can, dateLabel, today } from "@/domain/engine";
import { Button, PageToolbarProvider } from "./ui";
import { AccountMenu } from "./account-menu";
import { ShellSearch } from "./shell-search";
import { useFocusBoundary } from "./use-focus-boundary";
import { Tooltip } from "./tooltip";
import { BrandLogo } from "./brand-logo";
import { branding } from "@/lib/branding";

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
export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`brand ${compact ? "brand-compact" : "brand-full"}`}>
      <BrandLogo symbol={compact} />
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
          {branding.name} · Dhaka, Bangladesh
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
                  if (!login(u.id)) return;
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
      <BrandLogo symbol className="standalone-logo" />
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
  const [searchOpen, setSearchOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const sidebar = useRef<HTMLElement>(null);
  useFocusBoundary(sidebar, drawer && mobile, () => setMobile(false));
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
        id="workspace-sidebar"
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
        <Brand compact={collapsed && !drawer} />
        <div className="sidebar-navigation">
          <div className="nav-caption">WORKSPACE</div>
          <nav aria-label="Main navigation">
            {visible.map(({ label, path, icon: Icon }) => (
              <Tooltip
                key={path}
                content={label}
                disabled={!collapsed || drawer}
              >
                <Link
                  className={`nav-item ${pathname.startsWith(path) ? "active" : ""}`}
                  key={path}
                  href={path}
                  onClick={() => setMobile(false)}
                  aria-label={label}
                  aria-current={pathname.startsWith(path) ? "page" : undefined}
                >
                  <span className="nav-icon">
                    <Icon size={18} strokeWidth={1.7} />
                  </span>
                  <span>{label}</span>
                  {pathname.startsWith(path) && <ChevronRight size={13} />}
                </Link>
              </Tooltip>
            ))}
          </nav>
        </div>
        <div className="sidebar-bottom">
          <div className="shop-card">
            <BrandLogo symbol decorative className="shop-logo" />
            <span>
              <strong>BDT</strong>
              <small>Asia/Dhaka</small>
            </span>
          </div>
        </div>
      </aside>
      <div className="main-shell" inert={drawer && mobile}>
        <header className={`topbar ${searchOpen ? "search-expanded" : ""}`}>
          <div className="topbar-left">
            <Tooltip
              content={
                drawer
                  ? "Open navigation"
                  : collapsed
                    ? "Expand navigation"
                    : "Collapse navigation"
              }
            >
              <button
                type="button"
                className="icon-button navigation-toggle"
                aria-label="Toggle navigation"
                aria-controls="workspace-sidebar"
                aria-expanded={drawer ? mobile : !collapsed}
                onClick={() => {
                  setAccountOpen(false);
                  setSearchOpen(false);
                  if (window.matchMedia("(max-width: 1023px)").matches)
                    setMobile(!mobile);
                  else setCollapsed(!collapsed);
                }}
              >
                <Menu size={20} aria-hidden="true" />
              </button>
            </Tooltip>
            <BrandLogo symbol className="mobile-topbar-logo" />
            <span className="topbar-date">{dateLabel(today())}</span>
          </div>
          <div className="topbar-right">
            <ShellSearch
              state={s}
              expanded={searchOpen}
              onExpandedChange={setSearchOpen}
              suspended={accountOpen}
              onActivate={() => setAccountOpen(false)}
            />
            <AccountMenu
              user={user}
              accounts={s.users}
              open={accountOpen}
              onOpenChange={(open) => {
                setAccountOpen(open);
                if (open) setSearchOpen(false);
              }}
              onSwitch={(id) => {
                if (!login(id)) return false;
                router.push(
                  s.users.find((account) => account.id === id)?.role === "Owner"
                    ? "/dashboard"
                    : "/inventory",
                );
                return true;
              }}
              onSignOut={() => {
                if (!login(null)) return false;
                router.push("/");
                return true;
              }}
            />
          </div>
        </header>
        <main className="content">
          <div className="content-inner">
            <div className="print-brand-header">
              <BrandLogo />
              <div>
                <strong>{s.settings.name}</strong>
                <p>{s.settings.address}</p>
                <p>{s.settings.phone}</p>
              </div>
            </div>
            {storageError && (
              <div className="notice warning shell-storage-notice">
                {storageError}
              </div>
            )}
            <div className="workspace-page">
              <PageToolbarProvider key={pathname}>
                {allowed ? children : <AccessDenied />}
              </PageToolbarProvider>
            </div>
            <WorkspaceFooter />
          </div>
        </main>
      </div>
    </div>
  );
}
function WorkspaceFooter() {
  return (
    <footer className="footer">
      <span className="footer-brand">
        <BrandLogo symbol decorative />
        &copy; {new Date().getFullYear()} <b>{branding.name}.</b> All rights
        reserved.
      </span>
      <span className="footer-context">
        BDT<span aria-hidden="true"> &middot; </span>Asia/Dhaka
      </span>
    </footer>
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
        Payment history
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
