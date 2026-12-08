import { expect, it } from "vitest";
import { normalizeProfileName, validateProfilePhoto } from "./profile";

it("trims a display name without changing internal spacing", () => {
  expect(normalizeProfileName(" \n  Анна  Марина \t")).toEqual({ ok: true, value: "Анна  Марина" });
});

it.each(["", " \t\n "])("clears an empty or whitespace-only display name (%j)", (name) => {
  expect(normalizeProfileName(name)).toEqual({ ok: true, value: null });
});

it.each([1, 40])("allows a trimmed display name of %d characters", (length) => {
  const name = "a".repeat(length);
  expect(normalizeProfileName(` ${name} `)).toEqual({ ok: true, value: name });
});

it("rejects a display name over 40 characters after trimming", () => {
  expect(normalizeProfileName(` ${"a".repeat(41)} `)).toEqual({ ok: false, error: "invalid-name" });
});

it.each(["image/jpeg", "image/png", "image/webp"])("accepts a %s photo at the 5 MB limit", (type) => {
  expect(validateProfilePhoto({ type, size: 5_242_880 })).toEqual({ ok: true, value: undefined });
});

it.each(["", "image/gif", "image/svg+xml"])("rejects unsupported photo type %j", (type) => {
  expect(validateProfilePhoto({ type, size: 1_024 })).toEqual({ ok: false, error: "type" });
});

it("rejects a supported photo one byte over 5 MB", () => {
  expect(validateProfilePhoto({ type: "image/png", size: 5_242_881 })).toEqual({ ok: false, error: "size" });
});
