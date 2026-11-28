export type Role = "Owner" | "Sales Staff";
export type DeviceStatus =
  "In Stock" | "Sold" | "Quarantined" | "Returned to Supplier" | "Written Off";
export type Method = "Cash" | "Bank transfer" | "Mobile wallet";
export type PaymentDetails =
  | {
      kind: "bank";
      bankName: string;
      accountNumber?: string;
      accountName?: string;
      branch?: string;
    }
  | {
      kind: "mobile";
      providerName: string;
      walletNumber?: string;
      accountName?: string;
    };
export interface User {
  id: string;
  name: string;
  role: Role;
  active: boolean;
  permissions: string[];
}
export interface Supplier {
  id: string;
  name: string;
  contact: string;
  phone: string;
  address: string;
  notes: string;
  active: boolean;
  opening: number;
  openingDate: string;
}
export interface Customer {
  id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  active: boolean;
}
export interface CustomerLedgerEntry {
  id: string;
  customerId: string;
  saleId: string;
  date: string;
  type: string;
  reference: string;
  debit: number;
  credit: number;
}
export interface Brand {
  id: string;
  name: string;
  active: boolean;
}
export interface Model {
  id: string;
  brandId: string;
  name: string;
  notes: string;
  image: string;
  active: boolean;
}
export interface Variant {
  id: string;
  modelId: string;
  storage: string;
  color: string;
  region: string;
  ram: string;
  code: string;
  suggestedPrice: number;
  active: boolean;
  attributes: string;
}
export interface Device {
  targetPrice?: number;
  id: string;
  variantId: string;
  supplierId: string;
  purchaseId: string;
  imei1: string;
  imei2: string;
  serial: string;
  cost: number;
  acquired: string;
  status: DeviceStatus;
  condition: string;
  warranty: string;
  notes: string;
}
export interface DeviceEvent {
  id: string;
  deviceId: string;
  date: string;
  title: string;
  reference: string;
  notes: string;
  actor: string;
}
export interface PurchaseLine {
  variantId: string;
  quantity: number;
  rate: number;
  deviceIds: string[];
}
export interface Purchase {
  id: string;
  date: string;
  supplierId: string;
  bill: string;
  notes: string;
  lines: PurchaseLine[];
  subtotal: number;
  discount: number;
  incidental: number;
  total: number;
  credits: number;
  amendments: {
    date: string;
    reason: string;
    oldTotal: number;
    newTotal: number;
  }[];
}
export interface SaleLine {
  deviceId: string;
  price: number;
  discount: number;
  cost: number;
  description: string;
  imei1: string;
  warranty: string;
}
export interface Sale {
  paymentDetails?: PaymentDetails;
  id: string;
  date: string;
  customer: string;
  phone: string;
  customerId?: string;
  customerAddress?: string;
  customerEmail?: string;
  paymentMode?: "Full payment" | "Credit sale";
  dueDate?: string;
  cancellation?: {
    paymentDetails?: PaymentDetails;
    reference?: string;
    date: string;
    reason: string;
    dueCleared: number;
    refunded: number;
    method: Method;
  };
  lines: SaleLine[];
  total: number;
  received: number;
  tendered: number;
  method: Method;
  reference: string;
  status: "Completed" | "Partially Returned" | "Returned" | "Cancelled";
  actor: string;
  exchangeReturnId?: string;
  invoice: {
    name: string;
    address: string;
    phone: string;
    logo: string;
    warranty: string;
    terms: string;
  };
}
export interface Allocation {
  purchaseId: string;
  amount: number;
}
export interface Payment {
  returnId?: string;
  paymentDetails?: PaymentDetails;
  id: string;
  date: string;
  kind:
    | "Supplier payment"
    | "Sales collection"
    | "Customer collection"
    | "Customer refund"
    | "Supplier refund";
  supplierId?: string;
  saleId?: string;
  customerId?: string;
  customerAllocations?: { saleId: string; amount: number }[];
  receipt?: {
    business: string;
    address: string;
    phone: string;
    customer: string;
    mobile: string;
    before: number;
    after: number;
  };
  amount: number;
  method: Method;
  reference: string;
  notes: string;
  allocations: Allocation[];
  openingAllocation: number;
  advance: number;
}
export interface LedgerEntry {
  id: string;
  supplierId: string;
  date: string;
  type: string;
  reference: string;
  debit: number;
  credit: number;
}
export interface ReturnRecord {
  paymentDetails?: PaymentDetails;
  paymentReference?: string;
  id: string;
  kind: "Customer" | "Supplier";
  date: string;
  deviceId: string;
  transactionId: string;
  amount: number;
  reason: string;
  method: Method;
  settlement?: "Credit" | "Refund";
  actor: string;
  exchangeSaleId?: string;
  dueReduction?: number;
  cashRefund?: number;
}
export interface Adjustment {
  id: string;
  deviceId: string;
  date: string;
  type: string;
  reason: string;
  from: DeviceStatus;
  to: DeviceStatus;
  actor: string;
}
export interface Audit {
  id: string;
  date: string;
  action: string;
  reference: string;
  reason: string;
  actor: string;
}
export interface Settings {
  name: string;
  address: string;
  phone: string;
  logo: string;
  currency: string;
  timezone: string;
  invoicePrefix: string;
  invoiceSequence: number;
  paymentMethods: Method[];
  warranty: string;
  terms: string;
  lowStock: number;
  aging: number[];
  allowAdvances: boolean;
  attributes: Record<string, string[]>;
}
export interface DemoState {
  version: 1;
  seedRevision?: number;
  customerRevision?: number;
  customers?: Customer[];
  customerLedger?: CustomerLedgerEntry[];
  initialized: string;
  suppliers: Supplier[];
  brands: Brand[];
  models: Model[];
  variants: Variant[];
  devices: Device[];
  events: DeviceEvent[];
  purchases: Purchase[];
  sales: Sale[];
  payments: Payment[];
  ledger: LedgerEntry[];
  returns: ReturnRecord[];
  adjustments: Adjustment[];
  audit: Audit[];
  users: User[];
  settings: Settings;
  processed: string[];
}
export interface DeviceInput {
  targetPrice?: number;
  imei1: string;
  imei2: string;
  serial: string;
  condition: string;
  warranty: string;
}
export interface PurchaseInput {
  paymentDetails?: PaymentDetails;
  supplierId: string;
  date: string;
  bill: string;
  notes: string;
  lines: {
    variantId: string;
    rate: number;
    devices: DeviceInput[];
    quantity: number;
  }[];
  discount: number;
  incidental: number;
  paid: number;
  method: Method;
  reference: string;
}
export interface SaleInput {
  discount?: number;
  paymentDetails?: PaymentDetails;
  date: string;
  customer: string;
  phone: string;
  customerId?: string;
  paymentMode?: "Full payment" | "Credit sale";
  dueDate?: string;
  lines: { deviceId: string; price: number; discount: number }[];
  received: number;
  tendered: number;
  method: Method;
  reference: string;
  exchangeReturnId?: string;
}
export type EntryValue =
  { kind: "existing"; id: string } | { kind: "new"; name: string };
