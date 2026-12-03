// The shapes of everything that crosses the API (docs/07-api-specification.md). The API validates
// with these schemas and the web app builds its forms from the same ones.
// This file holds the shared building blocks; each module adds its own request and response schemas.

export { moneyMinorSchema, priceMinorSchema, toWireMoney } from "./primitives/money.schema.js";
export {
  businessDateSchema,
  imeiSchema,
  loginSchema,
  mobileSchema,
} from "./primitives/formats.schema.js";
export { reasonSchema, searchTextSchema, trimmedText } from "./primitives/text.schema.js";
export { idempotencyKeySchema, idSchema, ifMatchSchema } from "./primitives/id.schema.js";
export { deviceStatusSchema, saleStatusSchema } from "./primitives/enums.schema.js";

export {
  DEFAULT_PAGE_SIZE,
  listQuerySchema,
  type ListSort,
  MAX_PAGE,
  MAX_PAGE_SIZE,
} from "./lists/list-query.schema.js";
export { listResponseSchema, noSummarySchema } from "./lists/list-response.schema.js";

export {
  ERROR_CATALOGUE,
  ERROR_CODES,
  type ErrorCode,
  isErrorCode,
} from "./errors/error-catalogue.js";
export {
  buildProblem,
  type FieldError,
  type FieldErrorInput,
  type Problem,
  problemSchema,
} from "./errors/problem.schema.js";

export {
  type ChangePasswordRequest,
  changePasswordRequestSchema,
  type ChangePasswordResponse,
  changePasswordResponseSchema,
  type LoginRequest,
  loginRequestSchema,
  type LoginResponse,
  loginResponseSchema,
  type LoginVerifyRequest,
  loginVerifyRequestSchema,
  type OwnSession,
  ownSessionSchema,
  type OwnSessionsResponse,
  ownSessionsResponseSchema,
  type Permission,
  PERMISSIONS,
  type Role,
  ROLES,
  type SessionsEndedResponse,
  sessionsEndedResponseSchema,
  type SessionUser,
  sessionUserSchema,
  type StepUpRequest,
  stepUpRequestSchema,
  type TotpConfirmRequest,
  totpConfirmRequestSchema,
  type TotpConfirmResponse,
  totpConfirmResponseSchema,
  type TotpEnrolRequest,
  totpEnrolRequestSchema,
  type TotpEnrolResponse,
  totpEnrolResponseSchema,
} from "./auth/auth.schema.js";

export {
  type ManagedUser,
  managedUserSchema,
  type PasswordConfirmRequest,
  passwordConfirmRequestSchema,
  type ResetPasswordRequest,
  resetPasswordRequestSchema,
  type UserCreateRequest,
  userCreateRequestSchema,
  type UserListQuery,
  userListQuerySchema,
  type UserListResponse,
  userListResponseSchema,
  type UserUpdateRequest,
  userUpdateRequestSchema,
} from "./users/users.schema.js";

export {
  type AcknowledgeNoticesRequest,
  acknowledgeNoticesRequestSchema,
  NOTICE_KINDS,
  type NoticeKind,
  type SecurityNoticeLine,
  securityNoticeLineSchema,
  type SecurityNoticeResponse,
  securityNoticeResponseSchema,
} from "./auth/notices.schema.js";

export {
  type BusinessSettingsUpdate,
  businessSettingsUpdateSchema,
  type InventorySettingsUpdate,
  inventorySettingsUpdateSchema,
  type InvoicingSettingsUpdate,
  invoicingSettingsUpdateSchema,
  type LookupsResponse,
  lookupsResponseSchema,
  type SettingsResponse,
  settingsResponseSchema,
  SUGGESTION_LISTS,
  type SuggestionList,
} from "./settings/settings.schema.js";

export {
  type AuditEntryDetail,
  auditEntryDetailSchema,
  type AuditEntryItem,
  auditEntrySchema,
  type AuditExportQuery,
  auditExportQuerySchema,
  type AuditListQuery,
  auditListQuerySchema,
  type AuditListResponse,
  auditListResponseSchema,
} from "./audit/audit.schema.js";

export {
  type Brand,
  type BrandCatalogQuery,
  brandCatalogQuerySchema,
  type BrandCatalogResponse,
  brandCatalogResponseSchema,
  type BrandCreateRequest,
  brandCreateRequestSchema,
  type BrandNameItem,
  brandNameItemSchema,
  type BrandNamesQuery,
  brandNamesQuerySchema,
  type BrandNamesResponse,
  brandNamesResponseSchema,
  brandSchema,
  type BrandUpdateRequest,
  brandUpdateRequestSchema,
} from "./catalog/brand.schema.js";

export {
  type Model,
  type ModelCreateRequest,
  type ModelDetail,
  modelDetailSchema,
  modelCreateRequestSchema,
  type ModelListQuery,
  modelListQuerySchema,
  type ModelListResponse,
  modelListResponseSchema,
  modelSchema,
  type ModelUpdateRequest,
  modelUpdateRequestSchema,
} from "./catalog/model.schema.js";

export {
  type Variant,
  type VariantCreateRequest,
  variantCreateRequestSchema,
  type VariantListQuery,
  variantListQuerySchema,
  type VariantListResponse,
  variantListResponseSchema,
  type VariantRow,
  variantRowSchema,
  variantSchema,
  type VariantUpdateRequest,
  variantUpdateRequestSchema,
} from "./catalog/variant.schema.js";

export {
  type Customer,
  type CustomerCreateRequest,
  customerCreateRequestSchema,
  type CustomerExportQuery,
  customerExportQuerySchema,
  type CustomerListQuery,
  customerListQuerySchema,
  type CustomerListResponse,
  customerListResponseSchema,
  type CustomerRedactRequest,
  customerRedactRequestSchema,
  customerSchema,
  type CustomerUpdateRequest,
  customerUpdateRequestSchema,
} from "./parties/customer.schema.js";

export {
  type Supplier,
  type SupplierCreateRequest,
  supplierCreateRequestSchema,
  type SupplierExportQuery,
  supplierExportQuerySchema,
  type SupplierListQuery,
  supplierListQuerySchema,
  type SupplierListResponse,
  supplierListResponseSchema,
  type SupplierLookupQuery,
  supplierLookupQuerySchema,
  type SupplierLookupResponse,
  supplierLookupResponseSchema,
  type SupplierName,
  supplierNameSchema,
  type SupplierOutline,
  supplierOutlineSchema,
  supplierSchema,
  type SupplierUpdateRequest,
  supplierUpdateRequestSchema,
} from "./parties/supplier.schema.js";

export { cspReportRequestSchema, type CspViolation } from "./security/csp-report.schema.js";

export {
  IMAGE_MIME_TYPES,
  IMAGE_PURPOSES,
  type ImageMimeType,
  type ImagePurpose,
  uploadFileFieldsSchema,
  type UploadFileResponse,
  uploadFileResponseSchema,
} from "./files/files.schema.js";
