"use client";

import {
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

interface Placement {
  host: HTMLElement;
  left: number;
  top: number;
  width: number;
  maxHeight: number;
  side: "above" | "below";
}

/** A viewport-constrained overlay that escapes cards but stays inside an active dialog. */
export function FloatingPanel({
  anchor,
  children,
  className,
  id,
  role,
  width,
  onDismiss,
}: {
  anchor: RefObject<HTMLElement | null>;
  children: ReactNode;
  className: string;
  id?: string;
  role?: "listbox";
  width?: number;
  onDismiss: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<Placement | null>(null);
  useLayoutEffect(() => {
    const position = () => {
      const trigger = anchor.current;
      if (!trigger?.isConnected) return;
      const rect = trigger.getBoundingClientRect();
      const viewport = window.visualViewport;
      const offsetX = viewport?.offsetLeft ?? 0;
      const offsetY = viewport?.offsetTop ?? 0;
      const viewportWidth = viewport?.width ?? window.innerWidth;
      const viewportHeight = viewport?.height ?? window.innerHeight;
      const scrollArea = trigger.closest<HTMLElement>(
        ".modal-content, .content",
      );
      const clip = scrollArea?.getBoundingClientRect();
      if (
        rect.bottom <= Math.max(offsetY, clip?.top ?? 0) ||
        rect.top >= Math.min(offsetY + viewportHeight, clip?.bottom ?? Infinity)
      ) {
        setPlacement(null);
        return;
      }
      const margin = 12;
      const panelWidth = Math.min(
        width ?? rect.width,
        viewportWidth - 2 * margin,
      );
      const below = Math.max(
        0,
        offsetY + viewportHeight - rect.bottom - margin - 4,
      );
      const above = Math.max(0, rect.top - offsetY - margin - 4);
      const side = below >= Math.min(230, above) ? "below" : "above";
      const maxHeight = Math.min(230, side === "below" ? below : above);
      const height = Math.min(panel.current?.scrollHeight ?? 230, maxHeight);
      const next: Placement = {
        host: trigger.closest<HTMLElement>('[role="dialog"]') ?? document.body,
        left: Math.max(
          offsetX + margin,
          Math.min(rect.left, offsetX + viewportWidth - panelWidth - margin),
        ),
        top: side === "below" ? rect.bottom + 4 : rect.top - height - 4,
        width: panelWidth,
        maxHeight,
        side,
      };
      setPlacement((old) =>
        old &&
        Object.keys(next).every(
          (key) => old[key as keyof Placement] === next[key as keyof Placement],
        )
          ? old
          : next,
      );
    };
    position();
    const observer = new ResizeObserver(position);
    if (anchor.current) observer.observe(anchor.current);
    if (panel.current) observer.observe(panel.current);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    window.visualViewport?.addEventListener("resize", position);
    window.visualViewport?.addEventListener("scroll", position);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      window.visualViewport?.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("scroll", position);
    };
  }, [anchor, width, placement?.host]);

  useLayoutEffect(() => {
    function outside(event: PointerEvent) {
      const target = event.target as Node;
      if (!anchor.current?.contains(target) && !panel.current?.contains(target))
        onDismiss();
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [anchor, onDismiss]);

  if (!placement) return null;
  const { host, side, ...style } = placement;
  return createPortal(
    <div
      ref={panel}
      id={id}
      role={role}
      className={`floating-panel ${className}`}
      data-placement={side}
      style={style}
    >
      {children}
    </div>,
    host,
  );
}
