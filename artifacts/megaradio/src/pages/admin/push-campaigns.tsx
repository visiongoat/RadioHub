import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { ACTIVE_SITEMAP_LANGUAGES } from "@workspace/seo-shared/seo-config";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { apiRequest } from "@/lib/queryClient";
import { AdminPage, AdminSection } from "./AdminPage";

type Message = { title: string; body: string };
type Platform = "ios" | "android";
type PlatformFilter = Platform | "all";
type Draft = { name: string; fallbackLanguage: string; translations: Record<string, Message>; stationId: string | null };
type Campaign = Draft & {
  id: string;
  state: "draft" | "scheduled" | "sending" | "sent" | "failed" | "uncertain" | "cancelled";
  createdAt: string;
  scheduledAt: string | null;
  targetDeviceIds: string[];
  targetCount?: number;
  audienceLanguage?: string | null;
  audiencePlatform?: PlatformFilter | null;
  openedCount?: number;
  providerAcceptedCount?: number;
  providerFailedCount?: number;
  providerPendingCount?: number;
  providerExpiredCount?: number;
  acceptedCount: number;
  failedCount: number;
  uncertainCount: number;
};
type Target = { id: string; label: string; platform: Platform; language: string };
type Audiences = {
  platforms?: { platform: Platform; language: string | null; devices: number }[];
  languages: { language: string; devices: number }[];
  unknown: number;
};
type Data = { campaigns: Campaign[]; targets: Target[]; audiences?: Audiences };

const path = "/api/admin/push-campaigns";
const queryKey = [path] as const;
const emptyMessage = (): Message => ({ title: "", body: "" });
const emptyDraft = (): Draft => ({ name: "", fallbackLanguage: "en", translations: { en: emptyMessage() }, stationId: null });
const languages = new Intl.DisplayNames(["en"], { type: "language" });
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const dateLabel = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const labels: Record<Campaign["state"], string> = {
  draft: "Draft", scheduled: "Scheduled", sending: "Sending", sent: "Sent to provider",
  failed: "Failed", uncertain: "Send unconfirmed", cancelled: "Cancelled",
};
const selectClass = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";
const platformLabels: Record<PlatformFilter, string> = { all: "iOS and Android", ios: "iOS", android: "Android" };

function errorMessage(error: Error) {
  try {
    const message = JSON.parse(error.message.slice(error.message.indexOf("{"))).error;
    if (typeof message === "string") return message;
  } catch { /* The request failed before a structured response. */ }
  return "Could not complete the request.";
}

