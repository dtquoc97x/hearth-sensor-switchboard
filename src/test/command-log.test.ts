import { describe, expect, it } from "vitest";
import { commandLog } from "@/lib/modules";

describe("commandLog", () => {
  it("labels an acknowledged command", () => {
    expect(commandLog({ command: "set_relay", status: "success" }, "Ceiling Fan")).toEqual({
      text: "Ceiling Fan: set_relay acknowledged",
      tone: "on",
    });
  });

  it("treats failure and timeout as alerts", () => {
    expect(commandLog({ command: "set_relay", status: "failed" }, "Fan").tone).toBe("alert");
    expect(commandLog({ command: "set_relay", status: "timeout" }, "Fan")).toEqual({
      text: "Fan: set_relay timed out",
      tone: "alert",
    });
  });

  it("falls back to the raw status", () => {
    expect(commandLog({ status: "published" }, "Fan")).toEqual({
      text: "Fan: command published",
      tone: "off",
    });
  });
});
