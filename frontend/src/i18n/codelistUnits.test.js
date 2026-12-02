import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { CFB } from "xlsx";
import { parseCsv } from "../csv";
import { codelistText } from "./codelistNames";

// How much of the unit codelist this layer actually reaches, measured against
// the real CSV the backend serves rather than a sample. A composition gap is a
// word missing from UNIT_WORDS/PLURALS, not a sentence missing from a list.
// The WMDS zip is outside the frontend container, so this only runs where it's available.
const ZIP = new URL("../../../backend/api/codelists/wmds-csv-concepts.zip", import.meta.url);
const hasZip = existsSync(ZIP);
const unitCsv = () => {
  const zip = CFB.read(readFileSync(ZIP), { type: "buffer" });
  return new TextDecoder().decode(new Uint8Array(CFB.find(zip, "unit.csv").content));
};
const units = hasZip ? parseCsv(unitCsv()).map((row) => ({ code: row.id, label: row.title })) : [];

// Names that are already the same word in Chinese, so composing them is noise.
const translated = units.filter((unit) => codelistText("unit", unit, "zh-CN") !== unit.label);

describe.skipIf(!hasZip)("unit codelist coverage", () => {
  it("composes nearly every label", () => {
    // Measured: 198 of the 199 units in the WMDS export of 2026-10-27.
    expect(translated.length).toBeGreaterThanOrEqual(198);
  });

  it("leaves no label half-translated", () => {
    // A half-translated label ("米 per second") would be worse than English.
    const mixed = translated.filter((unit) => / per |\bper\b/.test(codelistText("unit", unit, "zh-CN")));
    expect(mixed).toEqual([]);
  });

  it("never leaves a stray English word in a translated label", () => {
    // Every composed label is Chinese characters, digits, punctuation and the
    // odd Latin symbol (°C, pH), never an English word.
    const LEFTOVER = /\b(?:per|square|cubic|metre|metres|second|seconds|hour|hours|degree|degrees|kilogram|kilogram)\b/i;
    const left = translated.filter((unit) => LEFTOVER.test(codelistText("unit", unit, "zh-CN")));
    expect(left).toEqual([]);
  });
});