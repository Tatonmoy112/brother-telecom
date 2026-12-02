/** `PasswordHasher`: one for the whole process, because it limits how many hash at once. */
export const PASSWORD_HASHER = Symbol("PASSWORD_HASHER");
/** `(ms) => Promise<void>`: the wait that slows an Owner account under attack. Replaced in tests. */
export const SIGN_IN_DELAY = Symbol("SIGN_IN_DELAY");
