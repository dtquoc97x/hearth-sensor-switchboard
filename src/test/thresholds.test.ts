import { describe, expect, it } from "vitest";
import { initialSim, parseModules, tick, type Module, type RelayModule } from "@/lib/modules";

const fan = (extra: Record<string, unknown> = {}) => ({
  id: "f-1",
  type: "fan",
  name: "Ceiling Fan",
  room: "Living room",
  hidden: false,
  relay: { on: false, auto: true, level: 2 },
  ...extra,
});

describe("layout migration", () => {
  it("splits a legacy fan threshold into on/off hysteresis", () => {
    const [m] = parseModules([fan({ threshold: 28 })]) as RelayModule[];
    if (!m) throw new Error("module not parsed");
    expect(m.onThreshold).toBe(28);
    expect(m.offThreshold).toBe(27);
  });

  it("splits a legacy light threshold above the on value", () => {
    const [m] = parseModules([
      { ...fan({ threshold: 150 }), type: "light", relay: { on: false, auto: true, level: 70 } },
    ]) as RelayModule[];
    if (!m) throw new Error("module not parsed");
    expect(m.onThreshold).toBe(150);
    expect(m.offThreshold).toBe(170);
  });

  it("keeps layouts that already carry both thresholds", () => {
    const [m] = parseModules([fan({ onThreshold: 30, offThreshold: 28 })]) as RelayModule[];
    if (!m) throw new Error("module not parsed");
    expect(m.onThreshold).toBe(30);
    expect(m.offThreshold).toBe(28);
  });
});

describe("tick", () => {
  it("never flips an automatic relay itself", () => {
    const modules = parseModules([fan({ onThreshold: 20, offThreshold: 18 })]) as Module[];
    let state = { ...initialSim(), modules };
    for (let i = 0; i < 20; i++) state = tick(state);
    const relay = (state.modules.find((m) => m.id === "f-1") as RelayModule).relay;
    expect(relay.on).toBe(false);
  });
});
