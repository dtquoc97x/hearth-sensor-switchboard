import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RelayCard } from "@/components/dashboard/RelayCard";

const relay = { on: false, auto: false, level: 2 };

function renderCard() {
  return render(
    <RelayCard
      title="Ceiling Fan"
      channel="Relay · Living room"
      relay={relay}
      visual={null}
      watts={123.4}
      autoLabel="Runs above 28 °C"
      onToggle={() => {}}
      onAutoChange={() => {}}
      config={<p>threshold config</p>}
    >
      <p>speed control</p>
    </RelayCard>,
  );
}

describe("RelayCard", () => {
  it("keeps speed control visible and hides config until asked", () => {
    renderCard();
    expect(screen.getByText("speed control")).toBeInTheDocument();
    expect(screen.queryByText("threshold config")).toBeNull();
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("shows config and auto switch after clicking settings", () => {
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: /show ceiling fan settings/i }));
    expect(screen.getByText("threshold config")).toBeInTheDocument();
    expect(screen.getByText("Runs above 28 °C")).toBeInTheDocument();
    expect(screen.getByRole("switch")).toBeInTheDocument();
  });
});

describe("RelayCard power button", () => {
  it("stays clickable while device automation is on", () => {
    render(
      <RelayCard
        title="Main Light"
        channel="Relay · Living room"
        relay={{ on: false, auto: true, level: 70 }}
        visual={null}
        watts={0}
        autoLabel="Device switches below 150 lx"
        onToggle={() => {}}
        onAutoChange={() => {}}
        config={null}
      >
        <p>brightness</p>
      </RelayCard>,
    );
    const button = screen.getByRole("button", { name: /turn main light on/i });
    expect(button).toBeEnabled();
  });
});
