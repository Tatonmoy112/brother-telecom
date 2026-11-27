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
  maxPanelHeight = 230,
  allowOverlap = false,
  ariaLabel,
  autoFocus,
  onMouseEnter,
  onMouseLeave,
}: {
  anchor: RefObject<HTMLElement | null>;
  children: ReactNode;
  className: string;
  id?: string;
  role?: "listbox" | "dialog" | "tooltip" | "menu";
  width?: number;
  maxPanelHeight?: number;
  allowOverlap?: boolean;
  onDismiss: () => void;
  ariaLabel?: string;
  autoFocus?: boolean;
  onMouseEnter?: React.MouseEventHandler<HTMLDivElement>;
  onMouseLeave?: React.MouseEventHandler<HTMLDivElement>;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const focused = useRef(false);
  useLayoutEffect(() => {
    if (autoFocus && placement && panel.current && !focused.current) {
      focused.current = true;
      panel.current
        .querySelector<HTMLElement>('[data-autofocus="true"]')
        ?.focus();
    }
  }, [autoFocus, placement]);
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
      const side = below >= Math.min(maxPanelHeight, above) ? "below" : "above";
      let maxHeight = Math.min(
        maxPanelHeight,
        side === "below" ? below : above,
      );
      if (allowOverlap)
        maxHeight = Math.min(maxPanelHeight, viewportHeight - 2 * margin);
      const height = Math.min(
        panel.current?.getBoundingClientRect().height || maxPanelHeight,
        maxHeight,
      );
      const next: Placement = {
        host: trigger.closest<HTMLElement>('[role="dialog"]') ?? document.body,
        left: Math.max(
          offsetX + margin,
          Math.min(rect.left, offsetX + viewportWidth - panelWidth - margin),
        ),
        top: Math.max(
          offsetY + margin,
          Math.min(
            side === "below" ? rect.bottom + 4 : rect.top - height - 4,
            offsetY + viewportHeight - height - margin,
          ),
        ),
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
  }, [anchor, width, maxPanelHeight, allowOverlap, placement?.host]);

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
      aria-label={ariaLabel}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className={`floating-panel ${className}`}
      data-placement={side}
      data-escape-boundary="true"
      style={style}
    >
      {children}
    </div>,
    host,
  );
}
