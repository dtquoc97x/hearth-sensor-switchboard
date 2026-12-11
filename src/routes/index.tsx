import { createFileRoute, redirect, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Check,
  Cpu,
  Eye,
  Fan,
  LayoutGrid,
  Lightbulb,
  Radio,
  RotateCcw,
  Server,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { SensorTile } from "@/components/dashboard/SensorTile";
import { RelayCard } from "@/components/dashboard/RelayCard";
import { ModuleShell } from "@/components/dashboard/ModuleShell";
import { AddDeviceDialog, type NewDevice } from "@/components/dashboard/AddDeviceDialog";
import { latestValue, useDeviceHub } from "@/hooks/use-device-hub";
import {
  getConn,
  getDashboard,
  saveDashboard,
  sendRelay,
  setLevel,
  setThreshold,
  useServerConn,
} from "@/lib/server-api";
import { SENSOR_META } from "@/components/dashboard/sensorMeta";
import { cn } from "@/lib/utils";
import {
  fanWatts,
  isNumericText,
  isTruthyField,
  lightWatts,
  relayLevelFrom,
  relayStateFrom,
  type Relay,
  type DataSource,
} from "@/lib/iot";
import {
  BOOLEAN_SENSORS,
  addLog,
  clockNow,
  commandLog,
  defaultModules,
  initialSim,
  moduleTitle,
  parseModules,
  parseSavedModules,
  sensorOffset,
  tick,
  moduleActivity,
  type Module,
  type RelayModule,
  type SensorModule,
  type SimState,
} from "@/lib/modules";

const STORAGE_KEY = "homebase.layout.v1";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Homebase — Smart Home IoT Dashboard" },
      {
        name: "description",
        content:
          "Live smart home sensors and relay control for your fan and light, with automatic rules.",
      },
      { property: "og:title", content: "Homebase — Smart Home IoT Dashboard" },
      {
        property: "og:description",
        content:
          "Monitor temperature, air quality, motion and more, and switch your fan and light relays.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),

  beforeLoad: () => {
    if (getConn().token) return;
    throw redirect({ to: "/server" });
  },

  component: Dashboard,
});

