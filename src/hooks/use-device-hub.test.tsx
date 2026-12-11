import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { hub, useDeviceHub, type Device } from "./use-device-hub";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("remote device sync", () => {
  it("stores the owner id returned by the server", () => {
    act(() => hub.syncRemote([{ uid: "D1", name: "board", ownerId: "u1" }]));
    let devices: Device[] = [];
    function Probe() {
      devices = useDeviceHub().devices;
      return null;
    }
    const container = document.createElement("div");
    const root = createRoot(container);
    act(() => root.render(<Probe />));
    expect(devices.find((d) => String(d.uid) === "D1")?.ownerId).toBe("u1");
    act(() => root.unmount());
  });

  it("keeps the device id stable across syncs and drops stale remote log", () => {
    act(() => hub.syncRemote([{ uid: "D1", name: "board", ownerId: "u1" }]));
    const firstId = hub.snapshot().devices.find((d) => String(d.uid) === "D1")?.id;
    act(() => hub.pushPayload({ Uid: "D1", values: { temperature: 25 } }));
    act(() => hub.syncRemote([{ uid: "D1", name: "renamed", ownerId: "u2" }]));
    const device = hub.snapshot().devices.find((d) => String(d.uid) === "D1");
    expect(device?.id).toBe(firstId);
    expect(device?.name).toBe("renamed");

    act(() => hub.syncRemote([]));
    expect(hub.snapshot().devices.some((d) => String(d.uid) === "D1")).toBe(false);
    expect(hub.snapshot().log.some((e) => String(e.Uid) === "D1")).toBe(false);
  });

  it("clears remote devices and their log on logout", () => {
    act(() => hub.syncRemote([{ uid: "D2", name: "board" }]));
    act(() => hub.pushPayload({ Uid: "D2", values: { temperature: 22 } }));
    act(() => hub.clearRemoteData());
    expect(hub.snapshot().devices.some((d) => String(d.uid) === "D2")).toBe(false);
    expect(hub.snapshot().log.some((e) => String(e.Uid) === "D2")).toBe(false);
  });

  it("normalizes a numeric server uid", () => {
    act(() => hub.syncRemote([{ uid: "868225062598432", name: "board" }]));

    let devices: Device[] = [];
    function Probe() {
      devices = useDeviceHub().devices;
      return null;
    }

    const container = document.createElement("div");
    const root = createRoot(container);
    act(() => root.render(<Probe />));
    expect(devices.find((d) => String(d.uid) === "868225062598432")?.uid).toBe(868225062598432);
    act(() => root.unmount());
  });
});
