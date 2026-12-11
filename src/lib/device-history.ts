import type { ServerCommand, TelemetryItem } from "@/lib/server-api";

export type HistoryTone = "on" | "off" | "alert";

export function formatCommandStatus(status: string): { label: string; tone: HistoryTone } {
  switch (status) {
    case "success":
      return { label: "Thành công", tone: "on" };
    case "failed":
      return { label: "Thất bại", tone: "alert" };
    case "timeout":
      return { label: "Quá hạn", tone: "alert" };
    case "acknowledged":
      return { label: "Đã xác nhận", tone: "on" };
    case "published":
      return { label: "Đã gửi", tone: "off" };
    case "pending":
      return { label: "Đang chờ", tone: "off" };
    default:
      return { label: status || "Không rõ", tone: "off" };
  }
}

export function telemetryRows(
  items: TelemetryItem[],
): { time: string; entity: string; value: string }[] {
  return items.map((item) => ({
    time: item.received_at,
    entity: item.entity_name,
    value: typeof item.value === "string" ? item.value : JSON.stringify(item.value),
  }));
}

export function commandParameters(command: ServerCommand): string {
  return JSON.stringify(command.parameters ?? {});
}
