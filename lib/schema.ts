// The small toolkit every catalog parser uses to check its JSON: problems are collected, never thrown,
// so one build lists every mistake at once, and every message has the same shape:
//
//   <file>: <where>: <what is wrong>
//
// e.g. `enemies.json: enemy "goblin": hp must be a number above 0 (got "3")`.

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Ids of catalog entries, maps and dialogues: lowercase letters, digits and underscores, starting with a letter. */
export const ID = /^[a-z][a-z0-9_]*$/;

export const isId = (value: unknown): value is string => typeof value === "string" && ID.test(value);

export const show = (value: unknown) => (value === undefined ? "nothing" : JSON.stringify(value));

/** Where problems are written down, with the file they belong to. */
export class Report {
  readonly errors: string[] = [];
  readonly warnings: string[] = [];
  constructor(readonly file: string) {}

  error(where: string, message: string) {
    this.errors.push(`${this.file}: ${where}: ${message}`);
  }

  warn(where: string, message: string) {
    this.warnings.push(`${this.file}: ${where}: ${message}`);
  }

  /** True when nothing went wrong since `mark` (the error count taken earlier). */
  cleanSince(mark: number) {
    return this.errors.length === mark;
  }
}

/** The shape of a block of numbers (the hero's stats, an enemy's). */
export type NumberSpec = { kind: "number"; min?: number; above?: number; max?: number; integer?: boolean };
export type Shape = NumberSpec | { kind: "object"; fields: Record<string, Shape> } | { kind: "range"; min?: number };

export const num = (rules: Omit<NumberSpec, "kind"> = {}): NumberSpec => ({ kind: "number", ...rules });
export const positive = (integer = false): NumberSpec => ({ kind: "number", above: 0, integer });
export const atLeastZero = (integer = false): NumberSpec => ({ kind: "number", min: 0, integer });
export const obj = (fields: Record<string, Shape>): Shape => ({ kind: "object", fields });
/** A [min, max] pair of milliseconds, min not above max. */
export const range = (min = 0): Shape => ({ kind: "range", min });

function numberProblem(value: unknown, spec: NumberSpec): string | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return "must be a number";
  if (spec.integer && !Number.isInteger(value)) return "must be a whole number";
  if (spec.above !== undefined && value <= spec.above) return `must be a number above ${spec.above}`;
  if (spec.min !== undefined && value < spec.min) return `must be at least ${spec.min}`;
  if (spec.max !== undefined && value > spec.max) return `must be at most ${spec.max}`;
  return null;
}

/**
 * Checks `value` against `shape`, writing a problem for each field that is missing or wrong, named by
 * its path ("attack.reach.up"). Extra fields are reported too, since they are almost always a typo of
 * a field that is now missing.
 */
export function checkShape(value: unknown, shape: Shape, path: string, where: string, report: Report): void {
  const label = path || "it";
  if (shape.kind === "number") {
    const problem = numberProblem(value, shape);
    if (problem) report.error(where, `${label} ${problem} (got ${show(value)})`);
    return;
  }
  if (shape.kind === "range") {
    const ok =
      Array.isArray(value) &&
      value.length === 2 &&
      value.every((part) => typeof part === "number" && Number.isFinite(part) && part >= (shape.min ?? 0)) &&
      value[0] <= value[1];
    if (!ok) report.error(where, `${label} must be [min, max]: two numbers of at least ${shape.min ?? 0}, min first (got ${show(value)})`);
    return;
  }
  if (!isRecord(value)) {
    report.error(where, `${label} must be an object with ${Object.keys(shape.fields).join(", ")} (got ${show(value)})`);
    return;
  }
  for (const [key, field] of Object.entries(shape.fields)) checkShape(value[key], field, path ? `${path}.${key}` : key, where, report);
  for (const key of Object.keys(value)) {
    if (!(key in shape.fields)) report.error(where, `${path ? `${path}.` : ""}${key} is not a field the game knows (it knows ${Object.keys(shape.fields).join(", ")})`);
  }
}

/** Checks the fields of an object except the ones a parser reads on its own (`skip`). */
export function checkFields(value: Record<string, unknown>, fields: Record<string, Shape>, skip: readonly string[], where: string, report: Report) {
  for (const [key, field] of Object.entries(fields)) checkShape(value[key], field, key, where, report);
  const known = new Set([...Object.keys(fields), ...skip]);
  for (const key of Object.keys(value)) {
    if (!known.has(key)) report.error(where, `${key} is not a field the game knows (it knows ${[...known].join(", ")})`);
  }
}

/** "a, b or c" */
export function oneOf(values: readonly string[]): string {
  if (values.length === 0) return "(none defined)";
  if (values.length === 1) return values[0];
  return `${values.slice(0, -1).join(", ")} or ${values[values.length - 1]}`;
}

/** The error message every file uses when the build stops. */
export function failMessage(errors: readonly string[]): string {
  return `The game data has ${errors.length} problem${errors.length === 1 ? "" : "s"}:\n - ${errors.join("\n - ")}`;
}
