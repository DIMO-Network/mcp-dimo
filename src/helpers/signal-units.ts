import { TELEMETRY_URL } from "../shared/types.js";

const DISPLAY: Record<string, string> = { percent: "%", celsius: "°C", l: "liters", "l/h": "liters/h" };
const CACHE_MS = 60 * 60 * 1000;
const TIMEOUT_MS = 5_000;

type SignalUnits = ReadonlyMap<string, string>;

let cached: { units: SignalUnits; expires: number } | undefined;

/** Unit of every telemetry signal that has one, read from the live schema's descriptions ("Unit: 'km/h'"). */
async function fetchSignalUnits(): Promise<SignalUnits> {
  if (cached && cached.expires > Date.now()) return cached.units;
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
  cached = { units, expires: Date.now() + CACHE_MS };
  return units;
}

/**
 * `result` with `units` next to each value that has them. A value that stands alone (`speed_MAX: 88`) becomes
 * `{ value, units }`. Readings are found by signal name: as a key, around a `value`, or in the `name` next to one. The
 * query's aliases stand for other names.
 */
export function addUnits(units: SignalUnits, query: string, result: unknown): unknown {
  const aliases = new Map<string, string>();
  for (const [, alias, name] of query.matchAll(/(?<![$\w])([A-Za-z_]\w*)\s*:\s*([A-Za-z_]\w*)/g)) {
    // An alias that stands for two things says nothing about the unit
    aliases.set(alias!, aliases.has(alias!) && aliases.get(alias!) !== name ? "" : name!);
  }
  const nameOf = (key: string) => aliases.get(key) ?? key.replace(/_(AVG|MED|MAX|MIN|RAND|FIRST|LAST)$/, "");
  const unitsOf = (name: string) => {
    const unit = name === "duration" ? "s" : units.get(name);
    return unit && (DISPLAY[unit] ?? unit);
  };

  const walk = (node: unknown, signal: string): unknown => {
    if (Array.isArray(node)) return node.map((item) => walk(item, signal));
    if (!node || typeof node !== "object") return node;
    const rowName = (node as { name?: unknown }).name;
    return Object.fromEntries(
      Object.entries(node).flatMap(([key, value]: [string, unknown]): [string, unknown][] => {
        const name = nameOf(key);
        if (typeof value !== "number") return [[key, walk(value, name)]];
        const isValue = name === "value" || name === "valueNumber";
        const valueUnits = unitsOf(isValue ? (typeof rowName === "string" ? rowName : signal) : name);
        if (!valueUnits) return [[key, value]];
        return isValue ? [[key, value], ["units", valueUnits]] : [[key, { value, units: valueUnits }]];
      }),
    );
  };
  return walk(result, "");
}

/** `payload` with units next to its readings. The readings are returned as they are if the units can't be read. */
export async function withUnits(payload: unknown, query: string): Promise<unknown> {
  const units = await fetchSignalUnits().catch(() => undefined);
  return units ? addUnits(units, query, payload) : payload;
}
