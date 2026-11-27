"use client";
import {
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  useLayoutEffect,
  useEffect,
  type ReactNode,
} from "react";
import { Filter, RotateCcw, X } from "lucide-react";
import toast from "react-hot-toast";
import { useDemo } from "@/store/provider";
import { FloatingPanel } from "./floating-panel";
import {
  hiddenSections,
  readUiPreferences,
  updateHiddenSections,
  visibleSections,
  UI_PREFERENCES_STORAGE,
  type SectionItem,
  type SectionDefaults,
  applySectionDefaults,
} from "@/lib/ui-preferences";
const changed = "brother-telecom-ui-preferences-changed";
// Failed writes stay useful for this browser visit; business storage is never touched.
let sessionPatches: Record<string, Record<string, string[]>> = {};
function stored() {
  try {
    return localStorage.getItem(UI_PREFERENCES_STORAGE) ?? "";
  } catch {
    return "";
  }
}
function snapshot() {
  return JSON.stringify([stored(), sessionPatches]);
}
function subscribe(notify: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === UI_PREFERENCES_STORAGE || event.key === null) {
      sessionPatches = {};
      notify();
    }
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(changed, notify);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(changed, notify);
  };
}
const serverSnapshot = () => '["",{}]';
export function useSectionVisibility(
  group: string,
  items: SectionItem[],
  active: string,
  defaults?: SectionDefaults,
) {
  const { user } = useDemo();
  const account = user?.id ?? "";
  const raw = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const [saved, patches] = JSON.parse(raw) as [string, typeof sessionPatches];
  const hasSession =
    Object.hasOwn(patches, account) && Object.hasOwn(patches[account], group);
  const preferences = readUiPreferences(saved);
  const effective = defaults
    ? applySectionDefaults(preferences, account, group, defaults)
    : preferences;
  const hidden = hasSession
    ? patches[account][group]
    : hiddenSections(effective, account, group);
  useEffect(() => {
    if (!account || !defaults || hasSession) return;
    if (
      Object.hasOwn(sessionPatches, account) &&
      Object.hasOwn(sessionPatches[account], group)
    )
      return;
    let next = defaults.hiddenIds;
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const before = localStorage.getItem(UI_PREFERENCES_STORAGE);
        const latest = readUiPreferences(before);
        const updated = applySectionDefaults(latest, account, group, defaults);
        if (updated === latest) return;
        next = hiddenSections(updated, account, group);
        if (localStorage.getItem(UI_PREFERENCES_STORAGE) !== before) continue;
        localStorage.setItem(UI_PREFERENCES_STORAGE, JSON.stringify(updated));
        window.dispatchEvent(new Event(changed));
        return;
      }
    } catch {
      /* retain defaults for this visit if storage is unavailable */
    }
    sessionPatches = {
      ...sessionPatches,
      [account]: { ...sessionPatches[account], [group]: next },
    };
    toast.error(
      "Tab choices apply for this visit, but could not be saved in this browser.",
    );
    window.dispatchEvent(new Event(changed));
  }, [account, group, defaults, hasSession, saved]);
  const activeId =
    items.find((item) => item.id === active || item.label === active)?.id ??
    items[0]?.id ??
    "";
  const idPrefix = useId();
  function save(next: string[]) {
    if (!account) return;
    let success = false;
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const before = localStorage.getItem(UI_PREFERENCES_STORAGE);
        const latest = readUiPreferences(before);
        const value = updateHiddenSections(
          defaults
            ? applySectionDefaults(latest, account, group, defaults)
            : latest,
          account,
          group,
          next,
        );
        if (localStorage.getItem(UI_PREFERENCES_STORAGE) !== before) continue;
        localStorage.setItem(UI_PREFERENCES_STORAGE, JSON.stringify(value));
        success = true;
        break;
      }
    } catch {
      /* use this visit's preference without changing business data */
    }
    if (success) {
      const groups = { ...(sessionPatches[account] ?? {}) };
      delete groups[group];
      sessionPatches = { ...sessionPatches, [account]: groups };
    } else {
      sessionPatches = {
        ...sessionPatches,
        [account]: { ...(sessionPatches[account] ?? {}), [group]: next },
      };
      toast.error(
        "Tab choices apply for this visit, but could not be saved in this browser.",
      );
    }
    window.dispatchEvent(new Event(changed));
  }
  return {
    items,
    activeId,
    idPrefix,
    visibleItems: visibleSections(items, hidden, activeId),
    toggle(id: string) {
      if (id !== activeId && items.some((item) => item.id === id))
        save(
          hidden.includes(id)
            ? hidden.filter((value) => value !== id)
            : [...hidden, id],
        );
    },
    showAll() {
      save([]);
    },
    panelProps: {
      role: "tabpanel" as const,
      id: `${idPrefix}-panel`,
      "aria-labelledby": `${idPrefix}-${activeId}`,
      tabIndex: 0,
    },
  };
}
/** Keep section controls reachable while only the tabs scroll horizontally. */
export function SectionNavigation({
  children,
  sections,
  vertical = false,
}: {
  children: ReactNode;
  sections: ReturnType<typeof useSectionVisibility>;
  vertical?: boolean;
}) {
  return (
    <div
      className={`section-navigation no-print${vertical ? " section-navigation-settings" : ""}`}
    >
      <div className="section-navigation-items">{children}</div>
      <div className="section-navigation-actions">
        <ManageTabs sections={sections} />
      </div>
    </div>
  );
}
export function ManageTabs({
  sections,
}: {
  sections: ReturnType<typeof useSectionVisibility>;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const id = useId();
  const { items, visibleItems, activeId, toggle, showAll } = sections;
  if (items.length < 2) return null;
  function close(focus = false) {
    setOpen(false);
    if (focus) anchor.current?.focus();
  }
  return (
    <>
      <button
        type="button"
        ref={anchor}
        className="btn btn-secondary toolbar-utility manage-tabs-trigger"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-haspopup="dialog"
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            event.stopPropagation();
            close(true);
          } else if (event.key === "Tab" && open) close();
        }}
      >
        <Filter size={14} aria-hidden="true" /> Manage tabs
      </button>
      {open && (
        <FloatingPanel
          anchor={anchor}
          width={300}
          maxPanelHeight={360}
          className="section-picker dropdown-panel"
          onDismiss={() => close()}
        >
          <div
            id={id}
            role="dialog"
            aria-label="Manage tabs"
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                close(true);
              }
            }}
            onBlur={(event) => {
              const target = event.relatedTarget as Node | null;
              if (
                target &&
                !event.currentTarget.contains(target) &&
                !anchor.current?.contains(target)
              )
                close();
            }}
          >
            <div className="section-picker-heading">
              <div>
                <strong>Visible sections</strong>
                <p aria-live="polite">
                  {visibleItems.length} of {items.length} visible
                </p>
              </div>
              <button
                type="button"
                className="icon-button"
                autoFocus
                aria-label="Close tab options"
                onClick={() => close(true)}
              >
                <X size={15} />
              </button>
            </div>
            <div className="section-picker-options">
              {items.map((item) => (
                <label key={item.id} className="section-picker-option">
                  <input
                    type="checkbox"
                    checked={visibleItems.some(
                      (visible) => visible.id === item.id,
                    )}
                    disabled={item.id === activeId}
                    onChange={() => toggle(item.id)}
                  />
                  <span>
                    {item.label}
                    {item.id === activeId && <small>Current section</small>}
                  </span>
                </label>
              ))}
            </div>
            <div className="section-picker-footer">
              <p>Switch sections before hiding the current one.</p>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={showAll}
              >
                <RotateCcw size={13} /> Show all tabs
              </button>
            </div>
          </div>
        </FloatingPanel>
      )}
    </>
  );
}

