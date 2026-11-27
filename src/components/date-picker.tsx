"use client";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
} from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { FloatingPanel } from "./floating-panel";
import { today } from "@/domain/engine";

const iso = (date: Date) =>
  `${String(date.getFullYear()).padStart(4, "0")}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const local = (value: string) => new Date(`${value}T12:00:00`);
const display = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split("-").reverse().join("/") : "";
function parse(value: string) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  const result = match
    ? `${match[3]}-${match[2]}-${match[1]}`
    : /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? value
      : "";
  return result &&
    !Number.isNaN(local(result).valueOf()) &&
    iso(local(result)) === result
    ? result
    : "";
}
type Props = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "type" | "min" | "max"
> & {
  value: string;
  onChange: (event: { target: { value: string } }) => void;
  min?: string;
  max?: string;
};
export function DatePicker({
  value,
  onChange,
  min,
  max,
  disabled,
  required,
  id,
  ...props
}: Props) {
  const generated = useId();
  const inputId = id ?? generated;
  const anchor = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(display(value));
  const [month, setMonth] = useState((value || today()).slice(0, 7));
  const [monthText, setMonthText] = useState(String(Number(month.slice(5))));
  const [yearText, setYearText] = useState(month.slice(0, 4));
  useEffect(() => {
    setMonthText(String(Number(month.slice(5))));
    setYearText(month.slice(0, 4));
  }, [month]);
  const [focused, setFocused] = useState(value || today());
  useEffect(() => {
    setText(display(value));
  }, [value]);
  const allowed = (date: string) =>
    (!min || date >= min) && (!max || date <= max);
  const invalid = !!text && (!parse(text) || !allowed(parse(text)));
  useEffect(() => {
    input.current?.setCustomValidity(
      invalid
        ? "Enter a valid date within the allowed range (DD/MM/YYYY)."
        : "",
    );
  }, [invalid]);
  const close = () => {
    setOpen(false);
    input.current?.focus();
  };
  const choose = (date: string) => {
    setText(display(date));
    onChange({ target: { value: date } });
    close();
  };
  const moveMonth = (amount: number) => {
    const date = local(`${month}-01`);
    date.setMonth(date.getMonth() + amount);
    setMonth(iso(date).slice(0, 7));
    setFocused(iso(date));
  };
  const base = local(`${month}-01`);
  const days = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
  const label = base.toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
  });
  return (
    <div
      ref={anchor}
      className={`date-picker${disabled ? " is-disabled" : ""}`}
      data-escape-boundary={open || undefined}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <input
        {...props}
        ref={input}
        id={inputId}
        type="text"
        role="combobox"
        aria-autocomplete="none"
        aria-controls={open ? `${inputId}-calendar` : undefined}
        inputMode="numeric"
        placeholder="DD/MM/YYYY"
        value={text}
        disabled={disabled}
        required={required}
        aria-invalid={invalid || undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          const date = parse(next);
          if (!next || date) onChange({ target: { value: date } });
        }}
        onBlur={(event) => {
          const parsed = parse(event.target.value);
          if (parsed) setText(display(parsed));
          props.onBlur?.(event);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            event.preventDefault();
            event.stopPropagation();
            close();
          } else if (event.key === "ArrowDown") {
            event.preventDefault();
            setMonth((value || today()).slice(0, 7));
            setFocused(value || today());
            setOpen(true);
          }
        }}
      />
      <button
        type="button"
        className="date-trigger"
        disabled={disabled}
        aria-label={`Choose ${props["aria-label"] ?? "date"}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setMonth((value || today()).slice(0, 7));
          setFocused(value || today());
          setOpen(!open);
        }}
      >
        <CalendarDays size={16} />
      </button>
      {open && (
        <FloatingPanel
          anchor={anchor}
          id={`${inputId}-calendar`}
          ariaLabel="Choose date"
          autoFocus
          className="calendar-panel"
          role="dialog"
          width={294}
          maxPanelHeight={390}
          allowOverlap
          onDismiss={() => setOpen(false)}
        >
          <div
            aria-label="Choose date"
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                close();
                return;
              }
              if (
                !(event.target instanceof HTMLElement) ||
                !event.target.classList.contains("calendar-day")
              )
                return;
              const delta =
                event.key === "ArrowRight"
                  ? 1
                  : event.key === "ArrowLeft"
                    ? -1
                    : event.key === "ArrowDown"
                      ? 7
                      : event.key === "ArrowUp"
                        ? -7
                        : 0;
              if (
                delta ||
                event.key === "Home" ||
                event.key === "End" ||
                event.key === "PageUp" ||
                event.key === "PageDown"
              ) {
                event.preventDefault();
                const date = local(focused);
                if (delta) date.setDate(date.getDate() + delta);
                else if (event.key === "Home")
                  date.setDate(date.getDate() - date.getDay());
                else if (event.key === "End")
                  date.setDate(date.getDate() + 6 - date.getDay());
                else {
                  const day = date.getDate();
                  date.setDate(1);
                  date.setMonth(
                    date.getMonth() + (event.key === "PageUp" ? -1 : 1),
                  );
                  date.setDate(
                    Math.min(
                      day,
                      new Date(
                        date.getFullYear(),
                        date.getMonth() + 1,
                        0,
                      ).getDate(),
                    ),
                  );
                }
                const next = iso(date);
                if (allowed(next)) {
                  setFocused(next);
                  setMonth(next.slice(0, 7));
                  requestAnimationFrame(() =>
                    document
                      .querySelector<HTMLButtonElement>(
                        `[data-calendar="${inputId}"] [data-date="${next}"]`,
                      )
                      ?.focus(),
                  );
                }
              }
            }}
            data-calendar={inputId}
          >
            <div className="calendar-heading">
              <button
                type="button"
                className="icon-button"
                aria-label="Previous month"
                onClick={() => moveMonth(-1)}
              >
                <ChevronLeft size={16} />
              </button>
              <span aria-live="polite">{label}</span>
              <button
                type="button"
                className="icon-button"
                aria-label="Next month"
                onClick={() => moveMonth(1)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
            <div className="calendar-jump">
              <label>
                Month
                <input
                  aria-label="Calendar month"
                  type="number"
                  min={1}
                  max={12}
                  value={monthText}
                  onChange={(e) => {
                    setMonthText(e.target.value);
                    const n = Number(e.target.value);
                    if (n >= 1 && n <= 12)
                      setMonth(
                        `${String(base.getFullYear()).padStart(4, "0")}-${String(n).padStart(2, "0")}`,
                      );
                  }}
                  onBlur={() => setMonthText(String(base.getMonth() + 1))}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      event.currentTarget.blur();
                    }
                  }}
                />
              </label>
              <label>
                Year
                <input
                  aria-label="Calendar year"
                  type="number"
                  min={1}
                  max={9999}
                  value={yearText}
                  onChange={(e) => {
                    setYearText(e.target.value);
                    const n = Number(e.target.value);
                    if (/^\d{4}$/.test(e.target.value) && n >= 1 && n <= 9999)
                      setMonth(`${e.target.value}-${month.slice(5)}`);
                  }}
                  onBlur={() => setYearText(String(base.getFullYear()))}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      event.currentTarget.blur();
                    }
                  }}
                />
              </label>
            </div>
            <div className="calendar-grid" role="group" aria-label={label}>
              {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((day) => (
                <span className="calendar-weekday" key={day}>
                  {day}
                </span>
              ))}
              {Array.from({ length: base.getDay() }, (_, i) => (
                <span key={`blank-${i}`} />
              ))}
              {Array.from({ length: days }, (_, i) => {
                const date = `${month}-${String(i + 1).padStart(2, "0")}`;
                const active =
                  focused.slice(0, 7) === month ? focused === date : i === 0;
                return (
                  <button
                    type="button"
                    key={date}
                    data-date={date}
                    data-autofocus={active}
                    className="calendar-day"
                    disabled={!allowed(date)}
                    aria-label={local(date).toLocaleDateString("en-GB", {
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    })}
                    aria-pressed={value === date}
                    aria-current={date === today() ? "date" : undefined}
                    tabIndex={active ? 0 : -1}
                    onFocus={() => setFocused(date)}
                    onClick={() => choose(date)}
                  >
                    {i + 1}
                  </button>
                );
              })}
            </div>
            <div className="calendar-footer">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={!allowed(today())}
                onClick={() => choose(today())}
              >
                Today
              </button>
              {!required && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => choose("")}
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary"
                onClick={close}
              >
                Done
              </button>
            </div>
          </div>
        </FloatingPanel>
      )}
    </div>
  );
}
