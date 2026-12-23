import { type FragmentDefinitionNode, Kind, type SelectionSetNode, parse } from "graphql";
import { TELEMETRY_URL } from "../shared/types.js";

const DISPLAY: Record<string, string> = { percent: "%", celsius: "°C", l: "liters", "l/h": "liters/h" };
const CACHE_MS = 60 * 60 * 1000;
const RETRY_MS = 60 * 1000;
const TIMEOUT_MS = 5_000;

type SignalUnits = ReadonlyMap<string, string>;

let cached: { units: SignalUnits; expires: number } | undefined;

/** Unit of every telemetry signal that has one, read from the live schema's descriptions ("Unit: 'km/h'"). */
async function fetchSignalUnits(): Promise<SignalUnits> {
  const response = await fetch(TELEMETRY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query: '{ __type(name: "SignalCollection") { fields { name description } } }' }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Telemetry schema request failed: ${response.statusText}`);
  const { data } = await response.json();
  const units = new Map<string, string>();
  for (const { name, description } of data.__type.fields as { name: string; description: string | null }[]) {
    const unit = /Unit: '([^']+)'/.exec(description ?? "")?.[1];
    // Coordinates stay plain numbers, for tools that take them
    if (unit && !/(Latitude|Longitude)$/.test(name)) units.set(name, unit);
  }
  return units;
}

/** The units, read again every hour; the last ones known when that fails. Undefined when they were never read. */
async function signalUnits(): Promise<SignalUnits | undefined> {
  if (cached && cached.expires > Date.now()) return cached.units;
  try {
    cached = { units: await fetchSignalUnits(), expires: Date.now() + CACHE_MS };
  } catch {
    if (cached) cached = { units: cached.units, expires: Date.now() + RETRY_MS };
  }
  return cached?.units;
}

interface QueryField {
  name: string;
  selections: SelectionSetNode[];
}

/** The parts of a GraphQL query that tell what a result's keys stand for; empty for text that isn't a query. */
function readQuery(query: string) {
  const roots: SelectionSetNode[] = [];
  const fragments = new Map<string, FragmentDefinitionNode>();
  try {
    for (const definition of parse(query).definitions) {
      if (definition.kind === Kind.OPERATION_DEFINITION) roots.push(definition.selectionSet);
      if (definition.kind === Kind.FRAGMENT_DEFINITION) fragments.set(definition.name.value, definition);
    }
  } catch {
    // Then the keys are read as they are
  }
  return { roots, fragments };
}

/**
 * `result` with `units` next to each value that has them. A value that stands alone (`speed_MAX: 88`) becomes
 * `{ value, units }`. Readings are found by signal name: as a key, around a `value`, or in the `name` next to one.
 * `query` tells which signal a renamed key stands for.
 */
export function addUnits(units: SignalUnits, query: string, result: unknown): unknown {
  const { roots, fragments } = readQuery(query);
  const unitsOf = (name: string) => {
    const unit = name === "duration" ? "s" : units.get(name);
    return unit && (DISPLAY[unit] ?? unit);
  };

  /** The fields `sets` select, by the key each comes back under */
  const fieldsOf = (sets: SelectionSetNode[], out = new Map<string, QueryField>(), open: string[] = []) => {
    for (const selection of sets.flatMap((set) => set.selections)) {
      if (selection.kind === Kind.FIELD) {
        const key = (selection.alias ?? selection.name).value;
        const field = out.get(key) ?? { name: selection.name.value, selections: [] };
        if (selection.selectionSet) field.selections.push(selection.selectionSet);
        out.set(key, field);
      } else if (selection.kind === Kind.INLINE_FRAGMENT) {
        fieldsOf([selection.selectionSet], out, open);
      } else {
        const name = selection.name.value;
        const fragment = fragments.get(name);
        if (fragment && !open.includes(name)) fieldsOf([fragment.selectionSet], out, [...open, name]);
      }
    }
    return out;
  };

  const walk = (node: unknown, sets: SelectionSetNode[], signal: string): unknown => {
    if (Array.isArray(node)) return node.map((item) => walk(item, sets, signal));
    if (!node || typeof node !== "object") return node;
    const fields = fieldsOf(sets);
    const entries = Object.entries(node).map(([key, value]: [string, unknown]) => ({
      key,
      value,
      name: fields.get(key)?.name ?? key.replace(/_(AVG|MED|MAX|MIN|RAND|FIRST|LAST)$/, ""),
    }));
    const valueOf = (name: string) => entries.find((entry) => entry.name === name)?.value;

    const reading = entries.find((e) => (e.name === "value" || e.name === "valueNumber") && typeof e.value === "number");
    const rowName = valueOf("name");
    const signalName = typeof rowName === "string" ? rowName : signal;
    let valueUnits = reading && unitsOf(signalName);
    // A row of `signals` that doesn't say which signal it is
    if (reading && signalName === "signals" && !valueOf("units")) valueUnits = "unknown";

    const out: Record<string, unknown> = {};
    for (const entry of entries) {
      const { key, value, name } = entry;
      if (valueUnits && entry === reading) {
        Object.assign(out, { [key]: value, units: valueUnits });
      } else if (valueUnits && name === "units") {
        continue;
      } else if (typeof value === "number") {
        const own = entry === reading ? undefined : unitsOf(name);
        out[key] = own ? { value, units: own } : value;
      } else {
        out[key] = walk(value, fields.get(key)?.selections ?? (key === "data" ? roots : []), name);
      }
    }
    return out;
  };
  return walk(result, [], "");
}

/** `payload` with units next to its readings, or with a note when the units can't be read. */
export async function withUnits(payload: object, query: string): Promise<unknown> {
  const units = await signalUnits();
  if (units) return addUnits(units, query, payload);
  return { note: "The units of these values could not be read: look them up with telemetry_introspect.", ...payload };
}