export function SettingsSections({
  sections,
  value,
  onChange,
}: {
  sections: ReturnType<typeof useSectionVisibility>;
  value: string;
  onChange: (value: string) => void;
}) {
  const nav = useRef<HTMLElement>(null);
  const [orientation, setOrientation] = useState<"horizontal" | "vertical">(
    "vertical",
  );
  useLayoutEffect(() => {
    const root = nav.current?.parentElement;
    if (!root) return;
    const measure = () =>
      setOrientation(
        getComputedStyle(root).display === "flex" ? "horizontal" : "vertical",
      );
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    measure();
    return () => observer.disconnect();
  }, []);
  return (
    <nav
      ref={nav}
      role="tablist"
      aria-label="Settings sections"
      aria-orientation={orientation}
    >
      {sections.visibleItems.map((item, index, items) => (
        <button
          type="button"
          key={item.id}
          role="tab"
          id={`${sections.idPrefix}-${item.id}`}
          aria-controls={`${sections.idPrefix}-panel`}
          aria-selected={value === item.label}
          tabIndex={value === item.label ? 0 : -1}
          className={value === item.label ? "active" : ""}
          onClick={() => onChange(item.label)}
          onKeyDown={(event) => {
            const step = ["ArrowRight", "ArrowDown"].includes(event.key)
              ? 1
              : ["ArrowLeft", "ArrowUp"].includes(event.key)
                ? -1
                : 0;
            const next =
              event.key === "Home"
                ? 0
                : event.key === "End"
                  ? items.length - 1
                  : step
                    ? (index + step + items.length) % items.length
                    : -1;
            if (next >= 0) {
              event.preventDefault();
              onChange(items[next].label);
              nav.current
                ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
                [next]?.focus();
            }
          }}
        >
          {item.label}
        </button>
      ))}
    </nav>
  );
}
