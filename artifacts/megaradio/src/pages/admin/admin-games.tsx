import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  Activity,
  CircleCheck,
  Gamepad2,
  RefreshCw,
  Users,
} from "lucide-react";
import { AdminPage, AdminSection } from "./AdminPage";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const games = {
  classic: "Klasik Okey",
  "101": "101 Okey",
  canak: "Çanak Okey",
  frekans: "Mega Frekans",
};
type Summary = {
  mode: keyof typeof games;
  starts: number;
  lastDay: number;
  lastWeek: number;
  playing: number;
  tables: number;
  occupancy?: [number, number, number, number];
  guests: number;
  completed: number;
  abandoned: number;
  duration: number;
  league?: number;
  radio?: number;
};
type Report = {
  source: "mobile" | "network";
  asOf: string;
  games: Summary[];
};
const fmt = (n: number) => n.toLocaleString("en-GB");
const periods = { lastDay: "24 hours", lastWeek: "7 days", starts: "All time" };
type PlayerReport = {
  id: string;
  hand: string;
  mode: keyof typeof games;
  reason: string;
  created: string;
  reporter: string;
  player: string;
  reporterGuest: boolean;
  playerGuest: boolean;
  reporterName?: string;
  playerName?: string;
};
function ReportQueue() {
  const [expanded, show] = useState(false);
  const reports = useQuery<PlayerReport[]>({
    queryKey: ["/api/admin/games/reports"],
    enabled: expanded,
    gcTime: 0,
    queryFn: async ({ signal }) =>
      (await apiRequest("GET", "/api/admin/games/reports", { signal })).json(),
    refetchInterval: 30000,
    retry: false,
  });
  const review = useMutation({
    mutationFn: (id: string) =>
      apiRequest("POST", "/api/admin/games/reports/" + id + "/review"),
    onSettled: async () => {
      await reports.refetch();
    },
  });
  return (
    <AdminSection
      title="Player reports"
      description="Oldest open reports first, up to 50 at a time. Marking a report reviewed does not suspend an account."
      actions={
        <Button
          variant="outline"
          aria-expanded={expanded}
          onClick={() => show(!expanded)}
        >
          {expanded ? "Hide reports" : "View reports"}
        </Button>
      }
    >
      {expanded && (
        <>
          {reports.isError ? (
            <div role="alert">
              Reports unavailable.{" "}
              <button onClick={() => reports.refetch()}>Retry</button>
            </div>
          ) : reports.isPending ? (
            "Loading reports…"
          ) : !reports.data.length ? (
            "No open reports."
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  {[
                    "Game and hand",
                    "Reported player",
                    "Reported by",
                    "Reason",
                    "Received",
                    "Review",
                  ].map((title) => (
                    <TableHead key={title}>{title}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {reports.data.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      {games[row.mode]}
                      <div className="text-xs text-muted-foreground select-all">
                        {row.hand}
                      </div>
                    </TableCell>
                    <TableCell>
                      {row.playerGuest ? "Guest" : row.playerName || "Account"}
                      <div className="text-xs text-muted-foreground select-all">
                        {row.player}
                      </div>
                    </TableCell>
                    <TableCell>
                      {row.reporterGuest
                        ? "Guest"
                        : row.reporterName || "Account"}
                      <div className="text-xs text-muted-foreground select-all">
                        {row.reporter}
                      </div>
                    </TableCell>
                    <TableCell className="capitalize">{row.reason}</TableCell>
                    <TableCell>
                      {new Date(row.created).toLocaleString("en-GB")}
                    </TableCell>
                    <TableCell>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={review.isPending}
                        onClick={() => review.mutate(row.id)}
                      >
                        Mark reviewed
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {review.isError && (
            <div role="alert">
              Could not mark this report reviewed. Check the refreshed list.
            </div>
          )}
        </>
      )}
    </AdminSection>
  );
}
export default function AdminGames() {
  const [period, choose] = useState<keyof typeof periods>("lastDay");
  const query = useQuery<Report>({
    queryKey: ["/api/admin/games"],
    queryFn: async ({ signal }) =>
      (await apiRequest("GET", "/api/admin/games", { signal })).json(),
    refetchInterval: 15000,
    staleTime: 5000,
    refetchOnWindowFocus: true,
    retry: 1,
  });
  const { data } = query;
  const rows = data?.games ?? [];
  const total = (
    key:
      | "playing"
      | "tables"
      | "starts"
      | "completed"
      | "guests"
      | "lastDay"
      | "lastWeek",
  ) => rows.reduce((n, x) => n + x[key], 0);
  const showOccupancy =
    data?.source === "network" &&
    rows.length > 0 &&
    rows.every((r) => r.occupancy?.length === 4);
  const bySize = [0, 1, 2, 3].map((i) =>
    rows.reduce((n, r) => n + (r.occupancy?.[i] ?? 0), 0),
  );
  const shared = bySize[1] + bySize[2] + bySize[3];
  const cards = [
    {
      icon: Users,
      title: "Playing now",
      value: total("playing"),
      hint: fmt(total("guests")) + " guests",
    },
    {
      icon: Activity,
      title: "Active tables",
      value: total("tables"),
      hint: showOccupancy
        ? fmt(shared) + " with multiple people"
        : "Excludes spectators and bots",
    },
    {
      icon: Gamepad2,
      title: "Hands started",
      value: total("starts"),
      hint: fmt(total("lastDay")) + " in the last 24 hours",
    },
    {
      icon: CircleCheck,
      title: "Hands completed",
      value: total("completed"),
      hint: "All time",
    },
  ];
  const multi = data?.source === "network";
  return (
    <AdminPage
      title="Games"
      description="Player activity and hands played on web and mobile."
      actions={
        <>
          <span className="text-xs text-muted-foreground" role="status">
            {query.isError
              ? "Refresh failed"
              : data
                ? "Updated " +
                  new Date(data.asOf).toLocaleTimeString("en-GB") +
                  " · every 15s"
                : "Connecting…"}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            <RefreshCw
              className={
                "mr-2 size-4 " + (query.isFetching ? "animate-spin" : "")
              }
            />
            Refresh
          </Button>
        </>
      }
    >
      {query.isError ? (
        <AdminSection>
          <div role="alert">
            Game activity is unavailable. Use Refresh to try again.
          </div>
        </AdminSection>
      ) : !data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {cards.map((c) => (
            <div
              key={c.title}
              className="h-28 animate-pulse rounded-xl bg-muted"
            />
          ))}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium text-foreground">
              {multi ? "Web and mobile · Tables and solo" : "Mobile · Solo"}
            </span>
            A shared hand counts once. Inactive connections expire after 75
            seconds.
          </div>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {cards.map(({ icon: Icon, title, value, hint }) => (
              <div className="rounded-xl border bg-card p-4" key={title}>
                <div className="flex items-center justify-between gap-1 text-sm font-medium">
                  <span>{title}</span>
                  <Icon className="size-4 shrink-0 text-muted-foreground" />
                </div>
                <div className="mt-2 text-3xl font-semibold tabular-nums">
                  {fmt(value)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
              </div>
            ))}
          </div>
          {showOccupancy && (
            <AdminSection
              title="Online tables by player count"
              description="Each table counts once. Players include members and guests. Bots, spectators and offline practice are excluded."
              bodyClassName="p-0 sm:p-0"
            >
              <Table className="whitespace-nowrap text-right tabular-nums max-sm:[&_td]:px-2 max-sm:[&_th]:px-2">
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5 text-left">Game</TableHead>
                    {["1 player", "2 players", "3 players", "4 players"].map(
                      (size) => (
                        <TableHead
                          key={size}
                          className="text-right"
                          aria-label={size}
                        >
                          <span className="hidden sm:inline">{size}</span>
                          <span aria-hidden className="sm:hidden">
                            {size[0]}
                          </span>
                        </TableHead>
                      ),
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.mode}>
                      <TableCell className="pl-5 text-left font-medium">
                        {games[r.mode]}
                      </TableCell>
                      {r.occupancy?.map((n, i) => (
                        <TableCell
                          key={i}
                          className={n === 0 ? "text-muted-foreground" : ""}
                        >
                          {fmt(n)}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                  <TableRow className="bg-muted/50 font-semibold">
                    <TableCell className="pl-5 text-left">All games</TableCell>
                    {bySize.map((n, i) => (
                      <TableCell key={i}>{fmt(n)}</TableCell>
                    ))}
                  </TableRow>
                </TableBody>
              </Table>
            </AdminSection>
          )}
          <AdminSection
            title="Hands by game"
            description="A new deal counts once, including a rematch."
            actions={
              <div className="flex gap-1 rounded-lg bg-muted p-1">
                {(Object.keys(periods) as (keyof typeof periods)[]).map((k) => (
                  <Button
                    variant={period === k ? "default" : "ghost"}
                    size="sm"
                    key={k}
                    aria-pressed={period === k}
                    onClick={() => choose(k)}
                  >
                    {periods[k]}
                  </Button>
                ))}
              </div>
            }
          >
            <div className="space-y-4">
              {[...rows]
                .sort((a, b) => b[period] - a[period])
                .map((row) => (
                  <div key={row.mode}>
                    <div className="mb-1.5 flex justify-between text-sm font-medium">
                      <span>{games[row.mode]}</span>
                      <span className="tabular-nums">{fmt(row[period])}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{
                          width:
                            (100 * row[period]) / Math.max(1, total(period)) +
                            "%",
                        }}
                      />
                    </div>
                  </div>
                ))}
            </div>
          </AdminSection>
          <AdminSection
            title="Game details"
            description="Live seats and tables, followed by all-time hand totals."
            bodyClassName="p-0 sm:p-0"
          >
            <Table className="whitespace-nowrap text-right tabular-nums">
              <TableHeader>
                <TableRow>
                  {[
                    "Game",
                    "Playing",
                    "Guests",
                    "Tables",
                    "Started",
                    "Finished",
                    "Left early",
                    "Avg. finish",
                    ...(multi ? ["Ranked", "With radio"] : []),
                  ].map((title, i) => (
                    <TableHead
                      key={title}
                      className={i ? "text-right" : "text-left pl-5"}
                    >
                      {title}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.mode}>
                    <TableCell className="pl-5 text-left font-medium">
                      {games[r.mode]}
                    </TableCell>
                    <TableCell className="font-semibold">
                      {fmt(r.playing)}
                    </TableCell>
                    <TableCell>{fmt(r.guests)}</TableCell>
                    <TableCell>{fmt(r.tables)}</TableCell>
                    <TableCell>{fmt(r.starts)}</TableCell>
                    <TableCell>{fmt(r.completed)}</TableCell>
                    <TableCell>{fmt(r.abandoned)}</TableCell>
                    <TableCell>
                      {r.completed
                        ? Math.floor(r.duration / 60) +
                          "m " +
                          (r.duration % 60) +
                          "s"
                        : "—"}
                    </TableCell>
                    {multi && (
                      <>
                        <TableCell>
                          {r.mode === "frekans" ? "—" : fmt(r.league ?? 0)}
                        </TableCell>
                        <TableCell>
                          {r.mode === "frekans" ? "—" : fmt(r.radio ?? 0)}
                        </TableCell>
                      </>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </AdminSection>
          {data.source === "network" && <ReportQueue />}
        </>
      )}
    </AdminPage>
  );
}
