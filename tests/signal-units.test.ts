import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { addUnits, withUnits } from "../src/helpers/signal-units";

const units = new Map([
  ["powertrainFuelSystemAbsoluteLevel", "l"],
  ["powertrainCombustionEngineSpeed", "rpm"],
  ["speed", "km/h"],
]);

describe("addUnits", () => {
  test("says that liters of fuel are liters, and keeps the number", () => {
    const result = { data: { signalsLatest: { powertrainFuelSystemAbsoluteLevel: { value: 56, timestamp: "t" } } } };
    expect(addUnits(units, "{ signalsLatest(tokenId: 1) { x } }", result)).toEqual({
      data: { signalsLatest: { powertrainFuelSystemAbsoluteLevel: { value: 56, units: "liters", timestamp: "t" } } },
    });
  });

  test("covers time series columns, trip signals and trip durations", () => {
    const result = {
      signals: [{ speed_MAX: 88.123456, isIgnitionOn: 1 }],
      segments: [{ duration: 360, signals: [{ name: "speed", agg: "MAX", value: 64 }] }],
    };
    expect(addUnits(units, "", result)).toEqual({
      signals: [{ speed_MAX: { value: 88.123456, units: "km/h" }, isIgnitionOn: 1 }],
      segments: [{ duration: { value: 360, units: "s" }, signals: [{ name: "speed", agg: "MAX", value: 64, units: "km/h" }] }],
    });
  });

  test("gives an alias its own signal's unit, and is not misled by variables or reused aliases", () => {
    const alias = "query($speed: Int) { a { speed: powertrainCombustionEngineSpeed { value } } }";
    expect(addUnits(units, alias, { speed: { value: 2100 } })).toEqual({ speed: { value: 2100, units: "rpm" } });
    expect(addUnits(units, "query($speed: Float) { a { speed } }", { speed: 88 })).toEqual({ speed: { value: 88, units: "km/h" } });
    const reused = "{ a { x: speed } b { x: powertrainCombustionEngineSpeed } }";
    expect(addUnits(units, reused, { a: { x: 5 } })).toEqual({ a: { x: 5 } });
  });
});

describe("withUnits", () => {
  const spy = spyOn(globalThis, "fetch");
  afterEach(() => spy.mockReset());
  const payload = { data: { signalsLatest: { speed: { value: 88 } } } };

  test("returns the readings as they are when the schema can't be read", async () => {
    spy.mockRejectedValue(new Error("down"));
    expect(await withUnits(payload, "{ x }")).toEqual(payload);
  });

  test("reads the units from the schema", async () => {
    const fields = [
      { name: "speed", description: "Vehicle speed.\nUnit: 'km/h'" },
      { name: "isIgnitionOn", description: "Ignition." },
    ];
    spy.mockImplementation((async () => Response.json({ data: { __type: { fields } } })) as unknown as typeof fetch);
    expect(await withUnits(payload, "{ x }")).toEqual({ data: { signalsLatest: { speed: { value: 88, units: "km/h" } } } });
  });
});
