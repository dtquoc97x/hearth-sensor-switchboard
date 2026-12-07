import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { hub, useDeviceHub, type Device } from "./use-device-hub";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("remote device sync", () => {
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
    expect(devices[0]?.uid).toBe(868225062598432);
    act(() => root.unmount());
  });
});
