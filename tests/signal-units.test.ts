import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { unitLegend, withUnits } from "../src/helpers/signal-units";

const units = new Map([
  ["powertrainFuelSystemAbsoluteLevel", "l"],
  ["powertrainCombustionEngineSpeed", "rpm"],
  ["speed", "km/h"],
]);

describe("unitLegend", () => {
  test("says that liters of fuel are not a percentage", () => {
    const query = "{ signalsLatest(tokenId: 1) { powertrainFuelSystemAbsoluteLevel { value } } }";
    const data = { data: { signalsLatest: { powertrainFuelSystemAbsoluteLevel: { value: 56 } } } };
    expect(unitLegend(units, query, {}, data)).toEqual({
      powertrainFuelSystemAbsoluteLevel: "liters, not a percentage of the tank",
    });
  });

  test("lists an alias with its own signal's unit, even when it is another signal's name", () => {
    const query = "{ signalsLatest(tokenId: 1) { speed: powertrainCombustionEngineSpeed { value } } }";
    expect(unitLegend(units, query, {}, {})?.speed).toBe("rpm");
  });

  test("finds signals named only in the variables or the result, and trip durations", () => {
    const variables = { requests: [{ name: "speed", agg: "MAX" }] };
    expect(unitLegend(units, "query($requests: [X!]) { a }", variables, {})).toEqual({ speed: "km/h" });
    expect(unitLegend(units, "{ a }", {}, { data: { signals: [{ speed_MAX: 88 }] } })).toEqual({ speed: "km/h" });
    expect(unitLegend(units, "{ segments { duration } }", {}, {})).toEqual({ duration: "seconds" });
  });

  test("gives none when no reading has a unit", () => {
    expect(unitLegend(units, "{ availableSignals(tokenId: 1) }", {}, { data: {} })).toBeUndefined();
  });
});

describe("withUnits", () => {
  const spy = spyOn(globalThis, "fetch");
  afterEach(() => spy.mockReset());
  const query = "{ signalsLatest(tokenId: 1) { speed { value } } }";
  const payload = { data: { signalsLatest: { speed: { value: 88 } } } };

  test("returns the readings when the schema can't be read", async () => {
    spy.mockRejectedValue(new Error("down"));
    expect(await withUnits(payload, query, {})).toEqual(payload);
  });

  test("puts the units from the schema ahead of the readings", async () => {
    const fields = [
      { name: "speed", description: "Vehicle speed.\nUnit: 'km/h'" },
      { name: "isIgnitionOn", description: "Ignition." },
    ];
    spy.mockImplementation((async () => Response.json({ data: { __type: { fields } } })) as unknown as typeof fetch);
    const result = await withUnits(payload, query, {});
    expect(result).toEqual({ units: { speed: "km/h" }, ...payload });
    expect(Object.keys(result)[0]).toBe("units");
  });

  test("leaves schema lookups alone", async () => {
    expect(await withUnits(payload, '{ __type(name: "speed") { name } }', {})).toBe(payload);
    expect(spy).not.toHaveBeenCalled();
  });
});
