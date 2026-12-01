const IMEI_TEXT = /^[0-9]{15}$/;
const CODE_OF_ZERO = 48;

/** Luhn: counting from the right, every second digit is doubled and its two digits added together. */
const luhnValue = (digit: number, positionFromRight: number): number => {
  if (positionFromRight % 2 === 0) {
    return digit;
  }
  const doubled = digit * 2;
  return doubled > 9 ? doubled - 9 : doubled;
};

/**
 * True for exactly 15 ASCII digits whose last digit is the Luhn check digit (FR-PUR-004).
 * Whether the IMEI is already recorded is a database question, not answered here.
 */
export const isValidImei = (imei: string): boolean => {
  if (!IMEI_TEXT.test(imei)) {
    return false;
  }

  let sum = 0;
  for (let position = 0; position < imei.length; position++) {
    const digit = imei.charCodeAt(imei.length - 1 - position) - CODE_OF_ZERO;
    sum += luhnValue(digit, position);
  }
  return sum % 10 === 0;
};
