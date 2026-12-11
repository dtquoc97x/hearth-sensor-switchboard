import { describe, expect, it } from "vitest";
import {
  findFieldValue,
  guessField,
  isTruthyField,
  parseDevicePayloads,
  powerDraw,
  relayLevelFrom,
  relayStateFrom,
} from "./iot";

describe("relay state from telemetry", () => {
  const reports = parseDevicePayloads(
    '[{"Uid":1,"relay_1":true},{"Uid":1,"Relay 1":false},{"Uid":2,"relay_1":true}]',
  );

  it("reads the newest matching channel field", () => {
    expect(relayStateFrom(reports, 1, 1)).toBe(true);
  });

  it("ignores other devices", () => {
    expect(relayStateFrom(reports, 3, 1)).toBeUndefined();
  });

  it("accepts channel_N and channelN_state spellings", () => {
    expect(relayStateFrom(parseDevicePayloads('{"Uid":1,"channel_2_state":"off"}'), 1, 2)).toBe(
      false,
    );
    expect(relayStateFrom(parseDevicePayloads('{"Uid":1,"relay2":"on"}'), 1, 2)).toBe(true);
  });

  it("returns undefined when the device never reported the channel", () => {
    expect(relayStateFrom(parseDevicePayloads('{"Uid":1,"temperature":20}'), 1, 1)).toBeUndefined();
  });
});

describe("power draw", () => {
  it("adds fan and light load to the base load", () => {
    expect(
      powerDraw([{ on: true, auto: false, level: 2 }], [{ on: true, auto: false, level: 50 }]),
    ).toBe(85 + 36 + 6);
  });
  it("adds up every fan and light that is on", () => {
    const off = { on: false, auto: false, level: 3 };
    expect(
      powerDraw(
        [{ on: true, auto: false, level: 1 }, { on: true, auto: false, level: 3 }, off],
        [off],
      ),
    ).toBe(85 + 18 + 54);
  });
});

describe("device payload", () => {
  it("parses the documented format", () => {
    expect(
      parseDevicePayloads('{"Uid": 868225062598432, "Temperature": 25, "Humidity": 15}'),
    ).toEqual([{ Uid: 868225062598432, values: { Temperature: 25, Humidity: 15 } }]);
  });
  it("keeps the optional ts and any extra numeric fields", () => {
    expect(parseDevicePayloads('{"Uid": 1, "Temperature": 25, "CO2": 600, "ts": "10:00"}')).toEqual(
      [{ Uid: 1, ts: "10:00", values: { Temperature: 25, CO2: 600 } }],
    );
  });
  it("accepts several comma-separated objects", () => {
    expect(
      parseDevicePayloads('{"Uid": 1, "Temperature": 25}, {"Uid": 2, "Humidity": 15},'),
    ).toHaveLength(2);
  });
  it("rejects payloads without a Uid", () => {
    expect(parseDevicePayloads('{"Temperature": 25}')).toEqual([]);
  });
});

describe("data with any field names", () => {
  it("keeps field names that contain spaces and extra fields", () => {
    expect(
      parseDevicePayloads(
        '{"Uid": 868225062598433, "Light level": 3, "Humidity": 15, "Temperature": 26}',
      ),
    ).toEqual([
      { Uid: 868225062598433, values: { "Light level": 3, Humidity: 15, Temperature: 26 } },
    ]);
  });
  it("keeps text and boolean readings instead of dropping them", () => {
    expect(
      parseDevicePayloads('{"Uid": 7, "state": "online", "door": true, "batt": "3.7"}'),
    ).toEqual([{ Uid: 7, values: { state: "online", door: 1, batt: 3.7 } }]);
  });
  it("accepts a lowercase uid key", () => {
    expect(parseDevicePayloads('{"uid": 12, "Temp": 20}')).toEqual([
      { Uid: 12, values: { Temp: 20 } },
    ]);
  });
  it("finds a field whatever the name looks like", () => {
    const values = { "Light level": 3, Humidity: 15 };
    expect(findFieldValue(values, "lightlevel")).toBe(3);
    expect(findFieldValue(values, "LIGHT_LEVEL")).toBe(3);
    expect(findFieldValue(values, "light")).toBe(3);
    expect(findFieldValue(values, "missing")).toBeUndefined();
  });
  it("guesses the field a built-in sensor usually arrives as", () => {
    expect(guessField("lux", ["Humidity", "Light level"])).toBe("Light level");
    expect(guessField("humidity", ["Humidity", "Light level"])).toBe("Humidity");
    expect(guessField("temperature", ["Temp C"])).toBe("Temp C");
  });
  it("treats on/off text as a switch", () => {
    expect(isTruthyField("OFF")).toBe(false);
    expect(isTruthyField("online")).toBe(true);
    expect(isTruthyField(0)).toBe(false);
    expect(isTruthyField(12)).toBe(true);
  });
});

