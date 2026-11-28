"use client";
import { useState } from "react";
import toast from "react-hot-toast";
import { useDemo } from "@/store/provider";
import { today, uid } from "@/domain/engine";
import type { Supplier } from "@/domain/types";
import { FormDialog, type FormSpec } from "@/components/ui";
import { ContactDirectory } from "./contact-directory";
export function SupplierDialog({
  record,
  onClose,
  onSaved,
}: {
  record?: Supplier;
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const { s, run } = useDemo();
  const fields: FormSpec[] = [
    { name: "name", label: "Supplier / business name", required: true },
    { name: "contact", label: "Contact person" },
    { name: "phone", label: "Mobile number" },
    { name: "address", label: "Address" },
    { name: "active", label: "Active supplier", type: "checkbox" },
    {
      name: "allowDuplicate",
      label: "Allow similar supplier",
      type: "checkbox",
      hint: "Check only when this is a distinct business with a similar name or phone.",
    },
    { name: "notes", label: "Notes", type: "textarea" },
  ];
  return (
    <FormDialog
      title={record ? "Edit supplier" : "New supplier"}
      fields={fields}
      initial={
        record
          ? { ...record }
          : { active: true, opening: 0, openingDate: today() }
      }
      onClose={onClose}
      onSubmit={(v) => {
        const duplicate = s.suppliers.find(
          (x) =>
            x.id !== record?.id &&
            (x.name.trim().toLowerCase() === v.name?.trim().toLowerCase() ||
              (v.phone && x.phone === v.phone)),
        );
        if (duplicate && v.allowDuplicate !== "true") {
          toast.error(
            `Similar supplier found: ${duplicate.name}. Confirm this is a distinct supplier.`,
          );
          return false;
        }
        const id = record?.id ?? uid("SUP");
        const ref = run({
          type: "supplier",
          record: {
            id,
            name: v.name ?? "",
            contact: v.contact ?? "",
            phone: v.phone ?? "",
            address: v.address ?? "",
            notes: v.notes ?? "",
            active: v.active === "true",
            opening: record?.opening ?? 0,
            openingDate: record?.openingDate || today(),
          },
        });
        if (!ref) return false;
        onSaved?.(id);
      }}
    />
  );
}
export default function Suppliers({ id }: { id?: string }) {
  const [edit, setEdit] = useState<Supplier | "new" | null>(null);
  return (
    <>
      <ContactDirectory
        kind="supplier"
        id={id}
        edit={(record) => setEdit(record ? (record as Supplier) : "new")}
      />
      {edit && (
        <SupplierDialog
          record={edit === "new" ? undefined : edit}
          onClose={() => setEdit(null)}
        />
      )}
    </>
  );
}
