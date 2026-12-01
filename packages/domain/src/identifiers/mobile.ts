const SEPARATORS = /[\s()+.-]/g;
const BANGLADESH_MOBILE = /^01[3-9][0-9]{8}$/;

/**
 * Brings a typed mobile number to the stored form (FR-GEN-007): separators removed and a leading
 * country code `880` replaced by `0`. Anything else is left as typed, so validation can refuse it.
 */
export const normalizeMobile = (input: string): string => {
  const digits = input.replace(SEPARATORS, "");
  return digits.startsWith("880") ? `0${digits.slice(3)}` : digits;
};

/** True for a normalised Bangladesh mobile number: `01`, an operator digit 3 to 9, then 8 digits. */
export const isValidMobile = (normalised: string): boolean => BANGLADESH_MOBILE.test(normalised);