function CampaignEditor({ campaign, close }: { campaign?: Campaign; close: () => void }) {
  const client = useQueryClient();
  const [form, setForm] = useState<Draft>(() => campaign ?? emptyDraft());
  const [locale, setLocale] = useState(form.fallbackLanguage);
  const [newLocale, setNewLocale] = useState("");
  const message = form.translations[locale];
  const locales = Object.keys(form.translations);
  const save = useMutation({
    mutationFn: async () => {
      const { name, translations, fallbackLanguage, stationId } = form;
      await apiRequest(campaign ? "PUT" : "POST", campaign ? `${path}/${campaign.id}` : path, {
        body: { name, translations, fallbackLanguage, stationId: stationId?.trim() || null },
      });
    },
    onSuccess: async () => { await client.invalidateQueries({ queryKey }); close(); },
  });
  const changeMessage = (changes: Partial<Message>) => setForm(current => ({
    ...current, translations: { ...current.translations, [locale]: { ...current.translations[locale], ...changes } },
  }));
  function addLanguage() {
    if (!newLocale || Object.hasOwn(form.translations, newLocale)) return;
    setForm(current => ({ ...current, translations: { ...current.translations, [newLocale]: emptyMessage() } }));
    setLocale(newLocale);
    setNewLocale("");
  }
  function removeLanguage() {
    if (locale === form.fallbackLanguage) return;
    const translations = { ...form.translations };
    delete translations[locale];
    setForm(current => ({ ...current, translations }));
    setLocale(form.fallbackLanguage);
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate();
  }

  return <AdminSection title={campaign ? "Edit draft" : "New campaign"}>
    <form className="space-y-4" onSubmit={submit}>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="space-y-1 text-sm font-medium">Campaign name
          <Input required maxLength={100} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} />
        </label>
        <label className="space-y-1 text-sm font-medium">Station ID or slug (optional)
          <Input maxLength={128} pattern="(?:[a-zA-Z0-9_]|-)+" placeholder="Opens Notifications when blank"
            value={form.stationId ?? ""} onChange={event => setForm({ ...form, stationId: event.target.value })} />
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="space-y-1 text-sm font-medium">Message language
          <select className={selectClass} value={locale} onChange={event => setLocale(event.target.value)}>
            {locales.map(code => <option value={code} key={code}>{languages.of(code)}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium">Fallback language
          <select className={selectClass} value={form.fallbackLanguage} onChange={event => setForm({ ...form, fallbackLanguage: event.target.value })}>
            {locales.map(code => <option value={code} key={code}>{languages.of(code)}</option>)}
          </select>
        </label>
        <div className="flex items-end gap-2">
          <label className="min-w-0 flex-1 space-y-1 text-sm font-medium">Add translation
            <select className={selectClass} value={newLocale} onChange={event => setNewLocale(event.target.value)}>
              <option value="">Select language</option>
              {ACTIVE_SITEMAP_LANGUAGES.filter(code => !locales.includes(code)).map(code => <option value={code} key={code}>{languages.of(code)}</option>)}
            </select>
          </label>
          <Button type="button" variant="outline" disabled={!newLocale || locales.length >= 20} onClick={addLanguage}>Add</Button>
        </div>
      </div>
      <label className="block space-y-1 text-sm font-medium">Push title
        <Input required maxLength={80} value={message.title} onChange={event => changeMessage({ title: event.target.value })} />
      </label>
      <label className="block space-y-1 text-sm font-medium">Push message
        <Textarea required maxLength={240} value={message.body} onChange={event => changeMessage({ body: event.target.value })} />
      </label>
      {(message.title || message.body) && <div className="max-w-sm rounded-lg border p-3 text-sm" aria-label="Notification preview">
        <p className="text-xs text-muted-foreground">MegaRadio · {languages.of(locale)}</p>
        <p className="mt-1 break-words font-medium">{message.title}</p>
        <p className="whitespace-pre-wrap break-words text-muted-foreground">{message.body}</p>
      </div>}
      {locale !== form.fallbackLanguage && <Button type="button" size="sm" variant="ghost" onClick={removeLanguage}>Remove this translation</Button>}
      {save.isError && <p role="alert" className="text-sm text-destructive">{errorMessage(save.error)}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending || Object.values(form.translations).some(copy => !copy.title.trim() || !copy.body.trim())}>Save draft</Button>
        <Button type="button" variant="outline" onClick={close}>Close</Button>
      </div>
    </form>
  </AdminSection>;
}

function ScheduleCampaign({ campaign, targets, audiences, close }: {
  campaign: Campaign; targets: Target[]; audiences?: Audiences; close: () => void;
}) {
  const client = useQueryClient();
  const [selected, setSelected] = useState<string[]>([]);
  const [test, setTest] = useState(true);
  const [platform, setPlatform] = useState<PlatformFilter>("all");
  const [language, setLanguage] = useState("");
  const [when, setWhen] = useState("");
  const [review, setReview] = useState<{ now: boolean; count: number } | null>(null);
  const languageOptions = Object.keys(campaign.translations).filter(code => /^[a-z]{2,3}$/.test(code));
  const byPlatform = (audiences?.platforms ?? []).filter(row => platform === "all" || row.platform === platform);
  const matching = byPlatform.filter(row => !language || row.language === language);
  const deviceCount = test ? selected.length : matching.reduce((total, row) => total + row.devices, 0);
  const fallbackCount = matching.filter(row => !row.language || !Object.hasOwn(campaign.translations, row.language))
    .reduce((total, row) => total + row.devices, 0);
  const deviceLabel = `${deviceCount.toLocaleString()} ${deviceCount === 1 ? "device" : "devices"}`;
  const audienceLabel = [platformLabels[platform], language ? `${languages.of(language)} app language` : "any app language"].join(" · ");
  const schedule = useMutation({
    mutationFn: ({ now, count }: { now: boolean; count: number }) => apiRequest("POST", `${path}/${campaign.id}/schedule`, {
      body: {
        ...(test ? { targetDeviceIds: selected, keepDraft: true } : { audience: { platform, language: language || null, expectedCount: count } }),
        scheduledAt: (now ? new Date() : new Date(when)).toISOString(),
      },
    }),
    onSuccess: async () => { await client.invalidateQueries({ queryKey }); close(); },
    onError: () => void client.invalidateQueries({ queryKey }),
  });
  function submitSchedule(now: boolean) {
    if (!deviceCount || (!now && !when) || schedule.isPending) return;
    if (test) schedule.mutate({ now, count: deviceCount });
    else setReview({ now, count: deviceCount });
  }
  return <AdminSection title={`Send ${campaign.name}`}>
    <form className="space-y-4" onSubmit={event => {
      event.preventDefault();
      submitSchedule(false);
    }}>
      <label className="block max-w-sm space-y-1 text-sm font-medium">Audience
        <select className={selectClass} value={test ? "test" : "active"} onChange={event => { setTest(event.target.value === "test"); schedule.reset(); }}>
          <option value="test">Approved test devices</option>
          {audiences?.platforms && <option value="active">All active devices</option>}
        </select>
      </label>
      {test ? <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Test devices</legend>
        {!targets.length && <p className="text-sm text-muted-foreground">No approved test devices are currently registered.</p>}
        {targets.map(target => <label key={target.id} className="flex items-center gap-2 text-sm">
          <Checkbox checked={selected.includes(target.id)} onCheckedChange={checked => setSelected(ids =>
            checked === true ? [...ids, target.id] : ids.filter(id => id !== target.id))} />
          {target.label} · {target.platform === "ios" ? "iOS" : "Android"}{target.language && ` · ${target.language}`}
        </label>)}
      </fieldset> : <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm font-medium">Platform
            <select className={selectClass} value={platform} onChange={event => setPlatform(event.target.value as PlatformFilter)}>
              {Object.entries(platformLabels).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-sm font-medium">App language
            <select className={selectClass} value={language} onChange={event => setLanguage(event.target.value)}>
              <option value="">All languages</option>
              {languageOptions.map(code => <option value={code} key={code}>{languages.of(code)}</option>)}
            </select>
          </label>
        </div>
        <div className="rounded-lg border p-3 text-sm" aria-live="polite">
          <p className="font-medium">{deviceLabel} match</p>
          <p className="text-muted-foreground">
            {(["ios", "android"] as const).map(code => `${platformLabels[code]} ${matching.filter(row => row.platform === code)
              .reduce((total, row) => total + row.devices, 0).toLocaleString()}`).join(" · ")}
          </p>
          {language ? <p className="text-muted-foreground">Devices without a recorded matching language are excluded.</p>
            : <p className="text-muted-foreground">{fallbackCount.toLocaleString()} receive the {languages.of(campaign.fallbackLanguage)} fallback.</p>}
        </div>
      </div>}
      <label className="block max-w-sm space-y-1 text-sm font-medium">Schedule for ({zone})
        <Input type="datetime-local" value={when} onChange={event => setWhen(event.target.value)} />
      </label>
      {schedule.isError && <p role="alert" className="text-sm text-destructive">{errorMessage(schedule.error)}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!deviceCount || !when || schedule.isPending}>{test ? "Schedule test" : `Schedule for ${deviceLabel}`}</Button>
        <Button type="button" variant="outline" disabled={!deviceCount || schedule.isPending}
          onClick={() => submitSchedule(true)}>{test ? "Send test now" : `Send now to ${deviceLabel}`}</Button>
        <Button type="button" variant="ghost" onClick={close}>Close</Button>
      </div>
    </form>
    <AlertDialog open={review !== null} onOpenChange={open => { if (!open) setReview(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{review?.now ? "Send campaign now" : "Schedule campaign"}</AlertDialogTitle>
          <AlertDialogDescription>
            {campaign.name} · {deviceLabel} · {audienceLabel}. {review?.now ? "Sends as soon as the campaign is queued."
              : when ? `Scheduled for ${dateLabel(new Date(when).toISOString())} (${zone}).` : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Go back</AlertDialogCancel>
          <AlertDialogAction disabled={!review || review.count !== deviceCount || schedule.isPending}
            onClick={() => { if (review) schedule.mutate(review); }}>{review?.now ? "Send campaign" : "Confirm schedule"}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </AdminSection>;
}

export default function PushCampaigns() {
  const client = useQueryClient();
  const [editing, setEditing] = useState<Campaign | "new" | null>(null);
  const [scheduling, setScheduling] = useState<Campaign | null>(null);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const query = useQuery({
    queryKey,
    queryFn: async ({ signal }): Promise<Data> => (await apiRequest("GET", path, { signal })).json(),
    refetchInterval: query => {
      const history = query.state.data?.campaigns ?? [];
      if (history.some(campaign => ["scheduled", "sending"].includes(campaign.state))) return 15_000;
      return history.some(campaign => Boolean(campaign.providerPendingCount)) ? 60_000 : false;
    },
  });
  const cancel = useMutation({
    mutationFn: (id: string) => apiRequest("POST", `${path}/${id}/cancel`, { body: {} }),
    onSuccess: () => client.invalidateQueries({ queryKey }),
  });
  const { campaigns = [], targets = [], audiences } = query.data ?? {};
  const matchingCampaigns = campaigns.filter(campaign => (!status || campaign.state === status) &&
    [campaign.name, ...Object.values(campaign.translations).map(copy => copy.title)].some(value => value.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())));
  return <AdminPage title="Push Campaigns" description="Draft, test and schedule mobile notifications by audience."
    actions={<><Button variant="outline" onClick={() => void query.refetch()} disabled={query.isFetching}>Refresh</Button>
      <Button onClick={() => { setScheduling(null); setEditing("new"); }}><Plus className="mr-1 size-4" />New campaign</Button></>}>
    {editing && <CampaignEditor key={editing === "new" ? "new" : editing.id}
      campaign={editing === "new" ? undefined : editing} close={() => setEditing(null)} />}
    {scheduling && <ScheduleCampaign key={scheduling.id} campaign={scheduling} targets={targets} audiences={audiences} close={() => setScheduling(null)} />}
    {query.isError && <p role="alert" className="text-sm text-destructive">{errorMessage(query.error)}</p>}
    {cancel.isError && <p role="alert" className="text-sm text-destructive">{errorMessage(cancel.error)}</p>}
    <AdminSection title="Campaign history" description="Expo accepts the send request. APNs/FCM receipts report provider acceptance. Opens come from compatible app versions.">
      <div className="mb-4 flex flex-wrap gap-2">
        <Input type="search" aria-label="Search campaigns" placeholder="Search campaigns" value={search}
          onChange={event => setSearch(event.target.value)} className="max-w-xs" />
        <select className={`${selectClass} max-w-48`} aria-label="Campaign status" value={status} onChange={event => setStatus(event.target.value)}>
          <option value="">All statuses</option>
          {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      <Table>
        <TableHeader><TableRow>{["Date", "Message", "Audience", "Tap destination", "Status", "Delivery", "Opens", "Actions"].map(column =>
          <TableHead key={column}>{column}</TableHead>)}</TableRow></TableHeader>
        <TableBody>
          {matchingCampaigns.map(campaign => <TableRow key={campaign.id}>
            <TableCell className="whitespace-nowrap">{dateLabel(campaign.scheduledAt ?? campaign.createdAt)}</TableCell>
            <TableCell><p className="font-medium">{campaign.name}</p>
              <p className="max-w-56 truncate text-muted-foreground">{campaign.translations[campaign.fallbackLanguage].title}</p>
              <p className="text-xs text-muted-foreground">{Object.keys(campaign.translations).map(code => code.toUpperCase()).join(", ")}</p></TableCell>
            <TableCell>{campaign.targetCount ?? campaign.targetDeviceIds.length}
              {campaign.audiencePlatform ? <p className="text-muted-foreground">{platformLabels[campaign.audiencePlatform]}</p>
                : !campaign.audienceLanguage && campaign.state !== "draft" ? <p className="text-muted-foreground">Test devices</p> : null}
              {campaign.audienceLanguage && <p className="text-muted-foreground">{languages.of(campaign.audienceLanguage)}</p>}</TableCell>
            <TableCell>{campaign.stationId || "Notifications"}</TableCell>
            <TableCell><Badge variant="outline">{labels[campaign.state]}</Badge></TableCell>
            <TableCell className="whitespace-nowrap">
              <p>{campaign.acceptedCount} Expo accepted</p>
              {Boolean(campaign.providerAcceptedCount) && <p className="text-muted-foreground">{campaign.providerAcceptedCount} APNs/FCM accepted</p>}
              {Boolean(campaign.providerPendingCount) && <p className="text-muted-foreground">{campaign.providerPendingCount} awaiting receipts</p>}
              {Boolean(campaign.failedCount || campaign.providerFailedCount) && <p className="text-muted-foreground">
                {campaign.failedCount + (campaign.providerFailedCount ?? 0)} failed</p>}
              {Boolean(campaign.uncertainCount || campaign.providerExpiredCount) && <p className="text-muted-foreground">
                {campaign.uncertainCount + (campaign.providerExpiredCount ?? 0)} unconfirmed</p>}
            </TableCell>
            <TableCell>{campaign.openedCount || <span aria-label="No open reported">—</span>}</TableCell>
            <TableCell className="whitespace-nowrap">
              {campaign.state === "draft" && <>
                <Button size="sm" variant="ghost" onClick={() => { setScheduling(null); setEditing(campaign); }}>Edit</Button>
                <Button size="sm" variant="outline" disabled={!targets.length && !audiences} onClick={() => { setEditing(null); setScheduling(campaign); }}>Schedule or test</Button>
              </>}
              {campaign.state === "scheduled" && <Button size="sm" variant="outline" disabled={cancel.isPending}
                onClick={() => cancel.mutate(campaign.id)}>Cancel</Button>}
            </TableCell>
          </TableRow>)}
          {!matchingCampaigns.length && <TableRow><TableCell colSpan={8} className="py-6 text-center text-muted-foreground">
            {query.isPending ? "Loading campaigns…" : query.isError ? "Campaign history unavailable."
              : campaigns.length ? "No campaigns match these filters." : "No campaigns yet."}
          </TableCell></TableRow>}
        </TableBody>
      </Table>
    </AdminSection>
  </AdminPage>;
}
