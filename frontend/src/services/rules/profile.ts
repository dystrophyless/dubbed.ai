import { fail, ok, type Outcome } from "../contracts";

export const MAX_PROFILE_NAME_LENGTH = 40;
export const MAX_PROFILE_PHOTO_BYTES = 5 * 1024 * 1024;
export const PROFILE_PHOTO_SIZE = 256;
export const PROFILE_PHOTO_MIME = "image/webp";
export const PROFILE_PHOTO_TYPES: readonly string[] = ["image/jpeg", "image/png", PROFILE_PHOTO_MIME];

export function normalizeProfileName(name: string): Outcome<string | null, "invalid-name"> {
  const trimmed = name.trim();
  return trimmed.length <= MAX_PROFILE_NAME_LENGTH ? ok(trimmed || null) : fail("invalid-name");
}

export function validateProfilePhoto(file: Pick<Blob, "type" | "size">): Outcome<void, "type" | "size"> {
  if (!PROFILE_PHOTO_TYPES.includes(file.type)) return fail("type");
  if (file.size > MAX_PROFILE_PHOTO_BYTES) return fail("size");
  return ok(undefined);
}
