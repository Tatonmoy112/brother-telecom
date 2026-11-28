"use client";
import { useState } from "react";
import { useDemo } from "@/store/provider";
import { uid } from "@/domain/engine";
import type { Customer } from "@/domain/types";
import { FormDialog } from "@/components/ui";
import { ContactDirectory } from "./contact-directory";
const emptyContact = { name: "", phone: "", email: "", address: "", notes: "" };
export function CustomerDialog({
  customer,
  onClose,
  onSaved,
}: {
  customer?: Customer;
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const { user, run } = useDemo();
  return (
    <FormDialog
      title={customer ? "Edit customer" : "New customer"}
      onClose={onClose}
      initial={customer ? { ...customer } : { ...emptyContact, active: true }}
      fields={[
        { name: "name", label: "Customer name", required: true },
        { name: "phone", label: "Customer mobile", type: "text" },
        { name: "email", label: "Email", type: "text" },
        { name: "address", label: "Address" },
        { name: "notes", label: "Notes", type: "textarea" },
        ...(user?.role === "Owner"
          ? [
              {
                name: "active",
                label: "Active customer",
                type: "checkbox" as const,
              },
            ]
          : []),
      ]}
      onSubmit={(v) => {
        const id = run({
          type: "customer",
          record: {
            id: customer?.id ?? uid("CUS"),
            name: v.name,
            phone: v.phone,
            email: v.email,
            address: v.address,
            notes: v.notes,
            active:
              user?.role === "Owner"
                ? v.active === "true"
                : (customer?.active ?? true),
          },
        });
        if (id) onSaved?.(id);
        return !!id;
      }}
    />
  );
}

export default function Customers({
  id,
  receiptId,
}: {
  id?: string;
  receiptId?: string;
}) {
  const [edit, setEdit] = useState<Customer | "new" | null>(null);
  return (
    <>
      <ContactDirectory
        kind="customer"
        id={id}
        receiptId={receiptId}
        edit={(record) => setEdit(record ? (record as Customer) : "new")}
      />
      {edit && (
        <CustomerDialog
          customer={edit === "new" ? undefined : edit}
          onClose={() => setEdit(null)}
        />
      )}
    </>
  );
}
