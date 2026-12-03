// Pure business rules (docs/08-lld.md §1.1). Values in, a value or a DomainError out.
// Nothing in this package reads a database, a clock, the network or the environment.

export { DOMAIN_ERROR_CODES, DomainError, type DomainErrorCode } from "./errors.js";

export { MAX_MONEY_MINOR, parseMoney } from "./money/parse-money.js";
export { formatMoney, type MoneyStyle } from "./money/format-money.js";
export { allocate } from "./money/allocate.js";

export { isValidImei } from "./identifiers/imei.js";
export { isValidMobile, normalizeMobile } from "./identifiers/mobile.js";
export {
  assertPasswordAllowed,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  passwordLength,
  type PasswordCheck,
} from "./identifiers/password.js";
export {
  DOCUMENT_CODE_PREFIXES,
  type DocumentCodeKind,
  formatDocumentCode,
} from "./identifiers/document-code.js";

export {
  addDays,
  type BusinessDate,
  compareDates,
  daysBetween,
  isBusinessDate,
  latestDate,
} from "./dates/business-date.js";
export { assertDateAllowed, type DateCheck } from "./dates/assert-date-allowed.js";

export {
  DEVICE_EVENT_TYPES,
  DEVICE_STATUSES,
  DEVICE_TRIGGERS,
  type DeviceEventType,
  type DeviceStatus,
  type DeviceTrigger,
  eventTypeFor,
  nextDeviceStatus,
} from "./devices/device-status.js";

export { MAX_SALE_LINES, priceSale, type PricedLine, type PricedSale } from "./sales/price-sale.js";
export {
  SALE_STATUSES,
  type SaleLineState,
  type SaleStatus,
  saleStatusAfter,
} from "./sales/sale-status.js";
export { type ExchangeSettlement, settleExchange } from "./sales/settle-exchange.js";
export { type LimitCheckLine, linesBelowStaffLimit } from "./sales/staff-price-limit.js";
export { formatInvoiceNo, INVOICE_PAD_WIDTH } from "./sales/invoice-number.js";
export { OUTAGE_MAX_DAYS_BACK, type OutageSale, outageSaleDate } from "./sales/outage-sale-date.js";

export { variantDescription, type VariantParts } from "./catalog/variant-description.js";
export { mergeSuggestions } from "./catalog/merge-suggestions.js";
export { ageBand, type AgingBoundaries } from "./stock/age-band.js";

export { CSV_BYTE_ORDER_MARK, csvCell, csvLine } from "./exports/csv.js";
