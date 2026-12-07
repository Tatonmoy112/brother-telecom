import type { DemoState } from "./types";

export const saleProductFields = [
  "brand",
  "model",
  "storage",
  "ram",
  "color",
] as const;

export interface SalePhoneSelection {
  deviceId: string;
  brand: string;
  model: string;
  storage: string;
  ram: string;
  color: string;
}

/** Resolve the saved inventory identity, never a price or editable catalog copy. */
export function saleDeviceDetails(
  state: DemoState,
  deviceId: string,
): SalePhoneSelection | null {
  const device = state.devices.find((record) => record.id === deviceId);
  const variant = state.variants.find(
    (record) => record.id === device?.variantId,
  );
  const model = state.models.find((record) => record.id === variant?.modelId);
  const brand = state.brands.find((record) => record.id === model?.brandId);
  if (!device || !variant || !model || !brand) return null;
  return {
    deviceId: device.id,
    brand: brand.id,
    model: model.id,
    storage: variant.storage,
    ram: variant.ram || "__none",
    color: variant.color,
  };
}

export function salePhoneIssue(
  state: DemoState,
  phones: readonly SalePhoneSelection[],
  phone: SalePhoneSelection,
) {
  if (!phone.deviceId) return "missing";
  const device = state.devices.find((record) => record.id === phone.deviceId);
  const details = saleDeviceDetails(state, phone.deviceId);
  if (device?.status !== "In Stock" || !details) return "unavailable";
  if (phones.filter((row) => row.deviceId === phone.deviceId).length > 1)
    return "duplicate";
  if (saleProductFields.some((field) => phone[field] !== details[field]))
    return "mismatch";
  return null;
}
