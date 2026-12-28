import type { Condition, NamedConditions } from "./dialog/types";
import { type LogicRefs, LogicChecker } from "./dialog/validate";
import { isId, isRecord } from "./schema";

// content/conditions.json: conditions with a name, `{ "<name>": Condition }`. A Tiled object points
// to one with its `condition` property (so nobody types JSON into Tiled), and any other condition can
// use one with `{ "ref": "<name>" }`. Names may refer to each other, but not in a loop.

/** Every name a condition refers to with `ref`, however deep. */
export function refsOf(condition: unknown): string[] {
  if (!isRecord(condition)) return [];
  if (typeof condition.ref === "string") return [condition.ref];
  if (Array.isArray(condition.and)) return condition.and.flatMap(refsOf);
  if (Array.isArray(condition.or)) return condition.or.flatMap(refsOf);
  if (condition.not !== undefined) return refsOf(condition.not);
  return [];
}

export function parseConditions(raw: unknown, refs: Omit<LogicRefs, "conditions" | "allowHasSave">, file = "conditions.json"): { conditions: NamedConditions; errors: string[] } {
  if (!isRecord(raw)) return { conditions: {}, errors: [`${file}: must be an object of name to condition`] };
  const names = new Set(Object.keys(raw));
  const check = new LogicChecker(file, { ...refs, conditions: names });
  for (const [name, condition] of Object.entries(raw)) {
    if (!isId(name)) check.error(`condition "${name}"`, "a name is lowercase letters, digits and underscores");
    check.condition(`condition "${name}"`, condition);
  }
  // A loop of names would never finish evaluating.
  const state = new Map<string, "visiting" | "done">();
  const visit = (name: string, path: string[]) => {
    if (state.get(name) === "done" || !names.has(name)) return;
    if (state.get(name) === "visiting") {
      check.error(`condition "${name}"`, `refers to itself in a loop: ${[...path.slice(path.indexOf(name)), name].join(" -> ")}`);
      return;
    }
    state.set(name, "visiting");
    for (const next of refsOf(raw[name])) visit(next, [...path, name]);
    state.set(name, "done");
  };
  for (const name of names) visit(name, []);
  return { conditions: check.errors.length === 0 ? (raw as Record<string, Condition>) : {}, errors: check.errors };
}
