"use client";
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

/** Shared by drawers and dialogs; only the uppermost boundary handles focus. */
export function useFocusBoundary(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
  onClose: () => void,
) {
  const close = useRef(onClose);
  useLayoutEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const root = ref.current;
    if (!active || !root) return;
    const previous = document.activeElement as HTMLElement | null;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const nodes = () =>
      Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex="0"]',
        ),
      ).filter(
        (element) =>
          element.getClientRects().length > 0 &&
          element.tabIndex >= 0 &&
          !element.closest("[inert]"),
      );
    const isTop = () =>
      Array.from(document.querySelectorAll('[data-focus-boundary="true"]')).at(
        -1,
      ) === root;
    const focusFirst = () => (nodes()[0] ?? root).focus();
    focusFirst();
    const key = (event: KeyboardEvent) => {
      if (!isTop()) return;
      if (event.key === "Escape") {
        // A child menu consumes the first Escape; the parent closes on the next.
        if (
          event.defaultPrevented ||
          (event.target instanceof Element &&
            event.target.closest('[data-escape-boundary="true"]'))
        )
          return;
        event.preventDefault();
        close.current();
      } else if (event.key === "Tab") {
        const focusable = nodes();
        const first = focusable[0],
          last = focusable.at(-1);
        if (!focusable.length) {
          event.preventDefault();
          root.focus();
        } else if (
          event.shiftKey &&
          (document.activeElement === first ||
            !root.contains(document.activeElement))
        ) {
          event.preventDefault();
          last?.focus();
        } else if (
          !event.shiftKey &&
          (document.activeElement === last ||
            !root.contains(document.activeElement))
        ) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    const focus = (event: FocusEvent) => {
      if (isTop() && !root.contains(event.target as Node)) focusFirst();
    };
    document.addEventListener("keydown", key);
    document.addEventListener("focusin", focus);
    return () => {
      document.body.style.overflow = oldOverflow;
      document.removeEventListener("keydown", key);
      document.removeEventListener("focusin", focus);
      if (previous?.isConnected) previous.focus();
    };
  }, [active, ref]);
}
