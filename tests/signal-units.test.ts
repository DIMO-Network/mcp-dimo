import { afterEach, describe, expect, setSystemTime, spyOn, test } from "bun:test";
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

  test("reads a renamed field by the query, in its own block only", () => {
    const query = `query($speed: Int) {
      a: signals { value: speed(agg: AVG) speed: powertrainCombustionEngineSpeed(agg: AVG) }
      signalsLatest { powertrainFuelSystemAbsoluteLevel { value } speed { value } }
    }`;
    const result = {
      data: {
        a: [{ value: 60, speed: 2100 }],
        signalsLatest: { powertrainFuelSystemAbsoluteLevel: { value: 56 }, speed: { value: 88 } },
      },
    };
    expect(addUnits(units, query, result)).toEqual({
      data: {
        a: [{ value: { value: 60, units: "km/h" }, speed: { value: 2100, units: "rpm" } }],
        signalsLatest: {
          powertrainFuelSystemAbsoluteLevel: { value: 56, units: "liters" },
          speed: { value: 88, units: "km/h" },
        },
      },
    });
  });

  test("reads fragments and renamed name and value fields", () => {
    const query = "{ segments { signals { ...row } } } fragment row on SignalAggregationValue { n: name v: value }";
    const data = { data: { segments: [{ signals: [{ n: "speed", v: 64 }] }] } };
    expect(addUnits(units, query, data)).toEqual({
      data: { segments: [{ signals: [{ n: "speed", v: 64, units: "km/h" }] }] },
    });
  });

  test("stays quick for fragments that use each other many times over", () => {
    const doubled = Array.from({ length: 24 }, (_, i) => `fragment f${i} on S { ...f${i + 1} ...f${i + 1} }`);
    const query = `{ signals { ...f0 } } ${doubled.join(" ")} fragment f24 on S { name value }`;
    const startedAt = performance.now();
    const result = addUnits(units, query, { data: { signals: [{ name: "speed", value: 88 }] } });
    expect(performance.now() - startedAt).toBeLessThan(1000);
    expect(result).toEqual({ data: { signals: [{ name: "speed", value: 88, units: "km/h" }] } });
  });

  test("stays quick for a long selection on many rows", () => {
    const query = `{ signals { ${"name ".repeat(2000)} value } }`;
    const rows = Array.from({ length: 5000 }, () => ({ name: "speed", value: 88 }));
    const startedAt = performance.now();
    addUnits(units, query, { data: { signals: rows } });
    expect(performance.now() - startedAt).toBeLessThan(1000);
  });

  test("does not guess units from the keys when it can't read the query", () => {
    const data = { signalsLatest: { speed: { value: 2100 } } };
    expect(addUnits(units, "{ speed: ", { data })).toEqual({ note: expect.stringContaining("units"), data });
  });

  test("keeps the values of fields renamed to units", () => {
    const query = (fields: string) => `{ segments { signals { ${fields} } } }`;
    const signals = (row: object) => ({ data: { segments: [{ signals: [row] }] } });
    expect(addUnits(units, query("name units: value"), signals({ name: "speed", units: 64 }))).toEqual(
      signals({ name: "speed", units: { value: 64, units: "km/h" } }),
    );
    expect(
      addUnits(units, query("name units: agg value"), signals({ name: "speed", units: "MAX", value: 64 })),
    ).toEqual(signals({ name: "speed", units: "MAX", value: { value: 64, units: "km/h" } }));
  });

  test("does not call a fraction of oil life a percentage", () => {
    const oil = "powertrainCombustionEngineEngineOilRelativeLevel";
    const withOil = new Map([[oil, "percent"]]);
    expect(addUnits(withOil, "", { data: { [oil]: { value: 0.9 } } })).toEqual({
      data: { [oil]: { value: 0.9, note: "unclear: a percentage or a fraction" } },
    });
    expect(addUnits(withOil, "", { data: { [oil]: { value: 90 } } })).toEqual({
      data: { [oil]: { value: 90, units: "%" } },
    });
  });

  test("says so when a row does not name its signal, and keeps one spelling when the API sends units", () => {
    expect(addUnits(units, "", { signals: [{ agg: "MAX", value: 64 }] })).toEqual({
      signals: [{ agg: "MAX", value: 64, units: "unknown" }],
    });
    const row = { units: "l", name: "powertrainFuelSystemAbsoluteLevel", value: 56 };
    expect(addUnits(units, "", { signals: [row] })).toEqual({ signals: [{ ...row, units: "liters" }] });
  });
});

describe("withUnits", () => {
  const spy = spyOn(globalThis, "fetch");
  afterEach(() => {
    spy.mockReset();
    setSystemTime();
  });
  const payload = { data: { signalsLatest: { speed: { value: 88 } } } };

  test("says that the units are missing when they were never read", async () => {
    spy.mockRejectedValue(new Error("down"));
    expect(await withUnits(payload, "{ x }")).toEqual({ note: expect.stringContaining("units"), ...payload });
    expect(await withUnits(payload, "{ x }")).toEqual({ note: expect.stringContaining("units"), ...payload });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  test("does not trust a schema without any units", async () => {
    const fields = [{ name: "speed", description: "Vehicle speed." }];
    spy.mockImplementation((async () => Response.json({ data: { __type: { fields } } })) as unknown as typeof fetch);
    setSystemTime(Date.now() + 2 * 60 * 1000);
    expect(await withUnits(payload, "{ x }")).toEqual({ note: expect.stringContaining("units"), ...payload });
  });

  test("reads the units from the schema, and keeps them when a later read fails", async () => {
    const fields = [
      { name: "speed", description: "Vehicle speed.\nUnit: 'km/h'" },
      { name: "isIgnitionOn", description: "Ignition." },
    ];
    const expected = { data: { signalsLatest: { speed: { value: 88, units: "km/h" } } } };
    spy.mockImplementation((async () => Response.json({ data: { __type: { fields } } })) as unknown as typeof fetch);
    // Past the wait after the failure above
    setSystemTime(Date.now() + 4 * 60 * 1000);
    expect(await withUnits(payload, "{ x }")).toEqual(expected);

    spy.mockReset();
    spy.mockRejectedValue(new Error("down"));
    setSystemTime(Date.now() + 2 * 60 * 60 * 1000);
    expect(await withUnits(payload, "{ x }")).toEqual(expected);
    expect(await withUnits(payload, "{ x }")).toEqual(expected);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
