import { isBusinessDate, isValidImei, isValidMobile, normalizeMobile } from "@bt/domain";
import { z } from "zod";

// Each rule lives once, in @bt/domain. These schemas only apply it at the edge of the API and in
// the web forms. The issue message is an error code of SRS §15, which the catalogue turns into text.

/** A shop-local date, `YYYY-MM-DD`, naming a day that exists. */
export const businessDateSchema = z.string().refine(isBusinessDate, "DATE_INVALID");

/** An IMEI: 15 digits with a valid check digit. The spaces and line end a scanner adds are removed. */
export const imeiSchema = z.string().trim().refine(isValidImei, "IMEI_INVALID");

/** A Bangladesh mobile number, however it was typed. The parsed value is the stored form. */
export const mobileSchema = z
  .string()
  .transform(normalizeMobile)
  .refine(isValidMobile, "MOBILE_INVALID");

/**
 * A login name (SRS §4): 3 to 40 letters, digits, dots, underscores or hyphens. The spaces a
 * person types around it are removed. Letter case is kept; the database compares without it.
 */
export const loginSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9._-]{3,40}$/, "VALIDATION_FAILED");
