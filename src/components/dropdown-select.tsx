"use client";
import {
  useId,
  useRef,
  useState,
  useEffect,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { Tooltip } from "./tooltip";
import { FloatingPanel } from "./floating-panel";
export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}
export function Select({
  value,
  onChange,
  options,
  label = "Select an option",
  disabled = false,
  required = false,
  name,
  searchable: searchEnabled,
  invalid: externalInvalid = false,
  describedBy,
  emptyMessage = "No matching options",
}: {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  label?: string;
  disabled?: boolean;
  required?: boolean;
  name?: string;
  searchable?: boolean;
  invalid?: boolean;
  describedBy?: string;
  emptyMessage?: ReactNode;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [invalid, setInvalid] = useState(false);
  const typeahead = useRef({ text: "", time: 0 });
  const id = useId(),
    listId = `${id}-list`,
    popupId = `${id}-popup`;
  const choices = [
    { value: "", label, disabled: required },
    ...options.filter((option) => option.value !== ""),
  ];
  const normalized = (text: string) =>
    text.trim().replace(/\s+/g, " ").toLowerCase();
  const filtered = choices.filter((option) =>
    normalized(option.label).includes(normalized(query)),
  );
  const selected = options.find((option) => option.value === value);
  const searchable = searchEnabled ?? options.length > 8;
  function close(restore = false) {
    setOpen(false);
    if (restore) trigger.current?.focus();
  }
  function show(last = false) {
    setQuery("");
    const index = choices.findIndex(
      (option) => option.value === value && !option.disabled,
    );
    setActive(
      last
        ? choices.findLastIndex((option) => !option.disabled)
        : index >= 0
          ? index
          : Math.max(
              0,
              choices.findIndex((option) => !option.disabled),
            ),
    );
    setOpen(true);
  }
  function choose(index: number) {
    const option = filtered[index];
    if (!option || option.disabled) return;
    onChange(option.value);
    setInvalid(false);
    close(true);
  }
  function move(step: number) {
    for (let n = 1; n <= filtered.length; n++) {
      const next = (active + step * n + filtered.length) % filtered.length;
      if (!filtered[next].disabled) {
        setActive(next);
        break;
      }
    }
  }
  function key(event: KeyboardEvent<HTMLElement>) {
    if (
      event.target instanceof HTMLElement &&
      event.target.closest(".dropdown-empty a") &&
      event.key !== "Tab" &&
      event.key !== "Escape"
    )
      return;
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === "Tab" && open) {
      const panel = document.getElementById(popupId);
      const emptyAction =
        panel?.querySelector<HTMLElement>(".dropdown-empty a");
      const searchInput =
        panel?.querySelector<HTMLInputElement>("input[type=search]");
      if (emptyAction && searchInput) {
        if (!event.shiftKey && event.target === searchInput) {
          event.preventDefault();
          emptyAction.focus();
          return;
        }
        if (event.shiftKey && event.target === emptyAction) {
          event.preventDefault();
          searchInput.focus();
          return;
        }
      }
      close();
      if (event.target !== trigger.current) trigger.current?.focus();
    } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      if (!open) {
        show(event.key === "End" || event.key === "ArrowUp");
        if (event.key === "Home")
          setActive(
            Math.max(
              0,
              choices.findIndex((option) => !option.disabled),
            ),
          );
      } else if (event.key === "Home")
        setActive(
          Math.max(
            0,
            filtered.findIndex((option) => !option.disabled),
          ),
        );
      else if (event.key === "End")
        setActive(
          Math.max(
            0,
            filtered.findLastIndex((option) => !option.disabled),
          ),
        );
      else move(event.key === "ArrowDown" ? 1 : -1);
    } else if (
      event.key === "Enter" ||
      (event.key === " " && event.target === trigger.current)
    ) {
      event.preventDefault();
      if (open) choose(active);
      else show();
    } else if (
      event.target === trigger.current &&
      event.key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      const now = Date.now();
      const text =
        (now - typeahead.current.time < 700 ? typeahead.current.text : "") +
        event.key.toLowerCase();
      typeahead.current = { text, time: now };
      const index = choices.findIndex(
        (option) =>
          !option.disabled && option.label.toLowerCase().startsWith(text),
      );
      if (index >= 0) {
        event.preventDefault();
        setQuery("");
        setActive(index);
        setOpen(true);
      }
    }
  }
  useEffect(() => {
    if (open)
      document
        .getElementById(`${id}-${active}`)
        ?.scrollIntoView({ block: "nearest" });
  }, [active, id, open]);
  return (
    <div
      className="select-wrap custom-select"
      data-escape-boundary={open && !disabled ? true : undefined}
      onBlur={(event) => {
        const target = event.relatedTarget as Node | null;
        if (
          target &&
          !event.currentTarget.contains(target) &&
          !document.getElementById(popupId)?.contains(target)
        )
          close();
      }}
    >
      <Tooltip
        content={selected?.label ?? label}
        disabled={open || disabled || externalInvalid}
      >
        <button
          type="button"
          ref={trigger}
          role="combobox"
          aria-label={label}
          aria-expanded={open && !disabled}
          aria-controls={open ? listId : undefined}
          aria-haspopup="listbox"
          aria-activedescendant={
            open && filtered[active] ? `${id}-${active}` : undefined
          }
          aria-required={required || undefined}
          aria-invalid={externalInvalid || invalid || undefined}
          aria-describedby={describedBy}
          disabled={disabled}
          className={`dropdown-trigger ${value ? "has-selection" : ""}`}
          onKeyDown={key}
          onClick={() => (open ? close() : show())}
        >
          <span>{selected?.label ?? label}</span>
          <ChevronDown size={14} aria-hidden="true" />
        </button>
      </Tooltip>
      <select
        className="select-native"
        aria-hidden="true"
        tabIndex={-1}
        name={name}
        disabled={disabled}
        required={required}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onInvalid={(event) => {
          event.preventDefault();
          setInvalid(true);
          if (
            event.currentTarget.form?.querySelector(":invalid") ===
            event.currentTarget
          )
            trigger.current?.focus();
        }}
      >
        <option value="">{label}</option>
        {options
          .filter((option) => option.value !== "")
          .map((option) => (
            <option
              key={option.value}
              value={option.value}
              disabled={option.disabled}
            >
              {option.label}
            </option>
          ))}
      </select>
      {invalid && !value && (
        <small className="error" role="alert">
          Please select an option.
        </small>
      )}
      {open && !disabled && (
        <FloatingPanel
          anchor={trigger}
          className="dropdown-panel select-panel"
          onDismiss={() => close()}
          maxPanelHeight={300}
        >
          <div id={popupId} onKeyDown={key}>
            {searchable && (
              <div className="dropdown-search">
                <Search size={14} aria-hidden="true" />
                <input
                  autoFocus
                  type="search"
                  aria-label={`Search ${label}`}
                  value={query}
                  aria-controls={listId}
                  aria-activedescendant={
                    filtered[active] ? `${id}-${active}` : undefined
                  }
                  onChange={(event) => {
                    const text = event.target.value;
                    setQuery(text);
                    setActive(
                      Math.max(
                        0,
                        choices
                          .filter((option) =>
                            normalized(option.label).includes(normalized(text)),
                          )
                          .findIndex((option) => !option.disabled),
                      ),
                    );
                  }}
                />
              </div>
            )}
            <div
              role="listbox"
              id={listId}
              aria-label={label}
              className="dropdown-options"
            >
              {filtered.map((option, index) => (
                <button
                  key={option.value}
                  type="button"
                  tabIndex={-1}
                  role="option"
                  id={`${id}-${index}`}
                  aria-selected={option.value === value}
                  aria-disabled={option.disabled || undefined}
                  disabled={option.disabled}
                  className={`dropdown-option ${index === active ? "combo-active" : ""}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(index)}
                >
                  <span>{option.label}</span>
                  {option.value === value && (
                    <Check size={14} aria-hidden="true" />
                  )}
                </button>
              ))}
              {(!filtered.length || (searchEnabled && !options.length)) && (
                <div className="dropdown-empty" role="status">
                  {emptyMessage}
                </div>
              )}
            </div>
          </div>
        </FloatingPanel>
      )}
    </div>
  );
}
