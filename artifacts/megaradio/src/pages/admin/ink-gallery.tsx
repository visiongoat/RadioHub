import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Droplet, Pause, Play, Volume2, VolumeX, Waves } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { AdminPage, AdminSection } from "./AdminPage";
import { categories, figures, figuresIn, radioSheetStart, type Category } from "./ink/catalog";
import inkSheet from "./ink/figures.webp";
import colourSheet from "./ink/colour-figures.webp";
import radioSheet from "./ink/radio.webp";
import colourRadioSheet from "./ink/colour-radio.webp";
import { createInkPreview, type Illusion } from "./ink/preview";

type Figure = (typeof figures)[number];

function thumbnail(id: number, mode: Illusion) {
  const radio = id >= radioSheetStart;
  const columns = radio ? 4 : 9;
  const rows = radio ? 4 : 8;
  const sheet = radio ? (mode === "ink" ? radioSheet : colourRadioSheet) : (mode === "ink" ? inkSheet : colourSheet);
  const tile = id - (radio ? radioSheetStart : 1);
  return {
    backgroundImage: "url(" + sheet + ")",
    backgroundSize: `${columns * 100}% ${rows * 100}%`,
    backgroundPosition: `${((tile % columns) * 100) / (columns - 1)}% ${(Math.floor(tile / columns) * 100) / (rows - 1)}%`,
  };
}

interface PreviewProps {
  figure: Figure;
  move: (offset: number) => void;
  mode: Illusion;
  onModeChange: (mode: Illusion) => void;
}

