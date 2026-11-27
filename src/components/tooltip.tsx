"use client";
import {
  cloneElement,
  useId,
  useRef,
  useState,
  type ReactElement,
  type HTMLAttributes,
} from "react";
import { FloatingPanel } from "./floating-panel";

export function Tooltip({
  content,
  children,
  disabled = false,
}: {
  content: string;
  children: ReactElement<HTMLAttributes<HTMLElement>>;
  disabled?: boolean;
}) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span
      ref={anchor}
      className="tooltip-anchor"
      onClick={() => setOpen(false)}
      onMouseEnter={() => !disabled && setOpen(true)}
      onMouseLeave={(event) => {
        if (!(
          event.relatedTarget instanceof Node &&
          document.getElementById(id)?.contains(event.relatedTarget)
        ))
          setOpen(false);
      }}
      onFocus={() => !disabled && setOpen(true)}
      onBlur={() => setOpen(false)}
      onKeyDown={(event) => {
        if (["Enter", " ", "ArrowDown", "ArrowUp"].includes(event.key))
          setOpen(false);
        if (open && !disabled && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
        }
      }}
    >
      {cloneElement(children, {
        "aria-describedby":
          open && !disabled ? id : children.props["aria-describedby"],
        title: undefined,
      })}
      {open && !disabled && (
        <FloatingPanel
          anchor={anchor}
          id={id}
          role="tooltip"
          className="ui-tooltip"
          width={230}
          maxPanelHeight={110}
          onMouseEnter={() => setOpen(true)}
          onMouseLeave={() => setOpen(false)}
          onDismiss={() => setOpen(false)}
        >
          {content}
        </FloatingPanel>
      )}
    </span>
  );
}
