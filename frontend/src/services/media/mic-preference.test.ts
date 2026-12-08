import { afterEach, describe, expect, it, vi } from "vitest";
import { forgetMicrophone, loadMicrophone, saveMicrophone } from "./mic-preference";
const first = { deviceId: "mic-a", label: "Studio mic" };
const second = { deviceId: "mic-b", label: "Headset" };

afterEach(() => vi.unstubAllGlobals());

describe("microphone preference", () => {
  it("saves and loads choices independently per account", () => {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      setItem: (key: string, value: string) => values.set(key, value),
      getItem: (key: string) => values.get(key) ?? null,
      removeItem: (key: string) => values.delete(key),
    });
    saveMicrophone("first", first);
    saveMicrophone("second", second);
    expect(JSON.parse(values.get("dubbed.mic.first")!)).toEqual(first);
    expect(loadMicrophone("first")).toEqual(first);
    expect(loadMicrophone("second")).toEqual(second);
    expect(loadMicrophone("third")).toBeNull();
    forgetMicrophone("first");
    expect(loadMicrophone("first")).toBeNull();
    expect(loadMicrophone("second")).toEqual(second);
  });

  it("reads a legacy device ID without a name", () => {
    vi.stubGlobal("localStorage", { getItem: () => "old-mic" });
    expect(loadMicrophone("first")).toEqual({ deviceId: "old-mic", label: "" });
  });

  it("handles unavailable storage on read and write", () => {
    vi.stubGlobal("localStorage", {
      setItem: () => { throw new Error("unavailable"); },
      getItem: () => { throw new Error("unavailable"); },
      removeItem: () => { throw new Error("unavailable"); },
    });
    expect(saveMicrophone("first", first)).toBe(false);
    expect(() => forgetMicrophone("first")).not.toThrow();
    expect(loadMicrophone("first")).toBeNull();
  });
});
