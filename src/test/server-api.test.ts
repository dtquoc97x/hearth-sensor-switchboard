import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assignDeviceOwner,
  deleteUser,
  getDashboard,
  getTelemetry,
  listCommands,
  register,
  registerDevice,
  saveDashboard,
  setThreshold,
} from "@/lib/server-api";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

describe("registerDevice", () => {
  afterEach(() => vi.restoreAllMocks());

  it("sends a numeric UID as a JSON string", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(jsonResponse({ uid: "868225062598433", name: "Bedroom node" }));

    await registerDevice(868225062598433, "Bedroom node");

    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.uid).toBe("868225062598433");
    expect(typeof body.uid).toBe("string");
  });
});

describe("accounts", () => {
  afterEach(() => vi.restoreAllMocks());

  it("registers without an existing session", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({
        id: "u1",
        username: "alice",
        email: "a@e.com",
        role: "operator",
        is_active: true,
      }),
    );

    await register("http://localhost:8001/", "alice", "a@e.com", "pw123456");

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("http://localhost:8001/api/auth/register");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      username: "alice",
      email: "a@e.com",
      password: "pw123456",
    });
  });

  it("deletes a user by id", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 204 }));

    await deleteUser("u1");

    expect(fetchMock.mock.calls[0]?.[0]).toBe("http://localhost:8001/api/users/u1");
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("DELETE");
  });
});

describe("device ownership and history", () => {
  afterEach(() => vi.restoreAllMocks());

  it("assigns a device owner", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(jsonResponse({ uid: "D1", owner_id: "u1" }));

    await assignDeviceOwner("D1", "u1");

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("http://localhost:8001/api/devices/D1/owner");
    expect(init?.method).toBe("PATCH");
    expect(JSON.parse(String(init?.body))).toEqual({ owner_id: "u1" });
  });

  it("loads device telemetry with pagination", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(jsonResponse({ items: [], total: 0, page: 2, page_size: 50 }));

    await getTelemetry("D1", 2, 50);

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "http://localhost:8001/api/devices/D1/telemetry?page=2&page_size=50",
    );
  });

  it("loads commands for a device", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse([]));

    await listCommands("D1");

    expect(fetchMock.mock.calls[0]?.[0]).toBe("http://localhost:8001/api/devices/D1/commands");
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

describe("setThreshold", () => {
  afterEach(() => vi.restoreAllMocks());

  it("sends a set_threshold command with on/off values and source", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(jsonResponse({ command_id: "c-1", status: "pending" }));

    await setThreshold(868225062598433, {
      channel: 2,
      onThreshold: 28,
      offThreshold: 26,
      enabled: true,
      sourceUid: 868225062598432,
      sourceField: "temperature",
    });

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("http://localhost:8001/api/devices/868225062598433/commands");
    const body = JSON.parse(String(init?.body));
    expect(body.command).toBe("set_threshold");
    expect(body.parameters).toEqual({
      channel: 2,
      on_threshold: 28,
      off_threshold: 26,
      enabled: true,
      source_uid: "868225062598432",
      source_field: "temperature",
    });
  });
});
