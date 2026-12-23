import { TELEMETRY_URL } from "../shared/types.js";

const FUEL_LITERS = "powertrainFuelSystemAbsoluteLevel";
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
    if (unit) units.set(name, unit);
  }
  cached = { units, expires: Date.now() + CACHE_MS };
  return units;
}

/**
 * Units for the bare numbers in a telemetry result: every signal the query, its variables or the result names, under
 * the alias its value comes back with too. Undefined when there are none.
 */
export function unitLegend(
  units: SignalUnits,
  query: string,
  variables: unknown,
  result: unknown,
): Record<string, string> | undefined {
  const noteOf = (name: string) => {
    if (name === "duration") return "seconds";
    if (name === FUEL_LITERS) return "liters, not a percentage of the tank";
    return units.get(name);
  };
  const legend = new Map<string, string>();
  for (const text of [query, JSON.stringify(variables ?? {}), JSON.stringify(result ?? {})]) {
    // Splits at underscores: a time series names its columns speed_MAX
    for (const [name] of text.matchAll(/[A-Za-z][A-Za-z0-9]*/g)) {
      const note = noteOf(name);
      if (note) legend.set(name, note);
    }
  }
  for (const [, alias, name] of query.matchAll(/([A-Za-z_]\w*)\s*:\s*([A-Za-z]\w*)/g)) {
    const note = noteOf(name!);
    if (note) legend.set(alias!, note);
  }
  return legend.size ? Object.fromEntries(legend) : undefined;
}

/** `payload` with the units of its readings ahead of it. The readings are returned even if the units can't be read. */
export async function withUnits<T extends object>(
  payload: T,
  query: string,
  variables: unknown,
): Promise<T | ({ units: Record<string, string> } & T)> {
  // Schema lookups name every signal but hold no readings
  if (/\b__(schema|type)\b/.test(query)) return payload;
  const signalUnits = await fetchSignalUnits().catch((): SignalUnits => new Map());
  const units = unitLegend(signalUnits, query, variables, payload);
  return units ? { units, ...payload } : payload;
}
