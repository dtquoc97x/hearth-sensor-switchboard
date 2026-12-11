import { useEffect, useSyncExternalStore } from "react";
import {
  findFieldValue,
  simulateDevicePayload,
  toUid,
  type DevicePayload,
  type DeviceUid,
  type FieldValue,
} from "@/lib/iot";

export type Device = {
  id: string;
  name: string;
  uid: DeviceUid;
  simulate: boolean;
  remote?: boolean;
  ownerId?: string | null;
};
export type DeviceLogEntry = DevicePayload & { id: string; time: string };
/** One command lifecycle update pushed by the server over the WebSocket. */
export type CommandEvent = {
  command_id: string;
  cid?: number | undefined;
  command?: string | undefined;
  parameters?: Record<string, unknown> | undefined;
  status: string;
  uid: DeviceUid;
};
type Hub = { devices: Device[]; log: DeviceLogEntry[]; commands: CommandEvent[] };

const KEY = "homebase.devices.v2";
const MAX_LOG = 300;
const MAX_COMMANDS = 20;
const empty: Hub = {
  devices: [{ id: "d-1", name: "Living room node", uid: 868225062598432, simulate: true }],
  log: [],
  commands: [],
};
let state: Hub = empty;
let loaded = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const raw = localStorage.getItem(KEY);
    // Command events are transient: replayed ones would duplicate activity lines.
    if (raw) state = { ...empty, commands: [], ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
}
function set(fn: (h: Hub) => Hub) {
  state = fn(state);
  const { devices, log } = state;
  localStorage.setItem(KEY, JSON.stringify({ devices, log }));
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  load();
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Every reading field a device has reported so far. */
export const fieldsFor = (log: DeviceLogEntry[], uid: DeviceUid) => [
  ...new Set(log.filter((e) => e.Uid === uid).flatMap((e) => Object.keys(e.values))),
];
/** Latest value of one field from one device, whatever the field is actually called in the payload. */
export const latestValue = (
  log: DeviceLogEntry[],
  uid: DeviceUid,
  field: string,
): FieldValue | undefined => {
  for (const e of log) {
    if (e.Uid !== uid) continue;
    const v = findFieldValue(e.values, field);
    if (v !== undefined) return v;
  }
  return undefined;
};
export const latestFor = (log: DeviceLogEntry[], uid: DeviceUid) => log.find((e) => e.Uid === uid);

/** Merge server devices by uid, keep local simulated devices, drop stale remote ones. */
export function mergeRemoteDevices(
  current: Device[],
  remote: { uid: DeviceUid; name: string; ownerId?: string | null }[],
): Device[] {
  const previous = new Map(current.filter((d) => d.remote).map((d) => [String(d.uid), d]));
  const local = current.filter((d) => !d.remote);
  const nextRemote = remote.map((r) => {
    const uid = toUid(r.uid);
    const existing = previous.get(String(uid));
    return {
      id: existing?.id ?? `d-${crypto.randomUUID().slice(0, 8)}`,
      name: r.name,
      uid,
      simulate: false,
      remote: true,
      ownerId: r.ownerId ?? null,
    } satisfies Device;
  });
  return [...local, ...nextRemote];
}

function remoteUids(devices: Device[]): Set<string> {
  return new Set(devices.filter((d) => d.remote).map((d) => String(d.uid)));
}

export const hub = {
  addDevice: (name: string, uid: DeviceUid) =>
    set((h) => ({
      ...h,
      devices: [
        ...h.devices,
        { id: `d-${crypto.randomUUID().slice(0, 8)}`, name, uid, simulate: true },
      ],
    })),
  removeDevice: (id: string) =>
    set((h) => {
      return { ...h, devices: h.devices.filter((x) => x.id !== id) };
    }),
  toggleSimulate: (id: string) =>
    set((h) => ({
      ...h,
      devices: h.devices.map((d) => (d.id === id ? { ...d, simulate: !d.simulate } : d)),
    })),
  pushPayload: (p: DevicePayload) =>
    set((h) => ({
      ...h,
      log: [
        {
          ...p,
          id: crypto.randomUUID(),
          time: new Date().toLocaleTimeString([], { hour12: false }),
        },
        ...h.log,
      ].slice(0, MAX_LOG),
    })),
  /** Add or rename devices registered on the home server; their data comes from the server, not simulation. */
  syncRemote: (list: { uid: DeviceUid; name: string; ownerId?: string | null }[]) =>
    set((h) => {
      const devices = mergeRemoteDevices(h.devices, list);
      const keep = remoteUids(devices);
      const removed = remoteUids(h.devices);
      for (const uid of keep) removed.delete(uid);
      return { ...h, devices, log: h.log.filter((e) => !removed.has(String(e.Uid))) };
    }),
  /** Remove every remote device and its cached readings, keeping local simulation devices. */
  clearRemoteData: () =>
    set((h) => {
      const removed = remoteUids(h.devices);
      return {
        ...h,
        devices: h.devices.filter((d) => !d.remote),
        log: h.log.filter((e) => !removed.has(String(e.Uid))),
      };
    }),
  snapshot: () => state,
  clearLog: () => set((h) => ({ ...h, log: [] })),
  /** Command status updates from the server, newest first. */
  pushCommandEvent: (ev: CommandEvent) =>
    set((h) => ({ ...h, commands: [ev, ...h.commands].slice(0, MAX_COMMANDS) })),
};

let timer: ReturnType<typeof setInterval> | null = null;
let users = 0;

/** Shared device store (saved on this device) with a simulated feed for devices that have simulation on. */
export function useDeviceHub(): Hub {
  const h = useSyncExternalStore(
    subscribe,
    () => state,
    () => empty,
  );
  useEffect(() => {
    load();
    users++;
    if (!timer) {
      timer = setInterval(() => {
        state.devices
          .filter((d) => d.simulate)
          .forEach((d) =>
            hub.pushPayload(simulateDevicePayload(d.uid, latestFor(state.log, d.uid))),
          );
      }, 3000);
    }
    return () => {
      users--;
      if (!users && timer) {
        clearInterval(timer);
        timer = null;
      }
    };
  }, []);
  return h;
}
