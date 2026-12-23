import { type FragmentDefinitionNode, Kind, type SelectionSetNode, parse } from "graphql";
import { TELEMETRY_URL } from "../shared/types.js";

const DISPLAY: Record<string, string> = { percent: "%", celsius: "°C", l: "liters", "l/h": "liters/h" };
const OIL_PERCENT = "powertrainCombustionEngineEngineOilRelativeLevel";
const NO_UNITS = "The units of these values could not be read: look them up with telemetry_introspect.";
const CACHE_MS = 60 * 60 * 1000;
const RETRY_MS = 60 * 1000;
const TIMEOUT_MS = 5_000;

type SignalUnits = ReadonlyMap<string, string>;

/** `units` stay undefined until the schema could be read once. */
let cached: { units?: SignalUnits; expires: number } | undefined;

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
  if (!units.size) throw new Error("The telemetry schema names no units");
  return units;
}

/** The units, read again every hour; the last ones known when that fails. Undefined when they were never read. */
async function signalUnits(): Promise<SignalUnits | undefined> {
  if (cached && cached.expires > Date.now()) return cached.units;
  try {
    cached = { units: await fetchSignalUnits(), expires: Date.now() + CACHE_MS };
  } catch {
    cached = { units: cached?.units, expires: Date.now() + RETRY_MS };
  }
  return cached.units;
}

const NOTHING: SelectionSetNode[] = [];

interface QueryField {
  name: string;
  selections: SelectionSetNode[];
}

/** The parts of a GraphQL query that tell what a result's keys stand for; null when it can't be read. */
function readQuery(query: string) {
  const roots: SelectionSetNode[] = [];
  const fragments = new Map<string, FragmentDefinitionNode>();
  if (!query) return { roots, fragments };
  try {
    for (const definition of parse(query).definitions) {
      if (definition.kind === Kind.OPERATION_DEFINITION) roots.push(definition.selectionSet);
      if (definition.kind === Kind.FRAGMENT_DEFINITION) fragments.set(definition.name.value, definition);
    }
  } catch {
    return null;
  }
  return { roots, fragments };
}

/**
 * `result` with `units` next to each value that has them. A value that stands alone (`speed_MAX: 88`) becomes
 * `{ value, units }`. Readings are found by signal name: as a key, around a `value`, or in the `name` next to one.
 * `query` tells which signal a renamed key stands for. `result` is the API's whole response to it.
 */
export function addUnits(units: SignalUnits, query: string, result: unknown): unknown {
  const read = readQuery(query);
  // Guessing from the keys could give a renamed field another signal's units
  if (!read) return { note: NO_UNITS, ...(result as object) };
  const { roots, fragments } = read;
  /** What to write next to a signal's `value`; undefined when it has no units. */
  const labelOf = (name: string, value: number) => {
    // Some devices send oil life as a fraction
    if (name === OIL_PERCENT && value > 0 && value <= 1) return { note: "unclear: a percentage or a fraction" };
    const unit = name === "duration" ? "s" : units.get(name);
    return unit ? { units: DISPLAY[unit] ?? unit } : undefined;
  };

  /** The fields `sets` select, by the key each comes back under. Each fragment is read once, however often it's used. */
  const fieldsOf = (sets: SelectionSetNode[], out = new Map<string, QueryField>(), seen = new Set<string>()) => {
    for (const selection of sets.flatMap((set) => set.selections)) {
      if (selection.kind === Kind.FIELD) {
        const key = (selection.alias ?? selection.name).value;
        const field = out.get(key) ?? { name: selection.name.value, selections: [] };
        if (selection.selectionSet) field.selections.push(selection.selectionSet);
        out.set(key, field);
      } else if (selection.kind === Kind.INLINE_FRAGMENT) {
        fieldsOf([selection.selectionSet], out, seen);
      } else {
        const name = selection.name.value;
        const fragment = fragments.get(name);
        if (!fragment || seen.has(name)) continue;
        seen.add(name);
        fieldsOf([fragment.selectionSet], out, seen);
      }
    }
    return out;
  };

  // Every row of a list selects the same fields: work them out once
  const known = new Map<SelectionSetNode[], Map<string, QueryField>>();
  const knownFieldsOf = (sets: SelectionSetNode[]) => {
    const fields = known.get(sets) ?? fieldsOf(sets);
    known.set(sets, fields);
    return fields;
  };

  const walk = (node: unknown, sets: SelectionSetNode[], signal: string): unknown => {
    if (Array.isArray(node)) return node.map((item) => walk(item, sets, signal));
    if (!node || typeof node !== "object") return node;
    const fields = knownFieldsOf(sets);
    const entries = Object.entries(node).map(([key, value]: [string, unknown]) => ({
      key,
      value,
      name: fields.get(key)?.name ?? key.replace(/_(AVG|MED|MAX|MIN|RAND|FIRST|LAST)$/, ""),
    }));
    const valueOf = (name: string) => entries.find((entry) => entry.name === name)?.value;

    const isReading = ({ name, value }: { name: string; value: unknown }) =>
      (name === "value" || name === "valueNumber") && typeof value === "number";
    const reading = entries.find(isReading);
    const rowName = valueOf("name");
    const signalName = typeof rowName === "string" ? rowName : signal;
    let label: { units: string } | { note: string } | undefined = reading && labelOf(signalName, reading.value as number);
    // A row of `signals` that doesn't say which signal it is
    if (reading && signalName === "signals" && !valueOf("units")) label = { units: "unknown" };

    // The query renamed another field to `units` or `note`: the label goes inside the reading then
    const taken = entries.some(({ key, name }) => (key === "units" || key === "note") && name !== "units");

    const out: Record<string, unknown> = {};
    for (const entry of entries) {
      const { key, value, name } = entry;
      if (label && isReading(entry)) {
        Object.assign(out, taken ? { [key]: { value, ...label } } : { [key]: value, ...label });
      } else if (label && name === "units") {
        continue;
      } else if (typeof value === "number") {
        const own = isReading(entry) ? undefined : labelOf(name, value);
        out[key] = own ? { value, ...own } : value;
      } else {
        out[key] = walk(value, fields.get(key)?.selections ?? NOTHING, name);
      }
    }
    return out;
  };
  const { data, ...rest } = (result ?? {}) as { data?: unknown };
  return data === undefined ? walk(result, NOTHING, "") : { data: walk(data, roots, ""), ...rest };
}

/** `payload` with units next to its readings, or with a note when the units can't be read. */
export async function withUnits(payload: object, query: string): Promise<unknown> {
  const units = await signalUnits();
  if (units) return addUnits(units, query, payload);
  return { note: NO_UNITS, ...payload };
}