import { serverEventToPayload, parseDevicePayloads as parseP2 } from "./iot";
describe("home server events", () => {
  it("reads a single telemetry event", () => {
    expect(
      serverEventToPayload({
        type: "telemetry",
        device_uid: "DEVICE_001",
        entity_name: "temperature",
        value: 28.5,
        ts: "t",
      }),
    ).toEqual({ Uid: "DEVICE_001", ts: "t", values: { temperature: 28.5 } });
  });
  it("reads a telemetry event with readings in the data object", () => {
    expect(
      serverEventToPayload({
        type: "telemetry",
        device_uid: "DEVICE_001",
        data: { temperature: 28.5, humidity: 60 },
        ts: "t",
      }),
    ).toEqual({ Uid: "DEVICE_001", ts: "t", values: { temperature: 28.5, humidity: 60 } });
  });
  it("reads a snapshot with readings in the data object", () => {
    expect(
      serverEventToPayload({
        type: "snapshot",
        device_uid: "FAN_1",
        data: { relay_1: true, humidity: 60 },
      })?.values,
    ).toEqual({ relay_1: 1, humidity: 60 });
  });
  it("reads a snapshot with an entity list", () => {
    expect(
      serverEventToPayload({
        type: "snapshot",
        device_uid: "FAN_1",
        entities: [
          { name: "relay_1", value: true },
          { name: "humidity", value: 60 },
        ],
      })?.values,
    ).toEqual({ relay_1: 1, humidity: 60 });
  });
  it("ignores events without readings", () => {
    expect(
      serverEventToPayload({ type: "device_status", device_uid: "X", status: "online" }),
    ).toBeNull();
  });
  it("accepts text device IDs in pasted data", () => {
    expect(parseP2('{"Uid": "DEVICE_001", "Temperature": 25}')[0]?.Uid).toBe("DEVICE_001");
  });
});

describe("relay level from telemetry", () => {
  it("reads level, speed and brightness spellings", () => {
    expect(relayLevelFrom(parseDevicePayloads('{"Uid":1,"level_1":2}'), 1, 1)).toBe(2);
    expect(relayLevelFrom(parseDevicePayloads('{"Uid":1,"Speed 1":3}'), 1, 1)).toBe(3);
    expect(relayLevelFrom(parseDevicePayloads('{"Uid":1,"brightness_2":70}'), 1, 2)).toBe(70);
    expect(relayLevelFrom(parseDevicePayloads('{"Uid":1,"relay1_level":"45"}'), 1, 1)).toBe(45);
  });

  it("ignores other devices, other channels and non-numeric values", () => {
    expect(relayLevelFrom(parseDevicePayloads('{"Uid":2,"level_1":2}'), 1, 1)).toBeUndefined();
    expect(relayLevelFrom(parseDevicePayloads('{"Uid":1,"level_2":2}'), 1, 1)).toBeUndefined();
    expect(relayLevelFrom(parseDevicePayloads('{"Uid":1,"level_1":"high"}'), 1, 1)).toBeUndefined();
  });
});
