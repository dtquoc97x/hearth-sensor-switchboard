import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { commandParameters, formatCommandStatus, telemetryRows } from "@/lib/device-history";
import {
  assignDeviceOwner,
  getConn,
  getDevice,
  getTelemetry,
  listCommands,
  listUsers,
  useServerConn,
  type ServerCommand,
  type ServerDevice,
  type ServerUser,
  type TelemetryItem,
} from "@/lib/server-api";

export const Route = createFileRoute("/devices/$uid")({
  beforeLoad: () => {
    if (getConn().token) return;
    throw redirect({ to: "/server" });
  },
  component: DeviceDetailPage,
});

const PAGE_SIZE = 20;

function DeviceDetailPage() {
  const { uid } = Route.useParams();
  const { conn } = useServerConn();
  const isAdmin = conn.role === "admin";
  const [device, setDevice] = useState<ServerDevice | null>(null);
  const [commands, setCommands] = useState<ServerCommand[]>([]);
  const [items, setItems] = useState<TelemetryItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState<"received" | "sent">("received");
  const [users, setUsers] = useState<ServerUser[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const telemetryRequest = useRef(0);
  const deviceRequest = useRef(0);

  const loadDevice = async () => {
    const request = ++deviceRequest.current;
    setBusy(true);
    try {
      const nextDevice = await getDevice(uid);
      const nextCommands = await listCommands(uid);
      if (request !== deviceRequest.current) return;
      setDevice(nextDevice);
      setCommands(nextCommands);
      setErr("");
    } catch (error) {
      if (request !== deviceRequest.current) return;
      setDevice(null);
      setCommands([]);
      setErr((error as Error).message);
    } finally {
      if (request === deviceRequest.current) setBusy(false);
    }
  };

  const loadTelemetry = async (nextPage: number) => {
    const request = ++telemetryRequest.current;
    try {
      const result = await getTelemetry(uid, nextPage, PAGE_SIZE);
      if (request !== telemetryRequest.current) return;
      setItems(result.items);
      setTotal(result.total);
      setPage(result.page);
      setErr("");
    } catch (error) {
      if (request !== telemetryRequest.current) return;
      setItems([]);
      setTotal(0);
      setErr((error as Error).message);
    }
  };

  useEffect(() => {
    setDevice(null);
    setCommands([]);
    setItems([]);
    setTotal(0);
    setPage(1);
    setErr("");
    void loadDevice();
    void loadTelemetry(1);
    if (isAdmin)
      listUsers()
        .then(setUsers)
        .catch(() => setUsers([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, isAdmin]);

  const assignOwner = async (ownerId: string | null) => {
    setBusy(true);
    try {
      setDevice(await assignDeviceOwner(uid, ownerId));
      setErr("");
    } catch (error) {
      setErr((error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const rows = telemetryRows(items);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <main className="mx-auto flex min-h-screen max-w-7xl flex-col gap-6 px-4 py-6 md:px-8 md:py-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link
            to="/devices"
            className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" /> Devices
          </Link>
          <h1 className="mt-2 text-4xl font-bold tracking-tight">{device?.name ?? `UID ${uid}`}</h1>
          <p className="readout mt-1 text-sm text-muted-foreground">
            UID {uid} · {device?.status ?? "unknown"}
            {device?.last_seen_at ? ` · seen ${device.last_seen_at}` : ""}
          </p>
        </div>
        {isAdmin && device && (
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Owner
            <select
              value={device.owner_id ?? ""}
              disabled={busy}
              onChange={(e) => assignOwner(e.target.value || null)}
              className="rounded-md border bg-background px-2 py-1.5 text-sm"
            >
              <option value="">Chưa gán</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.username} ({u.role})
                </option>
              ))}
            </select>
          </label>
        )}
      </header>

      {err && <p className="text-sm text-destructive">{err}</p>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <Button
            variant={tab === "received" ? "default" : "outline"}
            size="sm"
            onClick={() => setTab("received")}
          >
            Dữ liệu nhận
          </Button>
          <Button
            variant={tab === "sent" ? "default" : "outline"}
            size="sm"
            onClick={() => setTab("sent")}
          >
            Lệnh gửi
          </Button>
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadDevice()} disabled={busy}>
          <RefreshCw /> Làm mới
        </Button>
      </div>

      {tab === "received" ? (
        <section className="panel flex flex-col gap-4 p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Dữ liệu nhận</h2>
            <span className="readout text-xs text-muted-foreground">{total} bản ghi</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-2">Nhận lúc</th>
                  <th>Thời gian thiết bị</th>
                  <th>Trường</th>
                  <th>Giá trị</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-3 text-muted-foreground">
                      Chưa có dữ liệu.
                    </td>
                  </tr>
                )}
                {rows.map((row, index) => (
                  <tr key={`${row.time}-${row.entity}-${index}`} className="border-t">
                    <td className="readout py-2 text-muted-foreground">{row.time}</td>
                    <td className="readout text-xs text-muted-foreground">
                      {items[index]?.ts ?? "—"}
                    </td>
                    <td>{row.entity}</td>
                    <td className="readout">{row.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-end gap-2">
            <Button
              size="sm"
              variant="ghost"
              disabled={page <= 1}
              onClick={() => void loadTelemetry(page - 1)}
            >
              <ChevronLeft /> Trước
            </Button>
            <span className="readout text-xs text-muted-foreground">
              {page} / {pages}
            </span>
            <Button
              size="sm"
              variant="ghost"
              disabled={page >= pages}
              onClick={() => void loadTelemetry(page + 1)}
            >
              Sau <ChevronRight />
            </Button>
          </div>
        </section>
      ) : (
        <section className="panel flex flex-col gap-4 p-6">
          <h2 className="text-lg font-semibold">Lệnh gửi</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-2">Tạo lúc</th>
                  <th>Lệnh</th>
                  <th>Tham số</th>
                  <th>Trạng thái</th>
                  <th>Ack</th>
                  <th>Lỗi</th>
                </tr>
              </thead>
              <tbody>
                {commands.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-3 text-muted-foreground">
                      Chưa có lệnh.
                    </td>
                  </tr>
                )}
                {commands.map((command) => {
                  const status = formatCommandStatus(command.status);
                  return (
                    <tr key={command.id} className="border-t">
                      <td className="readout py-2 text-muted-foreground">{command.created_at}</td>
                      <td>{command.command}</td>
                      <td className="readout text-xs">{commandParameters(command)}</td>
                      <td>
                        <span
                          className={cn(
                            "readout rounded-full border px-2 py-0.5 text-[0.65rem] uppercase",
                            status.tone === "on" && "border-signal/50 text-signal",
                            status.tone === "alert" && "border-destructive/60 text-destructive",
                            status.tone === "off" && "text-muted-foreground",
                          )}
                        >
                          {status.label}
                        </span>
                      </td>
                      <td className="readout text-xs text-muted-foreground">
                        {command.acked_at ?? "—"}
                      </td>
                      <td className="text-xs text-destructive">{command.error ?? ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