function Dashboard() {
  const [s, setS] = useState<SimState>(initialSim);
  const [clock, setClock] = useState("");
  const [editing, setEditing] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const deviceHub = useDeviceHub();
  const server = useServerConn();
  const reports = useRef(deviceHub.log);
  useEffect(() => {
    reports.current = deviceHub.log;
  }, [deviceHub.log]);

  useEffect(() => {
    let cancelled = false;
    const local = parseSavedModules(localStorage.getItem(STORAGE_KEY));
    const apply = (modules: Module[]) => setS((p) => ({ ...p, modules }));

    // Paint from the local copy first; the server layout replaces it when it arrives.
    if (local) apply(local);
    setLoaded(true);

    if (getConn().token) {
      getDashboard()
        .then(({ layout }) => {
          if (cancelled) return;
          const stored = parseModules(layout);
          if (stored) {
            apply(stored);
            return;
          }
          if (local)
            saveDashboard(local).catch(() => {
              /* offline: keep local only */
            });
        })
        .catch(() => {
          /* offline: local copy stays */
        });
    }

    setS((p) => ({ ...p, log: addLog(p.log, "Hub connected", "on") }));
    const id = setInterval(() => {
      setS((previous) => tick(previous));
      setClock(clockNow());
    }, 2000);
    setClock(clockNow());
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  // Device-side automation: send the relay its own thresholds whenever the config changes.
  const sentThreshold = useRef<Record<string, string>>({});
  useEffect(() => {
    if (!loaded || !getConn().token) return;
    for (const m of s.modules) {
      if ((m.type !== "fan" && m.type !== "light") || !m.control) continue;
      const key = [
        m.control.uid,
        m.control.channel,
        m.relay.auto ? "on" : "off",
        m.onThreshold,
        m.offThreshold,
        m.sources?.temperature?.uid ?? m.sources?.motion?.uid ?? "",
        m.sources?.temperature?.field ?? "",
      ].join("#");
      if (sentThreshold.current[m.id] === key) continue;
      const first = !(m.id in sentThreshold.current);
      sentThreshold.current[m.id] = key;
      if (first) continue;
      const source = m.type === "fan" ? m.sources?.temperature : m.sources?.motion;
      setThreshold(m.control.uid, {
        channel: m.control.channel,
        onThreshold: m.onThreshold,
        offThreshold: m.offThreshold,
        enabled: m.relay.auto,
        sourceUid: source?.uid,
        sourceField: source?.field,
      })
        .then(() =>
          setS((p) => ({
            ...p,
            log: addLog(
              p.log,
              `${m.name}: threshold sent (on ${m.onThreshold}, off ${m.offThreshold})`,
              "on",
            ),
          })),
        )
        .catch((err: Error) =>
          setS((p) => ({
            ...p,
            log: addLog(p.log, `${m.name}: threshold command failed — ${err.message}`, "alert"),
          })),
        );
    }
  }, [s.modules, loaded]);

  useEffect(() => {
    if (!loaded) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s.modules));
    if (!getConn().token) return;
    // Debounced: drag, toggle and edit all funnel into one save per burst.
    const timer = setTimeout(() => {
      saveDashboard(s.modules as unknown as Record<string, unknown>[]).catch(() => {
        /* offline: local copy stays authoritative */
      });
    }, 800);
    return () => clearTimeout(timer);
  }, [s.modules, loaded]);

  // Once the device reports the value we clicked, the optimistic copy is no longer needed.
  useEffect(() => {
    setPending((p) => {
      let changed = false;
      const next = { ...p };
      for (const m of s.modules) {
        if ((m.type !== "fan" && m.type !== "light") || !m.control) continue;
        const wait = next[m.id];
        if (!wait) continue;
        const reportedOn = relayStateFrom(deviceHub.log, m.control.uid, m.control.channel);
        const reportedLevel = relayLevelFrom(deviceHub.log, m.control.uid, m.control.channel);
        const settledOn = wait.on !== undefined && reportedOn === wait.on;
        const settledLevel = wait.level !== undefined && reportedLevel === wait.level;
        if (!settledOn && !settledLevel) continue;
        changed = true;
        if (wait.on !== undefined && wait.level !== undefined) {
          const trimmed = { ...wait };
          if (settledOn) delete trimmed.on;
          if (settledLevel) delete trimmed.level;
          next[m.id] = trimmed;
        } else {
          delete next[m.id];
        }
      }
      return changed ? next : p;
    });
  }, [deviceHub.log, s.modules]);

  // Failed or timed-out commands release the optimistic value so the device wins again.
  const settledCommands = useRef<Set<string>>(new Set());
  useEffect(() => {
    const bad = deviceHub.commands.filter(
      (c) =>
        (c.status === "failed" || c.status === "timeout") &&
        !settledCommands.current.has(c.command_id),
    );
    if (!bad.length) return;
    for (const c of bad) settledCommands.current.add(c.command_id);
    setPending((p) => {
      const next = { ...p };
      let changed = false;
      for (const m of s.modules) {
        if ((m.type !== "fan" && m.type !== "light") || !m.control) continue;
        const hit = bad.some(
          (c) =>
            String(c.uid) === String(m.control?.uid) &&
            Number(c.parameters?.["channel"]) === m.control?.channel,
        );
        if (hit && next[m.id]) {
          delete next[m.id];
          changed = true;
        }
      }
      return changed ? next : p;
    });
  }, [deviceHub.commands, s.modules]);

  // Command status pushed by the server (sent, acked, failed, timed out) lands in the activity log.
  const seenCommands = useRef<Set<string>>(new Set());
  useEffect(() => {
    const fresh = deviceHub.commands.filter((c) => !seenCommands.current.has(c.command_id));
    if (!fresh.length) return;
    for (const c of fresh) seenCommands.current.add(c.command_id);
    setS((p) => {
      let log = p.log;
      for (const c of fresh) {
        const name =
          deviceHub.devices.find((d) => String(d.uid) === String(c.uid))?.name ?? `UID ${c.uid}`;
        const line = commandLog(c, name);
        log = addLog(log, line.text, line.tone);
      }
      return { ...p, log };
    });
  }, [deviceHub.commands, deviceHub.devices]);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const [editTarget, setEditTarget] = useState<RelayModule | SensorModule | null>(null);
  const r = s.readings;
  const visible = s.modules.filter((m) => !m.hidden);
  const hidden = s.modules.filter((m) => m.hidden);
  const fanThreshold =
    (s.modules.find((m) => m.type === "fan") as RelayModule | undefined)?.onThreshold ?? 28;
  const luxThreshold =
    (s.modules.find((m) => m.type === "light") as RelayModule | undefined)?.onThreshold ?? 150;
  const alerts = s.modules.filter(
    (m) => m.type === "sensor" && ["door", "smoke", "leak"].includes(m.kind) && s.flags[m.id],
  ).length;
  const online = s.modules.filter((m) => m.type !== "chart" && m.type !== "activity").length;

  const update = (id: string, fn: (m: Module) => Module, msg?: [string, "on" | "off" | "alert"]) =>
    setS((p) => ({
      ...p,
      modules: p.modules.map((m) => (m.id === id ? fn(m) : m)),
      log: msg ? addLog(p.log, ...msg) : p.log,
    }));
  const setRelay = (m: RelayModule, patch: Partial<Relay>, msg?: string) =>
    update(
      m.id,
      (x) => ({ ...(x as RelayModule), relay: { ...(x as RelayModule).relay, ...patch } }),
      msg ? [msg, patch.on === false ? "off" : "on"] : undefined,
    );
  // A click wins over telemetry until the device confirms it, then the device value wins again.
  const [pending, setPending] = useState<
    Record<string, { on?: boolean; level?: number; channel?: number }>
  >({});
  // Slider drags stay local until release; commit sends one command.
  const [draft, setDraft] = useState<
    Record<string, { level?: number; onThreshold?: number; offThreshold?: number }>
  >({});

  const sendRelayCommand = (m: RelayModule, patch: { on?: boolean; level?: number }) => {
    if (!m.control || !getConn().token) {
      setS((p) => ({
        ...p,
        log: addLog(p.log, `${m.name}: no server connected — change not sent`, "alert"),
      }));
      return;
    }
    const ctl = m.control;
    const label = patch.on === undefined ? `level ${patch.level}` : patch.on ? "on" : "off";
    setPending((p) => ({ ...p, [m.id]: { ...p[m.id], ...patch, channel: ctl.channel } }));
    const request =
      patch.on !== undefined
        ? sendRelay(ctl.uid, ctl.channel, patch.on)
        : setLevel(ctl.uid, ctl.channel, patch.level ?? 0);
    request
      .then(() =>
        setS((p) => ({ ...p, log: addLog(p.log, `${m.name}: command sent (${label})`, "on") })),
      )
      .catch((err: Error) => {
        setPending((p) => {
          const next = { ...p };
          delete next[m.id];
          return next;
        });
        setS((p) => ({
          ...p,
          log: addLog(p.log, `${m.name}: command failed — ${err.message}`, "alert"),
        }));
      });
  };

  const setHidden = (id: string, value: boolean) => update(id, (m) => ({ ...m, hidden: value }));
  const remove = (m: Module) =>
    setS((p) => ({
      ...p,
      modules: p.modules.filter((x) => x.id !== m.id),
      log: addLog(p.log, `${moduleTitle(m)} removed`, "off"),
    }));

  const addDevice = (d: NewDevice) => {
    const id = `${d.kind}-${crypto.randomUUID().slice(0, 8)}`;
    const m: Module =
      d.kind === "fan" || d.kind === "light"
        ? {
            id,
            type: d.kind,
            name: d.name,
            room: d.room,
            hidden: false,
            sources: d.sources ?? {},
            ...(d.control ? { control: d.control } : {}),
            onThreshold: d.kind === "fan" ? 28 : 150,
            offThreshold: d.kind === "fan" ? 26 : 170,
            relay: { on: false, auto: false, level: d.kind === "fan" ? 2 : 70 },
          }
        : {
            id,
            type: "sensor",
            kind: d.kind,
            name: d.name,
            room: d.room,
            hidden: false,
            ...(d.source ? { source: d.source } : {}),
          };
    setS((p) => ({
      ...p,
      modules: [...p.modules, m],
      log: addLog(p.log, `${d.name} added · ${d.room}`, "on"),
    }));
  };

  const saveEdit = (d: NewDevice) => {
    if (!editTarget) return;
    update(
      editTarget.id,
      (m) => {
        const next = { ...m, name: d.name, room: d.room } as Module;
        if (next.type === "sensor") {
          if (d.source) next.source = d.source;
          else delete next.source;
        }
        if (next.type === "fan" || next.type === "light") {
          next.sources = d.sources ?? {};
          if (d.control) next.control = d.control;
          else delete next.control;
        }
        return next;
      },
      [`${d.name} updated`, "on"],
    );
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    setS((p) => {
      const from = p.modules.findIndex((m) => m.id === active.id);
      const to = p.modules.findIndex((m) => m.id === over.id);
      return { ...p, modules: arrayMove(p.modules, from, to) };
    });
  };

  const sensorValue = (m: SensorModule): number | boolean | string => {
    if (m.source) {
      const v = latestValue(deviceHub.log, m.source.uid, m.source.field);
      if (v === undefined) return m.kind === "custom" ? "no data" : 0;
      return BOOLEAN_SENSORS.includes(m.kind) ? isTruthyField(v) : v;
    }
    if (m.kind === "custom") return "no source";
    if (BOOLEAN_SENSORS.includes(m.kind)) return !!s.flags[m.id];
    return (r[m.kind] as number) + sensorOffset(m.id, m.kind);
  };

  const sourceSummary = (label: string, source: DataSource | undefined) => {
    if (!source) return `${label}: simulation`;
    const device = deviceHub.devices.find((d) => d.uid === source.uid);
    const value = latestValue(deviceHub.log, source.uid, source.field);
    return `${label}: ${device?.name ?? `UID ${source.uid}`} · ${source.field} · ${value ?? "no data"}`;
  };

  const renderModule = (m: Module): ReactNode => {
    if (m.type === "sensor") {
      const meta = SENSOR_META[m.kind];
      const v = sensorValue(m);
      const ctx = { fanThreshold, luxThreshold };
      // A device may send text ("online", "no data") — show it as it is instead of formatting it as a number.
      const plain = typeof v === "string" && !isNumericText(v);
      const num = v as number | boolean;
      return (
        <SensorTile
          icon={meta.icon}
          label={m.name}
          value={plain ? v : meta.format(num)}
          unit={meta.unit}
          status={plain ? "ok" : (meta.status?.(num, ctx) ?? "ok")}
          progress={typeof v === "number" ? meta.progress?.(v) : undefined}
          hint={
            m.source
              ? `${deviceHub.devices.find((d) => d.uid === m.source?.uid)?.name ?? `UID ${m.source.uid}`} · ${m.source.field}${latestValue(deviceHub.log, m.source.uid, m.source.field) === undefined ? " · no data" : ""}`
              : meta.hint
                ? `${meta.hint(num, ctx)} · ${m.room}`
                : m.room
          }
        />
      );
    }
    if (m.type === "fan" || m.type === "light") {
      const ctl = m.control;
      const reportedOn = ctl ? relayStateFrom(deviceHub.log, ctl.uid, ctl.channel) : undefined;
      const reportedLevel = ctl ? relayLevelFrom(deviceHub.log, ctl.uid, ctl.channel) : undefined;
      const wait = pending[m.id];
      const drag = draft[m.id];
      const on =
        wait?.on !== undefined && wait.on !== reportedOn ? wait.on : (reportedOn ?? m.relay.on);
      const level =
        drag?.level ??
        (wait?.level !== undefined && wait.level !== reportedLevel
          ? wait.level
          : (reportedLevel ?? m.relay.level));
      const live: Relay = { ...m.relay, on, level };
      const isFan = m.type === "fan";
      const thresholdNote = `Device switches on at ${m.onThreshold} ${isFan ? "°C" : "lx below"}, off at ${m.offThreshold}`;
      return (
        <RelayCard
          key={m.id}
          title={m.name}
          channel={`Relay · ${m.room}`}
          relay={live}
          watts={isFan ? fanWatts(live) : lightWatts(live)}
          autoLabel={thresholdNote}
          onToggle={() => {
            const next = !live.on;
            if (m.control) {
              sendRelayCommand(m, { on: next });
              return;
            }
            setRelay(m, { on: next }, `${m.name} switched ${next ? "on" : "off"} manually`);
          }}
          onAutoChange={(auto) =>
            setRelay(m, { auto }, `${m.name} device automation ${auto ? "enabled" : "disabled"}`)
          }
          visual={
            isFan ? (
              <Fan
                className={cn(
                  "size-10",
                  live.on ? "animate-fan text-signal" : "text-muted-foreground",
                )}
                style={{ ["--fan-duration" as string]: `${1.4 / live.level}s` }}
              />
            ) : (
              <Lightbulb
                className={cn(
                  "size-10 transition-all duration-500",
                  live.on ? "text-warning" : "text-muted-foreground",
                )}
                style={
                  live.on
                    ? {
                        filter: `drop-shadow(0 0 ${8 + live.level / 4}px var(--warning))`,
                        opacity: 0.4 + live.level / 170,
                      }
                    : undefined
                }
              />
            )
          }
          config={
            <>
              {isFan ? (
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-medium text-muted-foreground">Speed</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[1, 2, 3].map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() =>
                          m.control
                            ? sendRelayCommand(m, { level: lvl })
                            : setRelay(m, { level: lvl })
                        }
                        className={cn(
                          "readout rounded-lg border py-1.5 text-xs transition-colors",
                          live.level === lvl
                            ? "border-signal bg-signal/10 text-signal"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {["Low", "Mid", "High"][lvl - 1]}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <ThresholdSlider
                  label="Brightness"
                  unit="%"
                  min={5}
                  max={100}
                  step={5}
                  value={level}
                  onChange={(v) => setDraft((d) => ({ ...d, [m.id]: { ...d[m.id], level: v } }))}
                  onValueCommit={(v) => {
                    setDraft((d) => {
                      const next = { ...d };
                      delete next[m.id];
                      return next;
                    });
                    if (m.control) sendRelayCommand(m, { level: v });
                    else setRelay(m, { level: v });
                  }}
                />
              )}
              <ThresholdSlider
                label={isFan ? "Turns on at" : "Turns on below"}
                unit={isFan ? "°C" : "lx"}
                min={isFan ? 22 : 20}
                max={isFan ? 34 : 400}
                step={isFan ? 0.5 : 10}
                value={draft[m.id]?.onThreshold ?? m.onThreshold}
                onChange={(v) =>
                  setDraft((d) => ({ ...d, [m.id]: { ...d[m.id], onThreshold: v } }))
                }
                onValueCommit={(v) => {
                  setDraft((d) => {
                    const next = { ...d };
                    delete next[m.id];
                    return next;
                  });
                  update(m.id, (x) => {
                    const r = x as RelayModule;
                    const gap = isFan ? 0.5 : 10;
                    return {
                      ...r,
                      onThreshold: v,
                      offThreshold: isFan
                        ? Math.min(r.offThreshold, v - gap)
                        : Math.max(r.offThreshold, v + gap),
                    };
                  });
                }}
              />
              <ThresholdSlider
                label={isFan ? "Turns off at" : "Turns off above"}
                unit={isFan ? "°C" : "lx"}
                min={isFan ? 21 : 30}
                max={isFan ? 33.5 : 410}
                step={isFan ? 0.5 : 10}
                value={draft[m.id]?.offThreshold ?? m.offThreshold}
                onChange={(v) =>
                  setDraft((d) => ({ ...d, [m.id]: { ...d[m.id], offThreshold: v } }))
                }
                onValueCommit={(v) => {
                  setDraft((d) => {
                    const next = { ...d };
                    delete next[m.id];
                    return next;
                  });
                  update(m.id, (x) => {
                    const r = x as RelayModule;
                    const gap = isFan ? 0.5 : 10;
                    return {
                      ...r,
                      offThreshold: isFan
                        ? Math.min(v, r.onThreshold - gap)
                        : Math.max(v, r.onThreshold + gap),
                    };
                  });
                }}
              />
              {isFan ? (
                <p className="break-words text-xs text-muted-foreground">
                  {sourceSummary("Temperature", m.sources?.temperature)}
                </p>
              ) : (
                <div className="flex flex-col gap-1 break-words text-xs text-muted-foreground">
                  <p>{sourceSummary("Motion", m.sources?.motion)}</p>
                  <p>{sourceSummary("Light level", m.sources?.lux)}</p>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                The relay decides on its own; the dashboard only sends this configuration.
              </p>
            </>
          }
        >
          <p className="readout text-sm text-muted-foreground">
            {isFan ? "Speed" : "Brightness"}{" "}
            <span className="text-lg font-semibold text-foreground">
              {isFan ? live.level : `${live.level}%`}
            </span>
          </p>
        </RelayCard>
      );
    }
    if (m.type === "chart") {
      return (
        <section className="panel flex flex-col gap-4 p-6">
          <SectionTitle title="Climate trend" meta="last 80 seconds" />
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={s.history} margin={{ left: -20, right: 8, top: 8 }}>
                <defs>
                  <linearGradient id="gTemp" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.4} />
                    <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="gHum" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-2)" stopOpacity={0.3} />
                    <stop offset="100%" stopColor="var(--chart-2)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis
                  dataKey="t"
                  tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={40}
                />
                <YAxis
                  yAxisId="t"
                  domain={["dataMin - 1", "dataMax + 1"]}
                  tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis yAxisId="h" orientation="right" hide domain={[20, 100]} />
                <Tooltip
                  contentStyle={{
                    background: "var(--popover)",
                    border: "1px solid var(--border)",
                    borderRadius: 12,
                    color: "var(--foreground)",
                  }}
                />
                <Area
                  yAxisId="t"
                  type="monotone"
                  dataKey="temperature"
                  name="Temp °C"
                  stroke="var(--chart-1)"
                  fill="url(#gTemp)"
                  strokeWidth={2}
                  isAnimationActive={false}
                />
                <Area
                  yAxisId="h"
                  type="monotone"
                  dataKey="humidity"
                  name="Humidity %"
                  stroke="var(--chart-2)"
                  fill="url(#gHum)"
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
      );
    }
    return (
      <section className="panel flex flex-col gap-4 p-6">
        <SectionTitle title="Activity" meta={<Radio className="size-4" />} />
        <ul className="flex max-h-64 flex-col gap-3 overflow-y-auto pr-1">
          {s.log.length === 0 && (
            <li className="text-sm text-muted-foreground">Waiting for events…</li>
          )}
          {s.log.map((e) => (
            <li key={e.id} className="flex items-start gap-3 text-sm">
              <span
                className={cn(
                  "mt-1.5 size-2 shrink-0 rounded-full",
                  e.tone === "on"
                    ? "bg-signal"
                    : e.tone === "alert"
                      ? "bg-destructive"
                      : "bg-muted-foreground",
                )}
              />
              <span className="flex-1">{e.text}</span>
              <span className="readout text-xs text-muted-foreground">{e.time}</span>
            </li>
          ))}
        </ul>
      </section>
    );
  };

  const span = (m: Module) =>
    m.type === "sensor"
      ? "col-span-1"
      : m.type === "fan" || m.type === "light"
        ? "col-span-2 md:col-span-1"
        : "col-span-2";

  return (
    <main className="mx-auto flex min-h-screen max-w-7xl flex-col gap-6 px-4 py-6 md:px-8 md:py-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="size-2 rounded-full bg-signal animate-pulse-dot" />
            <span className="readout">
              HUB-01 · {online} devices · server{" "}
              {server.status === "live"
                ? "live"
                : server.conn.token
                  ? server.status
                  : "not connected"}
            </span>
          </div>
          <h1 className="mt-2 text-4xl font-bold tracking-tight md:text-5xl">Homebase</h1>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Stat label="Local time" value={clock || "--:--:--"} />
          <Stat label="Total load" value={`${r.power} W`} />
          <Stat label="Alerts" value={String(alerts)} tone={alerts ? "alert" : "ok"} />
          <Button variant="outline" asChild className="h-auto self-stretch">
            <Link to="/devices">
              <Cpu /> Devices
            </Link>
          </Button>
          <Button variant="outline" asChild className="h-auto self-stretch">
            <Link to="/server">
              <Server /> Server
            </Link>
          </Button>
          <Button
            variant={editing ? "default" : "outline"}
            onClick={() => setEditing((e) => !e)}
            className="h-auto self-stretch"
          >
            {editing ? <Check /> : <LayoutGrid />} {editing ? "Done" : "Customize"}
          </Button>
        </div>
      </header>

      {editing && (
        <div className="panel flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              Drag panels by their handle, hide the ones you don't need, or add new devices.
            </p>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setS((p) => ({ ...p, modules: defaultModules() }))}
              >
                <RotateCcw /> Reset layout
              </Button>
              <AddDeviceDialog onAdd={addDevice} />
            </div>
          </div>
          {hidden.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t pt-3">
              <span className="text-xs text-muted-foreground">Hidden:</span>
              {hidden.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setHidden(m.id, false)}
                  className="flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs hover:border-signal hover:text-signal"
                >
                  <Eye className="size-3.5" /> {moduleTitle(m)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={visible.map((m) => m.id)} strategy={rectSortingStrategy}>
          <div
            className={cn(
              "grid grid-flow-dense items-start grid-cols-2 gap-4 md:grid-cols-4 md:gap-6",
              editing && "gap-y-8 md:gap-y-10 pt-2",
            )}
          >
            {visible.map((m) => (
              <ModuleShell
                key={m.id}
                id={m.id}
                title={moduleTitle(m)}
                editing={editing}
                span={span(m)}
                onHide={() => setHidden(m.id, true)}
                onEdit={
                  m.type === "chart" || m.type === "activity"
                    ? undefined
                    : () => setEditTarget(m as RelayModule | SensorModule)
                }
                onRemove={m.type === "chart" || m.type === "activity" ? undefined : () => remove(m)}
              >
                {renderModule(m)}
              </ModuleShell>
            ))}
          </div>

          <div className="h-[200px] shrink-0 overflow-auto">{renderModule(moduleActivity())}</div>
        </SortableContext>
      </DndContext>
      <AddDeviceDialog
        trigger={null}
        open={!!editTarget}
        onOpenChange={(o) => !o && setEditTarget(null)}
        initial={
          editTarget
            ? {
                kind: editTarget.type === "sensor" ? editTarget.kind : editTarget.type,
                name: editTarget.name,
                room: editTarget.room,
                source: editTarget.type === "sensor" ? editTarget.source : undefined,
                sources: editTarget.type !== "sensor" ? editTarget.sources : undefined,
                control: editTarget.type !== "sensor" ? editTarget.control : undefined,
              }
            : undefined
        }
        onAdd={saveEdit}
      />
      {visible.length === 0 && (
        <p className="text-center text-sm text-muted-foreground">
          All panels are hidden. Open Customize to bring them back.
        </p>
      )}
    </main>
  );
}

function ThresholdSlider({
  label,
  unit,
  min,
  max,
  step,
  value,
  onChange,
  onValueCommit,
}: {
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
  onValueCommit?: (v: number) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-between text-sm">
        <span className="font-medium">{label}</span>
        <span className="readout text-muted-foreground">
          {value} {unit}
        </span>
      </div>
      <Slider
        min={min}
        max={max}
        step={step}
        value={[value]}
        onValueChange={([v]) => v !== undefined && onChange(v)}
        onValueCommit={([v]) => v !== undefined && onValueCommit?.(v)}
      />
    </div>
  );
}

function Stat({
  label,
  value,
  tone = "ok",
}: {
  label: string;
  value: string;
  tone?: "ok" | "alert";
}) {
  return (
    <div className="panel px-4 py-2">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("readout text-lg font-semibold", tone === "alert" && "text-destructive")}>
        {value}
      </p>
    </div>
  );
}

function SectionTitle({ title, meta }: { title: string; meta: ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <h2 className="text-lg font-semibold">{title}</h2>
      <span className="readout text-xs text-muted-foreground">{meta}</span>
    </div>
  );
}