function Preview({ figure, move, mode, onModeChange }: PreviewProps) {
  const ink = useRef<HTMLCanvasElement>(null);
  const colour = useRef<HTMLCanvasElement>(null);
  const player = useRef<ReturnType<typeof createInkPreview> | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [soundError, setSoundError] = useState(false);
  const [sound, setSound] = useState(false);
  const [playing, setPlaying] = useState(() => !window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  useEffect(() => {
    const preview = createInkPreview({ ink: ink.current!, colour: colour.current! }, figures[0].id, setUnavailable, () => {
      setSound(false);
      setSoundError(true);
    });
    player.current = preview;
    return () => {
      player.current = null;
      preview.dispose();
    };
  }, []);
  useEffect(() => player.current?.setMode(mode), [mode]);
  useEffect(() => player.current?.select(figure.id), [figure.id]);
  useEffect(() => player.current?.setPlaying(playing), [playing]);

  const soundAction = sound ? "Mute preview" : "Unmute preview";
  const playAction = playing ? "Pause preview" : "Play preview";

  return (
    <AdminSection className="min-w-0" bodyClassName="p-0 sm:p-0">
      <Tabs value={mode} onValueChange={(value) => onModeChange(value as Illusion)}>
        <div className="border-b border-border px-3 py-2 sm:px-5 sm:py-3.5">
          <TabsList aria-label="Gallery illusion" className="grid w-full grid-cols-2">
            <TabsTrigger value="ink" className="gap-1.5 px-2">
              <Droplet className="size-4" aria-hidden="true" />
              Illusion 1
            </TabsTrigger>
            <TabsTrigger value="colour" className="gap-1.5 px-2">
              <Waves className="size-4" aria-hidden="true" />
              Illusion 2
            </TabsTrigger>
          </TabsList>
        </div>
        <div className="flex items-center gap-3 p-3 sm:gap-5 sm:p-4 lg:flex-col lg:p-5">
          <div
            className="aspect-square w-[min(36%,calc(100%_-_11.5rem))] max-w-48 shrink-0 overflow-hidden rounded-lg bg-muted lg:w-full lg:max-w-none"
            style={thumbnail(figure.id, mode)}
          >
            <TabsContent forceMount value="ink" aria-hidden={mode !== "ink"} className="mt-0 size-full data-[state=inactive]:hidden">
              <canvas ref={ink} width={420} height={420} aria-label={figure.name + " ink preview"} className="invisible block size-full" />
            </TabsContent>
            <TabsContent forceMount value="colour" aria-hidden={mode !== "colour"} className="mt-0 size-full data-[state=inactive]:hidden">
              <canvas
                ref={colour}
                width={420}
                height={420}
                aria-label={figure.name + " colour flow preview"}
                className="invisible block size-full"
              />
            </TabsContent>
          </div>
          <div className="flex min-w-0 flex-1 flex-col items-center gap-3 text-center lg:w-full lg:gap-4">
            <h2 className="text-lg font-semibold leading-tight tracking-tight sm:text-xl" aria-live="polite" aria-atomic="true">
              {figure.name}
            </h2>
            <div
              role="group"
              aria-label="Preview controls"
              className="flex items-center justify-center gap-1 sm:gap-2 lg:gap-1.5 xl:gap-2"
              onKeyDown={(event) => {
                if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                  event.preventDefault();
                  move(event.key === "ArrowLeft" ? -1 : 1);
                }
              }}
            >
              <Button
                size="icon"
                variant="outline"
                className="border-border hover:bg-muted hover:text-foreground"
                aria-label="Previous figure"
                title="Previous figure"
                onClick={() => move(-1)}
              >
                <ChevronLeft />
              </Button>
              <Button
                size="icon"
                aria-label={playAction}
                title={playAction}
                disabled={unavailable}
                onClick={() => setPlaying((value) => !value)}
              >
                {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
              </Button>
              <Button
                variant="outline"
                aria-label={soundAction}
                title={soundAction}
                disabled={unavailable}
                className="w-10 border-border p-0 hover:bg-muted hover:text-foreground sm:w-24"
                onClick={() => {
                  setSoundError(false);
                  setSound(!sound);
                  player.current?.setSound(!sound);
                }}
              >
                {sound ? <Volume2 /> : <VolumeX />}
                <span className="hidden sm:inline">{sound ? "Mute" : "Unmute"}</span>
              </Button>
              <Button
                size="icon"
                variant="outline"
                className="border-border hover:bg-muted hover:text-foreground"
                aria-label="Next figure"
                title="Next figure"
                onClick={() => move(1)}
              >
                <ChevronRight />
              </Button>
            </div>
            {unavailable ? (
              <p role="status" className="text-sm text-muted-foreground">
                Showing stills. Live preview requires WebGL.
              </p>
            ) : soundError ? (
              <p role="status" className="text-sm text-muted-foreground">
                Audio unavailable. Try enabling sound again.
              </p>
            ) : null}
          </div>
        </div>
      </Tabs>
    </AdminSection>
  );
}

export default function AdminInkGallery() {
  const [mode, setMode] = useState<Illusion>("ink");
  const [category, setCategory] = useState<Category>("All");
  const [selected, setSelected] = useState(figures[0]);
  const visible = figuresIn(category);
  const tiles = useRef(new Map<number, HTMLButtonElement>());

  function filter(next: Category) {
    const results = figuresIn(next);
    setCategory(next);
    if (!results.includes(selected)) setSelected(results[0]);
  }

  function move(offset: number) {
    const next = visible[(visible.indexOf(selected) + visible.length + offset) % visible.length];
    setSelected(next);
    tiles.current.get(next.id)?.scrollIntoView({ block: "nearest" });
  }

  return (
    <AdminPage title="Ink Gallery" description="Select a figure to see how it moves to the sample track.">
      <div className="grid items-start gap-2 lg:grid-cols-[minmax(288px,32%)_minmax(0,1fr)] lg:gap-6">
        <div className="sticky top-0 z-10 min-w-0 bg-background py-2 lg:top-5 lg:py-0">
          <Preview figure={selected} move={move} mode={mode} onModeChange={setMode} />
        </div>
        <Tabs value={category} onValueChange={(value) => filter(value as Category)} className="min-w-0">
          <AdminSection
            title={"Figures (" + visible.length + ")"}
            actions={
              <TabsList aria-label="Figure category" className="h-auto max-w-full flex-wrap justify-start">
                {categories.map((group) => (
                  <TabsTrigger key={group} value={group} className="px-1.5 text-xs sm:px-2 sm:text-[13px] 2xl:px-3 2xl:text-sm">
                    {group}
                  </TabsTrigger>
                ))}
              </TabsList>
            }
            bodyClassName="p-3 sm:p-5"
          >
            <TabsContent
              key={category}
              value={category}
              className="mt-0 grid grid-cols-2 min-[370px]:grid-cols-3 gap-x-3 gap-y-4 sm:grid-cols-[repeat(auto-fill,minmax(106px,1fr))] sm:gap-4"
            >
              {visible.map((figure) => (
                <button
                  key={figure.id}
                  type="button"
                  aria-pressed={figure === selected}
                  ref={(element) => {
                    if (element) tiles.current.set(figure.id, element);
                    else tiles.current.delete(figure.id);
                  }}
                  onClick={() => setSelected(figure)}
                  className="group min-w-0 scroll-mt-64 self-start sm:scroll-mt-80 rounded-lg text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 lg:scroll-mt-5"
                >
                  <span
                    style={thumbnail(figure.id, mode)}
                    className={cn(
                      "block aspect-square w-full rounded-lg bg-muted transition-shadow",
                      selected === figure
                        ? "ring-2 ring-blue-500 ring-offset-2"
                        : "group-hover:ring-2 group-hover:ring-border group-hover:ring-offset-2",
                    )}
                  />
                  <span className="mt-2 block break-words text-[13px] font-medium leading-4 sm:text-sm">{figure.name}</span>
                </button>
              ))}
            </TabsContent>
          </AdminSection>
        </Tabs>
      </div>
    </AdminPage>
  );
}
