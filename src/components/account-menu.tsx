"use client";

import { useId, useRef } from "react";
import { Check, ChevronDown, LogOut, Users } from "lucide-react";
import type { User } from "@/domain/types";
import { FloatingPanel } from "./floating-panel";

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join("");
}

export function AccountMenu({
  user,
  accounts,
  open,
  onOpenChange,
  onSwitch,
  onSignOut,
}: {
  user: User;
  accounts: User[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSwitch: (id: string) => boolean;
  onSignOut: () => boolean;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const id = useId();
  const dismiss = (restore = false) => {
    onOpenChange(false);
    if (restore) anchor.current?.focus();
  };
  return (
    <div className="account-control">
      <button
        ref={anchor}
        type="button"
        className="account-trigger"
        aria-label={`Account menu: ${user.name}, ${user.role}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => onOpenChange(!open)}
        onKeyDown={(event) => {
          if (["ArrowDown", "ArrowUp"].includes(event.key)) {
            event.preventDefault();
            onOpenChange(true);
          } else if (event.key === "Escape" && open) {
            event.preventDefault();
            dismiss(true);
          }
        }}
      >
        <span className="avatar" aria-hidden="true">
          {initials(user.name)}
        </span>
        <span className="account-trigger-copy">
          <strong>{user.name}</strong>
          <small>{user.role}</small>
        </span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {open && (
        <FloatingPanel
          anchor={anchor}
          id={id}
          role="menu"
          ariaLabel="Account menu"
          className="account-menu"
          width={296}
          maxPanelHeight={440}
          autoFocus
          onDismiss={() => dismiss()}
        >
          <div
            className="account-menu-content"
            onKeyDown={(event) => {
              const options = Array.from(
                event.currentTarget.querySelectorAll<HTMLButtonElement>(
                  '[role^="menuitem"]',
                ),
              );
              const index = options.indexOf(
                document.activeElement as HTMLButtonElement,
              );
              if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
                event.preventDefault();
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? options.length - 1
                      : (index +
                          (event.key === "ArrowDown" ? 1 : -1) +
                          options.length) %
                        options.length;
                options[next]?.focus();
              } else if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                dismiss(true);
              } else if (event.key === "Tab") {
                dismiss(true);
              }
            }}
            onBlur={(event) => {
              if (
                event.relatedTarget &&
                !event.currentTarget.contains(event.relatedTarget as Node) &&
                event.relatedTarget !== anchor.current
              )
                dismiss();
            }}
          >
            <div className="account-menu-identity" role="presentation">
              <span className="avatar" aria-hidden="true">
                {initials(user.name)}
              </span>
              <span>
                <strong>{user.name}</strong>
                <small>{user.role}</small>
              </span>
            </div>
            <div className="account-menu-label" id={`${id}-switch`}>
              <Users size={13} aria-hidden="true" />
              Switch account
            </div>
            <div role="group" aria-labelledby={`${id}-switch`}>
              {accounts
                .filter((account) => account.active)
                .map((account, index) => (
                  <button
                    key={account.id}
                    type="button"
                    role="menuitemradio"
                    aria-label={`${account.name}, ${account.role}`}
                    aria-checked={account.id === user.id}
                    data-account-id={account.id}
                    data-autofocus={index === 0 ? "true" : undefined}
                    className="account-option"
                    onClick={() => {
                      if (account.id === user.id || onSwitch(account.id))
                        dismiss(true);
                    }}
                  >
                    <span>
                      <strong>{account.name}</strong>
                      <small>{account.role}</small>
                    </span>
                    {account.id === user.id && (
                      <Check size={16} aria-hidden="true" />
                    )}
                  </button>
                ))}
            </div>
            <div className="account-menu-divider" role="separator" />
            <button
              type="button"
              role="menuitem"
              className="account-sign-out"
              onClick={() => {
                if (onSignOut()) dismiss();
              }}
            >
              <LogOut size={16} aria-hidden="true" />
              Sign out
            </button>
          </div>
        </FloatingPanel>
      )}
    </div>
  );
}