export interface InlineProduct {
  brand: EntryValue;
  model: EntryValue;
  storage: string;
  color: string;
  region: string;
  ram: string;
  code: string;
  suggestedPrice: number;
  attributes: string;
}
export interface PurchaseEntryInput extends Omit<
  PurchaseInput,
  "supplierId" | "lines"
> {
  supplier:
    | { kind: "existing"; id: string }
    | {
        kind: "new";
        name: string;
        contact: string;
        phone: string;
        address: string;
        notes: string;
      };
  lines: (Omit<PurchaseInput["lines"][number], "variantId"> & {
    product:
      | { kind: "existing"; id: string }
      | { kind: "new"; details: InlineProduct };
  })[];
}
export type Command =
  | { type: "purchase"; input: PurchaseInput }
  | { type: "purchaseEntry"; input: PurchaseEntryInput }
  | { type: "sale"; input: SaleInput }
  | {
      type: "saleEntry";
      input: SaleInput;
      newCustomer?: Omit<Customer, "id" | "active">;
    }
  | { type: "customer"; record: Customer }
  | {
      type: "collectCustomer";
      paymentDetails?: PaymentDetails;
      customerId: string;
      saleId?: string;
      date: string;
      amount: number;
      method: Method;
      reference: string;
      notes: string;
      expectedDues?: { saleId: string; amount: number }[];
    }
  | {
      type: "pay";
      paymentDetails?: PaymentDetails;
      supplierId: string;
      date: string;
      amount: number;
      method: Method;
      reference: string;
      notes: string;
      purchaseId?: string;
    }
  | {
      type: "customerReturn";
      paymentDetails?: PaymentDetails;
      paymentReference?: string;
      saleId: string;
      deviceId: string;
      imei: string;
      amount: number;
      reason: string;
      method: Method;
      date: string;
    }
  | {
      type: "supplierReturn";
      paymentDetails?: PaymentDetails;
      paymentReference?: string;
      deviceId: string;
      amount: number;
      reason: string;
      method: Method;
      settlement: "Credit" | "Refund";
      date: string;
    }
  | {
      type: "adjust";
      deviceId: string;
      action:
        "Quarantine" | "Release after inspection" | "Write off" | "Recover";
      reason: string;
      date: string;
    }
  | {
      type: "cancelSale";
      saleId: string;
      reason: string;
      date: string;
      method?: Method;
      reference?: string;
      paymentDetails?: PaymentDetails;
    }
  | {
      type: "amendPurchase";
      purchaseId: string;
      reason: string;
      total: number;
      date: string;
    }
  | { type: "supplier"; record: Supplier }
  | { type: "brand"; record: Brand }
  | { type: "model"; record: Model }
  | { type: "variant"; record: Variant }
  | { type: "settings"; record: Settings }
  | { type: "user"; record: User };
