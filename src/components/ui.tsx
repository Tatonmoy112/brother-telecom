"use client";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
  type InputHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useDemo } from "@/store/provider";
import { pageBreadcrumbs, type BreadcrumbItem } from "./breadcrumbs";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Filter,
  Inbox,
  LoaderCircle,
  Plus,
  Printer,
  Search,
  X,
} from "lucide-react";
import { money } from "@/domain/engine";
import { FloatingPanel } from "./floating-panel";
import { useFocusBoundary } from "./use-focus-boundary";
import { sectionKey, type SectionItem } from "@/lib/ui-preferences";
export { Select } from "./dropdown-select";
import { Select } from "./dropdown-select";
import { DatePicker } from "./date-picker";
import { Tooltip } from "./tooltip";
export { DatePicker } from "./date-picker";
export { Tooltip } from "./tooltip";

const PageControlsContext = createContext<{
  host: HTMLDivElement | null;
  setHost: (host: HTMLDivElement | null) => void;
} | null>(null);

/** Keep feature-owned searches and actions together without lifting form state. */
export function PageToolbarProvider({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  return (
    <PageControlsContext.Provider value={{ host, setHost }}>
      {children}
    </PageControlsContext.Provider>
  );
}

export function HorizontalScroll({
  children,
  className = "table-scroll",
  label = "Records",
}: {
  children: ReactNode;
  className?: string;
  label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  const table = className.split(" ").includes("table-scroll");
  const hint = overflow && (
    <p className="scroll-hint no-print">
      <ChevronLeft size={12} aria-hidden="true" /> Scroll horizontally to see
      more <ChevronRight size={12} aria-hidden="true" />
    </p>
  );
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () =>
      setOverflow(element.scrollWidth > element.clientWidth + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    Array.from(element.children).forEach((child) => observer.observe(child));
    measure();
    return () => observer.disconnect();
  }, [children]);
  return (
    <div className="scroll-region">
      {table && hint}
      <div
        ref={ref}
        className={className}
        role="region"
        aria-label={`${label}, scroll horizontally to see all ${table ? "columns" : "sections"}`}
        tabIndex={overflow ? 0 : undefined}
      >
        {children}
      </div>
      {!table && hint}
    </div>
  );
}

export function TransactionLayout({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const [sticky, setSticky] = useState(false);
  useLayoutEffect(() => {
    const grid = root.current;
    const summary = grid?.querySelector<HTMLElement>(":scope > .summary-card");
    const scrollArea = grid?.closest<HTMLElement>(".content");
    if (!grid || !summary || !scrollArea) return;
    const measure = () => {
      const padding = getComputedStyle(scrollArea);
      const availableHeight =
        Math.min(
          scrollArea.clientHeight,
          window.visualViewport?.height ?? Infinity,
        ) -
        parseFloat(padding.paddingTop) -
        parseFloat(padding.paddingBottom);
      setSticky(
        getComputedStyle(grid).gridTemplateColumns.split(" ").length === 2 &&
          summary.offsetHeight + 16 <= availableHeight,
      );
    };
    const observer = new ResizeObserver(measure);
    [grid, summary, scrollArea].forEach((element) => observer.observe(element));
    measure();
    window.visualViewport?.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.visualViewport?.removeEventListener("resize", measure);
    };
  }, []);
  return (
    <div ref={root} className="transaction-layout" data-summary-sticky={sticky}>
      {children}
    </div>
  );
}

export function Button({
  children,
  variant = "primary",
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger" | "ghost";
}) {
  return (
    <button className={`btn btn-${variant} ${className}`} {...props}>
      {children}
    </button>
  );
}
export function Badge({ children }: { children: ReactNode }) {
  const text = String(children);
  return (
    <span
      className={`badge ${/In Stock|Active|Paid|Completed|Owner|Released/.test(text) && !/Partially|Inactive|Unpaid/.test(text) ? "badge-green" : /Quarantined|Partial|Unpaid|Low|Staff/.test(text) ? "badge-amber" : /Cancelled|Written|Returned|Inactive|Overdue/.test(text) ? "badge-red" : "badge-blue"}`}
    >
      {children}
    </span>
  );
}
export function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <section className={`card ${className}`}>{children}</section>;
}
export function Section({
  title,
  subtitle,
  action,
  children,
  className,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card className={className}>
      <div className="section-heading">
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </Card>
  );
}
export function PageHead({
  title,
  description,
  action,
  breadcrumbs,
  utilities,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  breadcrumbs?: BreadcrumbItem[];
  utilities?: ReactNode;
}) {
  const pathname = usePathname();
  const { s, user } = useDemo();
  const controls = useContext(PageControlsContext);
  const items = breadcrumbs ?? pageBreadcrumbs(pathname, title, s, user);
  return (
    <section className="page-head">
      <div className="page-heading">
        <h1>{title}</h1>
        <nav className="breadcrumbs" aria-label="Breadcrumb">
          <ol>
            {items.map((item, index) => (
              <li key={`${index}-${item.label}`}>
                {index > 0 && <ChevronRight size={12} aria-hidden="true" />}
                {item.href && index < items.length - 1 ? (
                  <Link href={item.href}>{item.label}</Link>
                ) : (
                  <span
                    aria-current={
                      index === items.length - 1 ? "page" : undefined
                    }
                  >
                    {item.label}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </nav>
        {description && <p>{description}</p>}
      </div>
      <div className="page-controls">
        <div className="page-search-controls" ref={controls?.setHost} />
        {utilities && <div className="page-utilities">{utilities}</div>}
        {action && <div className="head-actions">{action}</div>}
      </div>
    </section>
  );
}
export function Toolbar({
  search,
  onSearch,
  placeholder = "Search records...",
  children,
  onExport,
  onPrint,
}: {
  search: string;
  onSearch: (s: string) => void;
  placeholder?: string;
  children?: ReactNode;
  onExport?: () => void;
  onPrint?: () => void;
}) {
  const controls = useContext(PageControlsContext);
  const toolbar = (
    <div className="toolbar">
      <div className="search-input">
        <Search size={16} />
        <input
          aria-label={placeholder}
          placeholder={placeholder}
          value={search}
          onChange={(e) => onSearch(e.target.value)}
        />
        {search && (
          <button aria-label="Clear search" onClick={() => onSearch("")}>
            <X size={14} />
          </button>
        )}
      </div>
      <div className="toolbar-actions">
        {children}
        {onExport && (
          <Tooltip content="Export records">
            <Button
              variant="secondary"
              className="toolbar-utility"
              aria-label="Export"
              onClick={onExport}
            >
              <Download size={15} />
            </Button>
          </Tooltip>
        )}
        {onPrint && (
          <Tooltip content="Print records">
            <Button
              variant="secondary"
              className="toolbar-utility"
              aria-label="Print"
              onClick={onPrint}
            >
              <Printer size={15} />
            </Button>
          </Tooltip>
        )}
      </div>
    </div>
  );
  return controls
    ? controls.host
      ? createPortal(toolbar, controls.host)
      : null
    : toolbar;
}
export function Tabs({
  items,
  value,
  onChange,
  idPrefix,
}: {
  items: (string | SectionItem)[];
  value: string;
  onChange: (value: string) => void;
  idPrefix?: string;
}) {
  const options = items.map((item) =>
    typeof item === "string" ? { id: sectionKey(item), label: item } : item,
  );
  return (
    <HorizontalScroll className="tabs" label="Page sections">
      <div className="tab-items" role="tablist" aria-label="Page sections">
        {options.map((item, index) => {
          const selected = value === item.label || value === item.id;
          return (
            <button
              type="button"
              key={item.id}
              id={idPrefix ? `${idPrefix}-${item.id}` : undefined}
              aria-controls={idPrefix ? `${idPrefix}-panel` : undefined}
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onKeyDown={(event) => {
                const next =
                  event.key === "ArrowRight"
                    ? (index + 1) % options.length
                    : event.key === "ArrowLeft"
                      ? (index + options.length - 1) % options.length
                      : event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? options.length - 1
                          : -1;
                if (next >= 0) {
                  event.preventDefault();
                  onChange(options[next].label);
                  event.currentTarget.parentElement
                    ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
                    [next]?.focus();
                }
              }}
              onClick={() => onChange(item.label)}
              className={selected ? "active" : ""}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </HorizontalScroll>
  );
}
export type Column<T> = {
  label: string;
  render: (row: T) => ReactNode;
  sort?: (row: T) => string | number;
  align?: "right";
};
export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <Inbox size={32} aria-hidden="true" />
      <h3>{title}</h3>
      <p>{description}</p>
      {action && <div className="empty-actions">{action}</div>}
    </div>
  );
}
export function Table<T>({
  rows,
  columns,
  rowKey,
  empty = "No matching records",
  pageSize = 10,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (r: T) => string;
  empty?: string;
  pageSize?: number;
}) {
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<{ i: number; dir: number } | null>(null);
  const sorted = [...rows];
  if (sort && columns[sort.i].sort) {
    const fn = columns[sort.i].sort!;
    sorted.sort((a, b) => {
      const x = fn(a),
        y = fn(b);
      return (
        (typeof x === "number" && typeof y === "number"
          ? x - y
          : String(x).localeCompare(String(y))) * sort.dir
      );
    });
  }
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const current = Math.min(page, pages);
  const pageNumbers = Array.from(
    { length: pages },
    (_, index) => index + 1,
  ).filter(
    (number) =>
      number === 1 || number === pages || Math.abs(number - current) <= 1,
  );
  return (
    <>
      <HorizontalScroll>
        <table>
          <thead>
            <tr>
              {columns.map((c, i) => (
                <th
                  key={c.label}
                  className={c.align === "right" ? "text-right" : ""}
                >
                  {c.sort ? (
                    <button
                      onClick={() =>
                        setSort({ i, dir: sort?.i === i ? -sort.dir : 1 })
                      }
                    >
                      {c.label} <ChevronDown size={12} />
                    </button>
                  ) : (
                    c.label
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted
              .slice((current - 1) * pageSize, current * pageSize)
              .map((r) => (
                <tr key={rowKey(r)} className="screen-table-row">
                  {columns.map((c) => (
                    <td
                      key={c.label}
                      className={c.align === "right" ? "text-right" : ""}
                    >
                      {c.render(r)}
                    </td>
                  ))}
                </tr>
              ))}
            {sorted.map((r) => (
              <tr key={`print-${rowKey(r)}`} className="print-table-row">
                {columns.map((c) => (
                  <td
                    key={c.label}
                    className={c.align === "right" ? "text-right" : ""}
                  >
                    {c.render(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <EmptyState
            title={empty}
            description="Try another search or change your filters."
          />
        )}
      </HorizontalScroll>
      <div className="pagination">
        <span>
          {rows.length
            ? `${(current - 1) * pageSize + 1}–${Math.min(current * pageSize, rows.length)} of ${rows.length} records`
            : "0 records"}
        </span>
        <nav aria-label="Pagination">
          <Button
            variant="ghost"
            disabled={current === 1}
            onClick={() => setPage(current - 1)}
            aria-label="Previous page"
          >
            <ChevronLeft size={15} />
          </Button>
          {pageNumbers.map((number, index) => (
            <span className="page-step" key={number}>
              {index > 0 && number - pageNumbers[index - 1] > 1 && (
                <span aria-hidden="true">…</span>
              )}
              <button
                type="button"
                className={`page-number ${number === current ? "active" : ""}`}
                aria-label={`Page ${number}`}
                aria-current={number === current ? "page" : undefined}
                onClick={() => setPage(number)}
              >
                {number}
              </button>
            </span>
          ))}
          <Button
            variant="ghost"
            disabled={current === pages}
            onClick={() => setPage(current + 1)}
            aria-label="Next page"
          >
            <ChevronRight size={15} />
          </Button>
        </nav>
      </div>
    </>
  );
}
export function Modal({
  title,
  subtitle,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useFocusBoundary(ref, true, onClose);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        data-focus-boundary="true"
        tabIndex={-1}
        aria-labelledby={titleId}
        className={`modal ${wide ? "modal-wide" : ""}`}
      >
        <header>
          <div>
            <h2 id={titleId}>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button
            aria-label="Close dialog"
            className="icon-button"
            onClick={onClose}
          >
            <X size={19} />
          </button>
        </header>
        <div className="modal-content">{children}</div>
      </div>
    </div>
  );
}
export function Field({
  label,
  error,
  hint,
  children,
  className = "",
}: {
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const path = usePathname();
  useLayoutEffect(() => {
    const control = root.current?.querySelector<HTMLElement>(
      'input:not([type="hidden"]),textarea,button[role="combobox"],button[aria-haspopup="listbox"]',
    );
    if (!control) return;
    if (!control.id) control.id = `${id}-input`;
    const labelElement = root.current?.querySelector("label");
    labelElement?.setAttribute("for", control.id);
    if (hint || error)
      control.setAttribute("aria-describedby", `${id}-description`);
    else control.removeAttribute("aria-describedby");
    if (error) control.setAttribute("aria-invalid", "true");
  });
  return (
    <div ref={root} className={`field ${className}`}>
      <label className="field-label">
        {path.startsWith("/inventory/purchases/new")
          ? label.replace(/\s*\*/g, "")
          : label}
      </label>
      {children}
      {hint && !error && <small id={`${id}-description`}>{hint}</small>}
      {error && (
        <small id={`${id}-description`} className="error" role="alert">
          {error}
        </small>
      )}
    </div>
  );
}
export function MoneyInput({
  value,
  onChange,
  ...props
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="money-input">
      <span>৳</span>
      <input
        {...props}
        type="number"
        step="0.01"
        min="0"
        value={value / 100 || ""}
        onChange={(e) => onChange(Math.round(Number(e.target.value) * 100))}
      />
    </div>
  );
}
export interface Option {
  value: string;
  label: string;
  disabled?: boolean;
}
export function Combo({
  value,
  onChange,
  options,
  label = "Search and select...",
  freeText,
  onTextChange,
  onCreate,
  createLabel = "Use new value",
  required = false,
  autoFocus = false,
  placeholder,
  normalizeSearch = false,
  filterOption,
  inputMode,
  invalid = false,
  emptyMessage,
  showSearchIcon = true,
}: {
  value: string;
  onChange: (s: string) => void;
  options: Option[];
  label?: string;
  freeText?: string;
  onTextChange?: (text: string) => void;
  onCreate?: (text: string) => void;
  createLabel?: string;
  required?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
  normalizeSearch?: boolean;
  filterOption?: (option: Option, query: string) => boolean;
  inputMode?: InputHTMLAttributes<HTMLInputElement>["inputMode"];
  invalid?: boolean;
  emptyMessage?: ReactNode;
  showSearchIcon?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const anchor = useRef<HTMLDivElement>(null);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (blurTimer.current) clearTimeout(blurTimer.current);
    },
    [],
  );
  const id = useId();
  const selected = options.find((o) => o.value === value);
  const searchable = (text: string) =>
    (normalizeSearch ? text.trim().replace(/\s+/g, " ") : text).toLowerCase();
  const filtered = options.filter((o) =>
    filterOption
      ? filterOption(o, query)
      : searchable(o.label).includes(searchable(query)),
  );
  const canCreate =
    !!onCreate &&
    !!query.trim() &&
    !options.some(
      (option) => searchable(option.label.trim()) === searchable(query.trim()),
    );
  const optionCount = filtered.length + (canCreate ? 1 : 0);
  function choose(index: number) {
    if (filtered[index]?.disabled) return;
    if (filtered[index]) onChange(filtered[index].value);
    else if (canCreate) onCreate?.(query.trim());
    setOpen(false);
  }
  useEffect(() => {
    if (open)
      document
        .getElementById(`${id}-${active}`)
        ?.scrollIntoView({ block: "nearest" });
  }, [active, open, id]);
  return (
    <div
      className="combo"
      ref={anchor}
      data-escape-boundary={open || undefined}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (
          next instanceof Node &&
          (event.currentTarget.contains(next) ||
            document.getElementById(id)?.contains(next))
        )
          return;
        blurTimer.current = setTimeout(() => setOpen(false), 150);
      }}
    >
      <div className="search-input">
        {showSearchIcon && <Search size={14} />}
        <input
          aria-label={label}
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-invalid={invalid || undefined}
          aria-controls={open ? id : undefined}
          aria-activedescendant={
            open && active < optionCount ? `${id}-${active}` : undefined
          }
          autoComplete="off"
          autoFocus={autoFocus}
          required={required}
          inputMode={inputMode}
          value={
            onTextChange
              ? (freeText ?? "")
              : open
                ? query
                : (selected?.label ?? "")
          }
          placeholder={placeholder ?? label}
          onClick={() => {
            if (!open) {
              setQuery(onTextChange && !selected ? (freeText ?? "") : "");
              setActive(0);
              setOpen(true);
            }
          }}
          onFocus={() => {
            if (blurTimer.current) clearTimeout(blurTimer.current);
            setQuery(onTextChange && !selected ? (freeText ?? "") : "");
            setActive(0);
            setOpen(true);
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            onTextChange?.(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Tab" && !e.shiftKey && open && !optionCount) {
              const action = document
                .getElementById(id)
                ?.querySelector<HTMLAnchorElement>("a");
              if (action) {
                e.preventDefault();
                action.focus();
                return;
              }
            }
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setActive((n) =>
                open ? Math.max(0, Math.min(n + 1, optionCount - 1)) : 0,
              );
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((n) => Math.max(0, n - 1));
            }
            if (e.key === "Enter" && open) {
              e.preventDefault();
              if (optionCount) choose(active);
              else setOpen(false);
            }
            if (e.key === "Escape") {
              e.stopPropagation();
              setOpen(false);
            }
          }}
        />
        <ChevronDown size={14} />
      </div>
      {open && (
        <FloatingPanel
          anchor={anchor}
          className="combo-options dropdown-panel"
          id={id}
          role="listbox"
          onDismiss={() => setOpen(false)}
        >
          <div
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                anchor.current?.querySelector("input")?.focus();
                setOpen(false);
              } else if (
                event.key === "Tab" &&
                event.target instanceof HTMLAnchorElement
              ) {
                if (event.shiftKey) event.preventDefault();
                anchor.current?.querySelector("input")?.focus();
                if (!event.shiftKey) setOpen(false);
              }
            }}
          >
            {filtered.map((o, i) => (
              <button
                type="button"
                tabIndex={-1}
                key={o.value}
                id={`${id}-${i}`}
                className={`dropdown-option ${i === active ? "combo-active" : ""}`}
                disabled={o.disabled}
                aria-disabled={o.disabled || undefined}
                role="option"
                aria-selected={o.value === value}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  choose(i);
                }}
              >
                <span>{o.label}</span>
                {o.value === value && <Check size={14} aria-hidden="true" />}
              </button>
            ))}
            {canCreate && (
              <button
                type="button"
                tabIndex={-1}
                id={`${id}-${filtered.length}`}
                role="option"
                aria-selected={false}
                className={active === filtered.length ? "combo-active" : ""}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(filtered.length)}
              >
                {createLabel}: “{query.trim()}”
              </button>
            )}
            {!filtered.length && !canCreate && (
              <div className="dropdown-empty" role="status">
                {emptyMessage ??
                  (onTextChange
                    ? "Use the typed value, or search for an existing option."
                    : "No matching options")}
              </div>
            )}
          </div>
        </FloatingPanel>
      )}
    </div>
  );
}
export interface FormSpec {
  name: string;
  label: string;
  type?:
    "text" | "date" | "textarea" | "money" | "select" | "number" | "checkbox";
  options?: Option[];
  required?: boolean;
  hint?: string;
  disabled?: boolean;
}
export function FormDialog({
  title,
  fields,
  initial = {},
  onSubmit,
  onClose,
  children,
  submitLabel = "Save changes",
  renderFields,
}: {
  title: string;
  fields: FormSpec[];
  initial?: Record<string, string | number | boolean>;
  onSubmit: (v: Record<string, string>) => boolean | void;
  onClose: () => void;
  children?: ReactNode;
  submitLabel?: string;
  renderFields?: (
    values: Record<string, string>,
    onChange: (key: string, value: string) => void,
  ) => ReactNode;
}) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(initial).map(([k, v]) => [k, String(v)])),
  );
  const [busy, setBusy] = useState(false);
  function submit(e: FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    try {
      if (onSubmit(values) !== false) onClose();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="form-grid">
          {fields.map((f) => (
            <Field
              key={f.name}
              label={`${f.label}${f.required ? " *" : ""}`}
              hint={f.hint}
              className={f.type === "textarea" ? "span-2" : ""}
            >
              {f.type === "textarea" ? (
                <textarea
                  required={f.required}
                  value={values[f.name] ?? ""}
                  onChange={(e) =>
                    setValues({ ...values, [f.name]: e.target.value })
                  }
                />
              ) : f.type === "select" ? (
                <Select
                  value={values[f.name] ?? ""}
                  onChange={(v) => setValues({ ...values, [f.name]: v })}
                  options={f.options ?? []}
                  label={`Select ${f.label.toLowerCase()}`}
                  disabled={f.disabled}
                  required={f.required}
                />
              ) : f.type === "checkbox" ? (
                <input
                  type="checkbox"
                  checked={values[f.name] === "true"}
                  onChange={(e) =>
                    setValues({ ...values, [f.name]: String(e.target.checked) })
                  }
                />
              ) : f.type === "money" ? (
                <MoneyInput
                  required={f.required}
                  disabled={f.disabled}
                  value={Number(values[f.name]) || 0}
                  onChange={(v) =>
                    setValues({ ...values, [f.name]: String(v) })
                  }
                />
              ) : f.type === "date" ? (
                <DatePicker
                  required={f.required}
                  disabled={f.disabled}
                  value={values[f.name] ?? ""}
                  onChange={(e) =>
                    setValues({ ...values, [f.name]: e.target.value })
                  }
                />
              ) : (
                <input
                  required={f.required}
                  disabled={f.disabled}
                  type={f.type ?? "text"}
                  value={values[f.name] ?? ""}
                  onChange={(e) =>
                    setValues({ ...values, [f.name]: e.target.value })
                  }
                />
              )}
            </Field>
          ))}
        </div>
        {renderFields?.(values, (key, value) =>
          setValues({ ...values, [key]: value }),
        )}
        {children}
        <div className="form-footer">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy} type="submit">
            {busy && <LoaderCircle size={15} />} {submitLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
export function Confirm({
  title,
  children,
  onClose,
  onConfirm,
  reason = false,
  label = "Confirm action",
  danger = false,
}: {
  title: string;
  children?: ReactNode;
  onClose: () => void;
  onConfirm: (reason: string) => boolean | void;
  reason?: boolean;
  label?: string;
  danger?: boolean;
}) {
  const [text, setText] = useState("");
  return (
    <Modal title={title} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (onConfirm(text) !== false) onClose();
        }}
      >
        <div className="confirm-body">{children}</div>
        {reason && (
          <Field label="Reason *">
            <textarea
              required
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Explain this change for the audit history"
            />
          </Field>
        )}
        <div className="form-footer">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={danger ? "danger" : "primary"}>{label}</Button>
        </div>
      </form>
    </Modal>
  );
}
export function Stat({
  label,
  value,
  icon,
  detail,
  color = "blue",
}: {
  label: string;
  value: ReactNode;
  icon: ReactNode;
  detail?: ReactNode;
  color?: string;
}) {
  return (
    <Card className="stat">
      <div className="stat-main">
        <div className={`stat-icon ${color}`}>{icon}</div>
        <div className="stat-copy">
          <span className="stat-label">{label}</span>
          <strong>{value}</strong>
        </div>
      </div>
      {detail && <div className="stat-detail">{detail}</div>}
    </Card>
  );
}
export function SummaryLine({
  label,
  value,
  total = false,
}: {
  label: string;
  value: number;
  total?: boolean;
}) {
  return (
    <div className={`summary-line ${total ? "summary-total" : ""}`}>
      <span>{label}</span>
      <strong>{money(value)}</strong>
    </div>
  );
}
export function AddButton({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <Button onClick={onClick}>
      <Plus size={16} />
      {children}
    </Button>
  );
}
export function FilterLabel() {
  return (
    <span className="filter-label">
      <Filter size={14} />
      Filters
    </span>
  );
}
