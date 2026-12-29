import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminInkGallery from "../src/pages/admin/ink-gallery";
import { figures, figuresIn } from "../src/pages/admin/ink/catalog";

const player = vi.hoisted(() => ({
  select: vi.fn(),
  setMode: vi.fn(),
  setPlaying: vi.fn(),
  setSound: vi.fn(),
  dispose: vi.fn(),
}));

vi.mock("../src/pages/admin/ink/preview", () => ({ createInkPreview: () => player }));

const button = (name: string) => screen.getByRole("button", { name });
const open = (category: string) => fireEvent.mouseDown(screen.getByRole("tab", { name: category }), { button: 0 });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});
afterEach(() => vi.unstubAllGlobals());

describe("admin ink gallery", () => {
  it("uses every brush exactly once, with the Mega note first", () => {
    expect(figures[0].id).toBe(65);
    expect(figures.map((figure) => figure.id).sort((a, b) => a - b)).toEqual(Array.from({ length: 81 }, (_, i) => i + 1));
    expect(figuresIn("Animals")).toHaveLength(28);
    expect(figuresIn("Nature")).toHaveLength(20);
    expect(figuresIn("Objects")).toHaveLength(16);
    expect(figuresIn("Radio")).toHaveLength(16);
  });

  it("uses the listening intro and all fifteen studio brushes on both radio sheets", () => {
    render(<AdminInkGallery />);
    open("Radio");
    const tile = (name: string) => button(name).querySelector("span")!.style;
    expect(player.select).toHaveBeenLastCalledWith(66);
    expect(tile("Listening ear").backgroundPosition).toBe("0% 0%");
    expect(tile("World radio").backgroundPosition).toBe("100% 100%");
    const sheet = tile("Broadcast tower").backgroundImage;
    fireEvent.click(button("Broadcast tower"));
    expect(player.select).toHaveBeenLastCalledWith(68);
    open("Illusion 2");
    expect(button("Broadcast tower")).toHaveAttribute("aria-pressed", "true");
    expect(tile("Broadcast tower").backgroundImage).not.toBe(sheet);
    fireEvent.click(button("Next figure"));
    expect(player.select).toHaveBeenLastCalledWith(69);
  });

  it("keeps the active figure in view and steps only through the filtered selection", () => {
    render(<AdminInkGallery />);
    expect(button("Mega note")).toHaveAttribute("aria-pressed", "true");
    open("Nature");
    expect(within(screen.getByRole("tabpanel", { name: "Nature" })).getAllByRole("button")).toHaveLength(20);
    expect(button("Whirlpool")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(button("Previous figure"));
    expect(button("Droplet")).toHaveAttribute("aria-pressed", "true");
    fireEvent.keyDown(button("Previous figure"), { key: "ArrowRight" });
    expect(player.select).toHaveBeenLastCalledWith(2);
    fireEvent.click(button("Maple"));
    open("All");
    expect(button("Maple")).toHaveAttribute("aria-pressed", "true");
    open("Animals");
    expect(player.select).toHaveBeenLastCalledWith(1);
    expect(screen.queryByRole("button", { name: "Maple" })).not.toBeInTheDocument();
  });

  it("starts muted, keeps sound independent of play and releases the preview when navigating away", () => {
    const { unmount } = render(<AdminInkGallery />);
    expect(player.setPlaying).toHaveBeenCalledWith(true);
    expect(player.setSound).not.toHaveBeenCalled();
    fireEvent.click(button("Unmute preview"));
    expect(player.setSound).toHaveBeenCalledWith(true);
    fireEvent.click(button("Pause preview"));
    fireEvent.click(button("Next figure"));
    expect(player.setPlaying).toHaveBeenLastCalledWith(false);
    expect(player.setSound).toHaveBeenCalledTimes(1);
    fireEvent.click(button("Play preview"));
    fireEvent.click(button("Mute preview"));
    expect(player.setPlaying).toHaveBeenLastCalledWith(true);
    expect(player.setSound).toHaveBeenLastCalledWith(false);
    unmount();
    expect(player.dispose).toHaveBeenCalledOnce();
  });

  it("switches the live preview and stills together without changing the filter, playback or selection", () => {
    render(<AdminInkGallery />);
    expect(screen.getByRole("tab", { name: "Illusion 1" })).toHaveAttribute("aria-selected", "true");
    open("Animals");
    fireEvent.click(button("Dolphin"));
    fireEvent.click(button("Unmute preview"));
    fireEvent.click(button("Pause preview"));
    const thumbnail = () => button("Dolphin").querySelector("span")!.style.backgroundImage;
    const ink = thumbnail();
    open("Illusion 2");
    expect(screen.getByRole("tab", { name: "Illusion 2" })).toHaveAttribute("aria-selected", "true");
    expect(player.setMode).toHaveBeenLastCalledWith("colour");
    expect(screen.getByRole("tabpanel", { name: "Illusion 2" })).toContainElement(screen.getByLabelText("Dolphin colour flow preview"));
    expect(button("Play preview")).toBeEnabled();
    expect(button("Mute preview")).toBeEnabled();
    expect(thumbnail()).not.toBe(ink);
    expect(button("Dolphin")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("tab", { name: "Animals" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(button("Next figure"));
    expect(button("Manta ray")).toHaveAttribute("aria-pressed", "true");
    open("Illusion 1");
    expect(player.setMode).toHaveBeenLastCalledWith("ink");
    expect(thumbnail()).toBe(ink);
    expect(button("Manta ray")).toHaveAttribute("aria-pressed", "true");
    expect(player.setSound).toHaveBeenCalledOnce();
    expect(player.dispose).not.toHaveBeenCalled();
  });

  it("respects reduced motion until the user presses play", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    render(<AdminInkGallery />);
    expect(player.setPlaying).toHaveBeenCalledWith(false);
    expect(button("Play preview")).toBeEnabled();
  });
});
