"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import type { DemoState } from "@/domain/types";
import { deviceLabel } from "@/domain/engine";
import { FloatingPanel } from "./floating-panel";

export function ShellSearch({
  state,
  expanded,
  suspended,
  onExpandedChange,
  onActivate,
}: {
  state: DemoState;
  expanded: boolean;
  suspended: boolean;
  onExpandedChange: (expanded: boolean) => void;
  onActivate: () => void;
}) {
  const router = useRouter();
  const anchor = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const wasExpanded = useRef(false);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const id = useId();
  const matches =
    query.trim().length >= 3
      ? state.devices
          .filter(
            (device) =>
              device.imei1.includes(query.trim()) ||
              device.imei2.includes(query.trim()),
          )
          .slice(0, 7)
      : [];
  const visible = !suspended && open && query.trim().length >= 3;
  useEffect(() => {
    if (expanded) anchor.current?.querySelector("input")?.focus();
    else if (wasExpanded.current && toggle.current?.getClientRects().length)
      toggle.current.focus();
    wasExpanded.current = expanded;
  }, [expanded]);
  const dismiss = () => {
    setQuery("");
    setOpen(false);
    onExpandedChange(false);
  };
  return (
    <div className="topbar-search">
      <button
        ref={toggle}
        type="button"
        className="icon-button mobile-search-toggle"
        aria-label="Open IMEI search"
        aria-expanded={expanded}
        onClick={() => {
          onActivate();
          onExpandedChange(true);
        }}
      >
        <Search size={18} aria-hidden="true" />
      </button>
      <div className="search-input" ref={anchor}>
        <Search size={16} aria-hidden="true" />
        <input
          role="combobox"
          aria-label="Search any IMEI"
          aria-autocomplete="list"
          aria-expanded={visible}
          aria-controls={visible ? id : undefined}
          aria-activedescendant={
            visible && matches[active]
              ? `${id}-${matches[active].id}`
              : undefined
          }
          placeholder="Search any IMEI…"
          value={query}
          onFocus={() => {
            onActivate();
            setOpen(true);
          }}
          onBlur={(event) => {
            if (
              event.relatedTarget &&
              !anchor.current?.contains(event.relatedTarget as Node) &&
              !document
                .getElementById(id)
                ?.contains(event.relatedTarget as Node)
            )
              setOpen(false);
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            setOpen(true);
            onActivate();
          }}
          onKeyDown={(event) => {
            if (
              ["ArrowDown", "ArrowUp"].includes(event.key) &&
              matches.length
            ) {
              event.preventDefault();
              setOpen(true);
              const next = visible
                ? (active +
                    (event.key === "ArrowDown" ? 1 : -1) +
                    matches.length) %
                  matches.length
                : 0;
              setActive(next);
              document
                .getElementById(`${id}-${matches[next].id}`)
                ?.scrollIntoView({ block: "nearest" });
            } else if (event.key === "Enter" && visible && matches[active]) {
              event.preventDefault();
              router.push(`/inventory/devices/${matches[active].id}`);
              dismiss();
            } else if (event.key === "Escape") {
              event.preventDefault();
              dismiss();
            }
          }}
        />
        {(query || expanded) && (
          <button
            type="button"
            aria-label="Close IMEI search"
            onClick={() => {
              dismiss();
              if (!expanded) anchor.current?.querySelector("input")?.focus();
            }}
          >
            <X size={15} aria-hidden="true" />
          </button>
        )}
      </div>
      {visible && (
        <FloatingPanel
          anchor={anchor}
          id={id}
          role="listbox"
          ariaLabel="IMEI search results"
          className="global-results"
          width={400}
          maxPanelHeight={340}
          onDismiss={() => setOpen(false)}
        >
          <div className="global-results-label" role="presentation">
            {matches.length ? "Matching devices" : "No matching devices"}
          </div>
          {matches.map((device, index) => (
            <Link
              key={device.id}
              id={`${id}-${device.id}`}
              role="option"
              tabIndex={-1}
              aria-selected={index === active}
              className={index === active ? "is-active" : ""}
              href={`/inventory/devices/${device.id}`}
              onMouseEnter={() => setActive(index)}
              onClick={dismiss}
            >
              <strong>
                {device.imei2.includes(query.trim()) &&
                !device.imei1.includes(query.trim())
                  ? device.imei2
                  : device.imei1}
              </strong>
              <small>{deviceLabel(state, device)}</small>
              <span className="global-result-status">{device.status}</span>
            </Link>
          ))}
          {!matches.length && (
            <p className="global-results-empty">
              Search either 15-digit IMEI to find a current or historical
              device.
            </p>
          )}
        </FloatingPanel>
      )}
    </div>
  );
}
