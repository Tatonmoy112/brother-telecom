"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  ScanLine,
  ShoppingBag,
  Plus,
} from "lucide-react";
import toast from "react-hot-toast";
import { useDemo } from "@/store/provider";
import { deviceLabel, money } from "@/domain/engine";
import { Badge, Button, Field } from "@/components/ui";

export function SalePhonePicker({
  selectedIds,
  onAdd,
}: {
  selectedIds: string[];
  onAdd: (id: string) => boolean;
}) {
  const { s, user } = useDemo();
  const [query, setQuery] = useState("");
  const [requestedPage, setPage] = useState(1);
  const input = useRef<HTMLInputElement>(null);
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const available = s.devices.filter(
    (d) => d.status === "In Stock" && !selectedIds.includes(d.id),
  );
  const matching = available.filter((d) => {
    const variant = s.variants.find((v) => v.id === d.variantId);
    const model = s.models.find((m) => m.id === variant?.modelId);
    const brand = s.brands.find((b) => b.id === model?.brandId);
    const search = [
      brand?.name,
      deviceLabel(s, d),
      d.imei1,
      d.imei2,
      variant?.code,
      variant?.attributes,
    ]
      .join(" ")
      .toLowerCase();
    return tokens.every((token) => search.includes(token));
  });
  const pages = Math.max(1, Math.ceil(matching.length / 5));
  const page = Math.min(requestedPage, pages);
  const rows = matching.slice((page - 1) * 5, page * 5);
  function add(id: string, scanned = false) {
    if (onAdd(id) && scanned) {
      setQuery("");
      setPage(1);
    }
    input.current?.focus();
  }
  function scan() {
    const imei = query.replace(/\s+/g, "");
    if (!/^\d{15}$/.test(imei)) return;
    const device = s.devices.find((d) => d.imei1 === imei || d.imei2 === imei);
    if (device) add(device.id, true);
    else toast.error("No registered device matches this IMEI.");
  }
  return (
    <div className="sale-stock-picker">
      <Field
        label="Find a phone"
        hint="Search brand, model, storage, color, region or either IMEI. Scan an exact IMEI and press Enter to add it."
      >
        <div className="search-input">
          <ScanLine size={17} aria-hidden="true" />
          <input
            ref={input}
            aria-label="Search available phones by model, variant or IMEI"
            placeholder="Search phones or scan an IMEI..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                scan();
              }
            }}
          />
        </div>
      </Field>
      <div className="sale-stock-caption" role="status" aria-live="polite">
        <strong>Available phones</strong>
        <span>
          {matching.length} matching{" "}
          {matching.length === 1 ? "phone" : "phones"} · {available.length}{" "}
          available
        </span>
      </div>
      <ul className="sale-stock-list" aria-label="Available phones">
        {rows.map((d) => {
          const variant = s.variants.find((v) => v.id === d.variantId);
          const model = s.models.find((m) => m.id === variant?.modelId);
          const brand = s.brands.find((b) => b.id === model?.brandId);
          return (
            <li key={d.id} className="sale-stock-row" data-device-id={d.id}>
              <div className="sale-stock-product">
                <strong>
                  {brand?.name} {model?.name}
                </strong>
                <p>
                  {[
                    variant?.storage,
                    variant?.color,
                    variant?.region,
                    variant?.ram,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <Badge>{d.condition || "New"}</Badge>
              </div>
              <div className="sale-stock-imeis">
                <span className="mono">IMEI: {d.imei1}</span>
                {d.imei2 && <span className="mono">IMEI 2: {d.imei2}</span>}
              </div>
              <div className="sale-stock-price">
                <small>Suggested price</small>
                <strong>{money(variant?.suggestedPrice ?? 0)}</strong>
              </div>
              <Button
                type="button"
                variant="secondary"
                aria-label={`Add phone ${d.imei1}`}
                onClick={() => add(d.id)}
              >
                <Plus size={13} />
                Add phone
              </Button>
            </li>
          );
        })}
      </ul>
      {!rows.length && (
        <div className="empty sale-stock-empty">
          <ShoppingBag size={25} />
          <h3>
            {query.trim()
              ? "No phones match your search"
              : available.length
                ? "No matching phones"
                : "No phones available to add"}
          </h3>
          <p>
            {selectedIds.length
              ? "Selected phones are listed on your invoice below."
              : query.trim()
                ? "Try another brand, model, variant or IMEI, or clear your search."
                : "Phones become available after a purchase is recorded."}
          </p>
          {query.trim() ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setQuery("");
                setPage(1);
                input.current?.focus();
              }}
            >
              Clear search
            </Button>
          ) : (
            user?.role === "Owner" &&
            !selectedIds.length && (
              <Link href="/inventory/purchases/new" className="link">
                Record a purchase
              </Link>
            )
          )}
        </div>
      )}
      {matching.length > 0 && (
        <nav
          className="sale-stock-pagination"
          aria-label="Available phones pagination"
        >
          <span>
            Showing {(page - 1) * 5 + 1}–{Math.min(page * 5, matching.length)}{" "}
            of {matching.length}
          </span>
          <div className="head-actions">
            <Button
              type="button"
              variant="ghost"
              disabled={page === 1}
              aria-label="Previous available phones"
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft size={14} />
            </Button>
            <span>
              Page {page} of {pages}
            </span>
            <Button
              type="button"
              variant="ghost"
              disabled={page === pages}
              aria-label="Next available phones"
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight size={14} />
            </Button>
          </div>
        </nav>
      )}
    </div>
  );
}
