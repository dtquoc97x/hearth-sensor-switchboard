import { describe, expect, it } from "vitest";
import { commandParameters, formatCommandStatus, telemetryRows } from "@/lib/device-history";
import type { ServerCommand, TelemetryItem } from "@/lib/server-api";

describe("device history helpers", () => {
  it("formats command status", () => {
    expect(formatCommandStatus("success").label).toBe("Thành công");
    expect(formatCommandStatus("timeout").tone).toBe("alert");
    expect(formatCommandStatus("pending").tone).toBe("off");
  });

  it("maps telemetry rows", () => {
    const items: TelemetryItem[] = [
      {
        id: "1",
        device_uid: "D1",
        entity_name: "Temperature",
        value: 25,
        ts: "2026-01-01T00:00:00Z",
        received_at: "2026-01-01T00:00:01Z",
      },
    ];
    expect(telemetryRows(items)).toEqual([
      { time: "2026-01-01T00:00:01Z", entity: "Temperature", value: "25" },
    ]);
  });

  it("serializes command parameters", () => {
    const command = {
      parameters: { channel: 1, state: true },
    } as unknown as ServerCommand;
    expect(commandParameters(command)).toBe('{"channel":1,"state":true}');
  });
});
