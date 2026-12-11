import { useId, useState, type ReactNode } from "react";
import { Power, Settings2 } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import type { Relay } from "@/lib/iot";

export function RelayCard({
  title,
  channel,
  relay,
  visual,
  watts,
  autoLabel,
  onToggle,
  onAutoChange,
  children,
  config,
}: {
  title: string;
  channel: string;
  relay: Relay;
  visual: ReactNode;
  watts: number;
  autoLabel: string;
  onToggle: () => void;
  onAutoChange: (auto: boolean) => void;
  /** Always-visible control: fan speed or light brightness. */
  children: ReactNode;
  /** Thresholds, sources and the auto switch, revealed by the settings button. */
  config: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const configId = useId();

  return (
    <Collapsible asChild open={open} onOpenChange={setOpen}>
      <section
        className={cn(
          "panel flex flex-col gap-3 p-2 transition-shadow duration-500",
          relay.on && "panel-on",
        )}
      >
        <header className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="readout text-[0.65rem] uppercase tracking-widest text-muted-foreground">
              {channel}
            </p>
            <h2 className="mt-0.5 truncate text-lg font-semibold">{title}</h2>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {relay.auto && (
              <span className="readout rounded-full border border-signal/40 px-2 py-0.5 text-[0.65rem] uppercase text-signal">
                Auto
              </span>
            )}
            <span
              className={cn(
                "readout rounded-full border px-2 py-0.5 text-[0.65rem] uppercase",
                relay.on ? "border-signal/50 text-signal" : "text-muted-foreground",
              )}
            >
              {relay.on ? "Closed · On" : "Open · Off"}
            </span>
            <CollapsibleTrigger asChild>
              <button
                type="button"
                aria-expanded={open}
                aria-controls={configId}
                aria-label={`Show ${title} settings`}
                className={cn(
                  "rounded-full border bg-card p-1.5 text-muted-foreground transition-colors hover:text-foreground",
                  open && "border-signal/40 text-signal",
                )}
              >
                <Settings2 className="size-3.5" />
              </button>
            </CollapsibleTrigger>
          </div>
        </header>

        <div className="flex items-center gap-4">
          <div className="grid size-16 shrink-0 place-items-center rounded-full border bg-surface">
            {visual}
          </div>
          <div className="flex flex-1 flex-col">
            <span className="readout text-2xl font-semibold">{watts.toFixed(1)}</span>
            <span className="text-xs text-muted-foreground">watts drawn</span>
          </div>
          <button
            type="button"
            onClick={onToggle}
            aria-label={`Turn ${title} ${relay.on ? "off" : "on"}`}
            title={
              relay.auto ? "Device automation is on; this still switches the relay" : undefined
            }
            className={cn(
              "grid size-12 place-items-center rounded-full border-2 transition-all duration-300",
              relay.on
                ? "border-signal bg-signal text-primary-foreground shadow-[var(--shadow-glow)]"
                : "border-border bg-secondary text-muted-foreground hover:border-signal/60 hover:text-foreground",
            )}
          >
            <Power className="size-5" />
          </button>
        </div>

        {children}

        <CollapsibleContent id={configId}>
          <div className="mt-1 flex flex-col gap-4 border-t pt-3">
            {config}
            <label className="flex items-center justify-between gap-4">
              <span>
                <span className="block text-sm font-medium">Auto mode</span>
                <span className="block text-xs text-muted-foreground">{autoLabel}</span>
              </span>
              <Switch checked={relay.auto} onCheckedChange={onAutoChange} />
            </label>
          </div>
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
}
