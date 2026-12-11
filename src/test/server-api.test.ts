import { afterEach, describe, expect, it, vi } from "vitest";
import { getDashboard, registerDevice, saveDashboard } from "@/lib/server-api";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

describe("registerDevice", () => {
  afterEach(() => vi.restoreAllMocks());

  it("sends a numeric UID as a JSON string", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ uid: "868225062598433", name: "Bedroom node" }),
    );

    await registerDevice(868225062598433, "Bedroom node");

    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.uid).toBe("868225062598433");
    expect(typeof body.uid).toBe("string");
  });
});

describe("dashboard layout", () => {
  afterEach(() => vi.restoreAllMocks());

  it("reads the layout from the server", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(jsonResponse({ layout: [], updated_at: null }));

    await getDashboard();

    expect(fetchMock.mock.calls[0]?.[0]).toBe("http://localhost:8001/api/dashboard");
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBeUndefined();
  });

  it("saves the layout with PUT and a layout body", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(jsonResponse({ layout: [], updated_at: "2026-12-10T00:00:00Z" }));

    await saveDashboard([{ id: "m-1", type: "fan" }]);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("http://localhost:8001/api/dashboard");
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(String(init?.body))).toEqual({ layout: [{ id: "m-1", type: "fan" }] });
  });
});
