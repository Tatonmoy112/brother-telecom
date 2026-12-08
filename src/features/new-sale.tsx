"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { useDemo } from "@/store/provider";
import { today, uid } from "@/domain/engine";
import { saleSettlement, invoicePayments } from "@/domain/customers";
import {
  saleDeviceDetails,
  salePhoneIssue,
  saleProductFields,
} from "@/domain/sale-entry";
import { invoiceDocument } from "@/lib/invoice-document";
import { InvoiceView } from "@/components/invoice";
import {
  Button,
  Combo,
  Field,
  Modal,
  MoneyInput,
  PageHead,
  Section,
  Select,
  SummaryLine,
  TransactionLayout,
} from "@/components/ui";
import type { Method } from "@/domain/types";
import { WORKSPACE_STORAGE } from "@/store/workspace";

const emptyRow = () => ({
  key: uid("ROW"),
  brand: "",
  model: "",
  storage: "",
  ram: "",
  color: "",
  deviceId: "",
  imeiQuery: "",
  price: 0,
});
type Phone = ReturnType<typeof emptyRow>;
export function NewSale({
  deviceId,
  exchangeId,
}: {
  deviceId?: string;
  exchangeId?: string;
}) {
  const { s, user, run, prepare } = useDemo();
  const router = useRouter();
  const key = useRef(uid("REQ"));
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<NonNullable<
    ReturnType<typeof prepare>
  > | null>(null);
  const [phones, setPhones] = useState<Phone[]>(() => [
    {
      ...emptyRow(),
      deviceId: deviceId ?? "",
      imeiQuery:
        s.devices.find((device) => device.id === deviceId)?.imei1 ?? "",
      ...saleDeviceDetails(s, deviceId ?? ""),
    },
  ]);
  const [customerId, setCustomerId] = useState("");
  const [customer, setCustomer] = useState({
    name: "",
    phone: "",
    address: "",
  });
  const [method, setMethod] = useState<Method>(
    s.settings.paymentMethods[0] ?? "Cash",
  );
  const [discount, setDiscount] = useState(0);
  const subtotal = phones.reduce((sum, phone) => sum + phone.price, 0);
  const total = subtotal - discount;
  const fields = saleProductFields;
  const labels = ["Brand", "Model", "ROM", "RAM", "Color"];
  const issues = phones.map((phone) => salePhoneIssue(s, phones, phone));
  const issueMessages = {
    missing: "Select an in-stock IMEI before previewing the invoice.",
    unavailable:
      "This IMEI is no longer available for sale. Select another in-stock IMEI.",
    duplicate:
      "This IMEI is already selected in another phone row. Select a different IMEI or remove the duplicate row.",
    mismatch:
      "This IMEI does not match the selected phone details. Restore the saved details or select the correct IMEI.",
  };
  function selectDevice(key: string, id: string) {
    const details = saleDeviceDetails(s, id);
    const imeiQuery = s.devices.find((device) => device.id === id)?.imei1 ?? "";
    setPhones((rows) =>
      rows.map((row) =>
        row.key === key ? { ...row, ...details, deviceId: id, imeiQuery } : row,
      ),
    );
  }
  function patch(key: string, field: (typeof fields)[number], value: string) {
    const index = fields.indexOf(field);
    setPhones((rows) =>
      rows.map((row) =>
        row.key !== key
          ? row
          : {
              ...row,
              ...Object.fromEntries(
                fields.slice(index + 1).map((name) => [name, ""]),
              ),
              [field]: value,
            },
      ),
    );
  }
  function complete(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    const invalidRow = issues.findIndex(Boolean);
    if (invalidRow !== -1) {
      toast.error(
        `Phone ${invalidRow + 1}: ${issueMessages[issues[invalidRow]!]}`,
      );
      return;
    }
    const result = prepare(
      {
        type: "saleEntry",
        newCustomer: customerId
          ? undefined
          : { ...customer, email: "", notes: "" },
        input: {
          date: today(),
          customerId: customerId || undefined,
          customer: "",
          phone: "",
          discount,
          lines: phones.map((phone) => ({
            deviceId: phone.deviceId,
            price: phone.price,
            discount: 0,
          })),
          paymentMode: "Full payment",
          received: total,
          tendered: total,
          method,
          reference: "",
          exchangeReturnId: exchangeId,
        },
      },
      key.current,
    );
    if (result) setPreview(result);
  }
  function confirmSale() {
    if (!preview || pending.current) return;
    if (
      preview.userId !== user?.id ||
      localStorage.getItem(WORKSPACE_STORAGE) !== preview.raw
    ) {
      toast.error(
        "Workspace changed. Review a refreshed invoice preview before confirming.",
      );
      setPreview(null);
      return;
    }
    pending.current = true;
    setBusy(true);
    const id = run(preview.command, key.current, preview.raw);
    if (id) router.push(`/sales/${id}/invoice`);
    else {
      pending.current = false;
      setBusy(false);
    }
  }
  const exchange = s.returns.find(
    (r) => r.id === exchangeId && r.kind === "Customer",
  );
  if (
    exchangeId &&
    (!exchange || exchange.exchangeSaleId || user?.role !== "Owner")
  )
    return <PageHead title="Exchange unavailable" />;
  return (
    <>
      <PageHead
        title={exchangeId ? "Complete an exchange" : "New sale"}
        description="Choose stock, enter a selling price and receive full payment."
        action={
          <Link className="btn btn-secondary" href="/sales">
            Sales history
          </Link>
        }
      />
      <form className="transaction-entry" onSubmit={complete}>
        <TransactionLayout>
          <div className="stack entry-details">
            <Section title="Customer details">
              <div className="card-body entry-field-container">
                <div className="entry-fields">
                  <Field label="Customer name">
                    <Combo
                      showSearchIcon={false}
                      label="Customer name"
                      required
                      value={customerId}
                      freeText={customer.name}
                      placeholder="Select or enter customer name"
                      options={(s.customers ?? [])
                        .filter((c) => c.active)
                        .map((c) => ({
                          value: c.id,
                          label: c.name + " · " + c.phone,
                        }))}
                      onChange={(id) => {
                        const found = (s.customers ?? []).find(
                          (c) => c.id === id,
                        );
                        if (found) {
                          setCustomerId(id);
                          setCustomer({
                            name: found.name,
                            phone: found.phone,
                            address: found.address,
                          });
                        }
                      }}
                      onTextChange={(name) => {
                        setCustomerId("");
                        setCustomer({ name, phone: "", address: "" });
                      }}
                    />
                  </Field>
                  <Field label="Customer number">
                    <input
                      aria-label="Customer number"
                      type="tel"
                      required
                      value={customer.phone}
                      readOnly={!!customerId}
                      onChange={(e) =>
                        setCustomer({ ...customer, phone: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="Address">
                    <input
                      aria-label="Customer address"
                      required
                      value={customer.address}
                      readOnly={!!customerId}
                      onChange={(e) =>
                        setCustomer({ ...customer, address: e.target.value })
                      }
                    />
                  </Field>
                </div>
              </div>
            </Section>
            <Section
              title="Mobile details"
              action={
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setPhones((rows) => [...rows, emptyRow()])}
                >
                  <Plus size={14} />
                  Add phone
                </Button>
              }
            >
              <div className="card-body stack">
                {!s.devices.some((d) => d.status === "In Stock") && (
                  <p className="notice">
                    No phones available.{" "}
                    {user?.role === "Owner" ? (
                      <Link href="/inventory/purchases/new" className="link">
                        Record a purchase
                      </Link>
                    ) : (
                      "Ask the Owner to receive stock."
                    )}
                  </p>
                )}
                {phones.map((phone, rowIndex) => {
                  const stock = s.devices
                    .filter(
                      (d) =>
                        d.status === "In Stock" &&
                        !phones.some(
                          (other) =>
                            other.key !== phone.key && other.deviceId === d.id,
                        ),
                    )
                    .flatMap((d) => {
                      const details = saleDeviceDetails(s, d.id);
                      return details ? [{ ...details, imei: d.imei1 }] : [];
                    });
                  const issue = issues[rowIndex];
                  const imeiOptions = stock.map((item) => ({
                    value: item.deviceId,
                    label: item.imei,
                  }));
                  return (
                    <div className="phone-entry" key={phone.key}>
                      <div className="phone-entry-heading">
                        <h3>Phone {rowIndex + 1}</h3>
                        <Button
                          type="button"
                          variant="ghost"
                          aria-label={`Remove phone ${rowIndex + 1}`}
                          disabled={phones.length === 1}
                          onClick={() =>
                            setPhones((rows) =>
                              rows.filter((row) => row.key !== phone.key),
                            )
                          }
                        >
                          <Trash2 size={14} />
                          Remove
                        </Button>
                      </div>
                      <div className="entry-fields">
                        <Field
                          label="IMEI"
                          hint={
                            issue === "missing"
                              ? issueMessages.missing
                              : undefined
                          }
                          error={
                            issue && issue !== "missing"
                              ? issueMessages[issue]
                              : undefined
                          }
                        >
                          <Combo
                            showSearchIcon={false}
                            label={`IMEI for phone ${rowIndex + 1}`}
                            placeholder="Type or paste IMEI to search"
                            inputMode="numeric"
                            value={phone.deviceId}
                            freeText={phone.imeiQuery}
                            onChange={(id) => selectDevice(phone.key, id)}
                            onTextChange={(imeiQuery) =>
                              setPhones((rows) =>
                                rows.map((row) =>
                                  row.key === phone.key
                                    ? { ...row, imeiQuery, deviceId: "" }
                                    : row,
                                ),
                              )
                            }
                            options={imeiOptions}
                            filterOption={(option) =>
                              option.label.includes(phone.imeiQuery.trim())
                            }
                            invalid={!!issue && issue !== "missing"}
                            emptyMessage={
                              <>
                                No available phone found. Check the IMEI and
                                confirm the purchase has been recorded.{" "}
                                {user?.role === "Owner" ? (
                                  <Link
                                    href="/inventory/purchases/new"
                                    className="link"
                                  >
                                    Record a purchase
                                  </Link>
                                ) : (
                                  "Ask the Owner to record the purchase or check stock availability."
                                )}
                              </>
                            }
                          />
                          {issue === "mismatch" && (
                            <Button
                              type="button"
                              variant="secondary"
                              onClick={() =>
                                selectDevice(phone.key, phone.deviceId)
                              }
                            >
                              Restore details from IMEI
                            </Button>
                          )}
                        </Field>
                        {fields.map((field, index) => {
                          const matching = stock.filter((item) =>
                            fields
                              .slice(0, index)
                              .every(
                                (parent) => item[parent] === phone[parent],
                              ),
                          );
                          const options = [
                            ...new Set(matching.map((item) => item[field])),
                          ].map((value) => ({
                            value,
                            label:
                              field === "brand"
                                ? (s.brands.find((b) => b.id === value)?.name ??
                                  value)
                                : field === "model"
                                  ? (s.models.find((m) => m.id === value)
                                      ?.name ?? value)
                                  : value === "__none"
                                    ? "Not specified"
                                    : value,
                          }));
                          return (
                            <Field label={labels[index]} key={field}>
                              <Select
                                label={`${labels[index]} for phone ${rowIndex + 1}`}
                                value={phone[field]}
                                onChange={(value) =>
                                  patch(phone.key, field, value)
                                }
                                options={options}
                                disabled={
                                  index > 0 && !phone[fields[index - 1]]
                                }
                              />
                            </Field>
                          );
                        })}
                        <Field label="Price">
                          <MoneyInput
                            aria-label={`Price for phone ${rowIndex + 1}`}
                            required
                            min="0.01"
                            value={phone.price}
                            onChange={(price) =>
                              setPhones((rows) =>
                                rows.map((row) =>
                                  row.key === phone.key
                                    ? { ...row, price }
                                    : row,
                                ),
                              )
                            }
                          />
                        </Field>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Section>
          </div>
          <Section title="Payment method" className="summary-card">
            <div className="card-body entry-payment">
              <Field label="Payment method">
                <Select
                  label="Payment method"
                  value={method}
                  onChange={(value) => setMethod(value as Method)}
                  options={s.settings.paymentMethods.map((value) => ({
                    value,
                    label: value,
                  }))}
                />
              </Field>
              <div>
                <SummaryLine label="Subtotal price" value={subtotal} />
                <Field label="Discount amount">
                  <MoneyInput
                    aria-label="Discount amount"
                    value={discount}
                    onChange={setDiscount}
                  />
                </Field>
                <SummaryLine label="Total price" value={total} total />
                <p className="muted">Paid in full on confirmation.</p>
                <Button
                  disabled={busy || issues.some(Boolean)}
                  aria-busy={busy}
                >
                  Preview invoice
                </Button>
              </div>
            </div>
          </Section>
        </TransactionLayout>
      </form>
      {preview && (
        <Modal
          title="Invoice preview - not yet saved"
          subtitle="Review this invoice. Stock and balances change only after you confirm the sale."
          wide
          onClose={() => {
            if (!busy) setPreview(null);
          }}
        >
          <InvoiceView
            document={invoiceDocument(
              preview.state.sales.find(
                (sale) => sale.id === preview.reference,
              )!,
              saleSettlement(
                preview.state,
                preview.state.sales.find(
                  (sale) => sale.id === preview.reference,
                )!,
              ),
              invoicePayments(
                preview.state,
                preview.state.sales.find(
                  (sale) => sale.id === preview.reference,
                )!,
              ),
            )}
          />
          <div className="form-footer preview-footer">
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => setPreview(null)}
            >
              Back to edit
            </Button>
            <Button
              type="button"
              disabled={busy}
              aria-busy={busy}
              onClick={confirmSale}
            >
              {busy ? "Saving sale..." : "Confirm sale"}
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
