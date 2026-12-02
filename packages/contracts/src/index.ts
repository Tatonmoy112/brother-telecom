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
  type LoginRequest,
  loginRequestSchema,
  type LoginResponse,
  loginResponseSchema,
  type LoginVerifyRequest,
  loginVerifyRequestSchema,
  type Permission,
  PERMISSIONS,
  type Role,
  ROLES,
  type SessionUser,
  sessionUserSchema,
  type TotpConfirmRequest,
  totpConfirmRequestSchema,
  type TotpConfirmResponse,
  totpConfirmResponseSchema,
  type TotpEnrolRequest,
  totpEnrolRequestSchema,
  type TotpEnrolResponse,
  totpEnrolResponseSchema,
} from "./auth/auth.schema.js";
