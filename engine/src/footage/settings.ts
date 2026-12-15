import { readFileSync } from "node:fs";
import { sha256Hash } from "@cinewright/core";
import { FootageError, type FootageSettings } from "./types.js";

const DEFAULTS = (
  JSON.parse(readFileSync(new URL("../../settings.json", import.meta.url), "utf8")) as {
    footage: FootageSettings;
  }
).footage;

/**
 * The footage settings: `engine/settings.json` → `footage`, with `--set key=value` overrides
 * (`gap.max_ms=800`). A value is read as JSON when it parses, else as a string; it must keep the
 * default's type. An unknown key or a wrong type is a FootageError.
 */
export function footageSettings(overrides: Readonly<Record<string, string>> = {}): FootageSettings {
  const s = structuredClone(DEFAULTS) as unknown as Record<string, Record<string, unknown>>;
  for (const [key, raw] of Object.entries(overrides)) {
    const [group, field, ...rest] = key.split(".");
    const target = group === undefined ? undefined : s[group];
    if (!target || field === undefined || rest.length > 0 || !(field in target))
      throw new FootageError("invalid_cutlist", `unknown footage setting ${key}`);
    let value: unknown = raw;
    try {
      value = JSON.parse(raw);
    } catch {
      // a bare string
    }
    const want = target[field];
    const ok = Array.isArray(want)
      ? Array.isArray(value) && value.every((v) => typeof v === "string")
      : typeof value === typeof want && (typeof value !== "number" || Number.isFinite(value));
    if (!ok)
      throw new FootageError(
        "invalid_cutlist",
        `footage setting ${key} must be like ${JSON.stringify(want)}`,
      );
    target[field] = value;
  }
  return s as unknown as FootageSettings;
}

export function settingsHash(s: FootageSettings): string {
  return sha256Hash(s);
}
