import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { ACTIVE_SITEMAP_LANGUAGES } from "@workspace/seo-shared/seo-config";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { apiRequest } from "@/lib/queryClient";
import { AdminPage, AdminSection } from "./AdminPage";

type Message = { title: string; body: string };
type Draft = { name: string; fallbackLanguage: string; translations: Record<string, Message>; stationId: string | null };
type Campaign = Draft & {
  id: string;
  state: "draft" | "scheduled" | "sending" | "sent" | "failed" | "uncertain" | "cancelled";
  createdAt: string;
  scheduledAt: string | null;
  targetDeviceIds: string[];
  acceptedCount: number;
  failedCount: number;
  uncertainCount: number;
};
type Target = { id: string; label: string; platform: "ios" | "android"; language: string };
type Data = { campaigns: Campaign[]; targets: Target[] };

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
      {locale !== form.fallbackLanguage && <Button type="button" size="sm" variant="ghost" onClick={removeLanguage}>Remove this translation</Button>}
      {save.isError && <p role="alert" className="text-sm text-destructive">{errorMessage(save.error)}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending || Object.values(form.translations).some(copy => !copy.title.trim() || !copy.body.trim())}>Save draft</Button>
        <Button type="button" variant="outline" onClick={close}>Close</Button>
      </div>
    </form>
  </AdminSection>;
}

function ScheduleCampaign({ campaign, targets, close }: { campaign: Campaign; targets: Target[]; close: () => void }) {
  const client = useQueryClient();
  const [selected, setSelected] = useState<string[]>([]);
  const [when, setWhen] = useState("");
  const schedule = useMutation({
    mutationFn: (now: boolean) => apiRequest("POST", `${path}/${campaign.id}/schedule`, {
      body: { targetDeviceIds: selected, scheduledAt: (now ? new Date() : new Date(when)).toISOString() },
    }),
    onSuccess: async () => { await client.invalidateQueries({ queryKey }); close(); },
  });
  return <AdminSection title={`Send ${campaign.name}`} description="Select the approved mobile test devices that should receive this message.">
    <form className="space-y-4" onSubmit={event => { event.preventDefault(); schedule.mutate(false); }}>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Test devices</legend>
        {targets.map(target => <label key={target.id} className="flex items-center gap-2 text-sm">
          <Checkbox checked={selected.includes(target.id)} onCheckedChange={checked => setSelected(ids =>
            checked === true ? [...ids, target.id] : ids.filter(id => id !== target.id))} />
          {target.label} · {target.platform === "ios" ? "iOS" : "Android"}{target.language && ` · ${target.language}`}
        </label>)}
      </fieldset>
      <label className="block max-w-sm space-y-1 text-sm font-medium">Schedule for ({zone})
        <Input type="datetime-local" value={when} onChange={event => setWhen(event.target.value)} />
      </label>
      {schedule.isError && <p role="alert" className="text-sm text-destructive">{errorMessage(schedule.error)}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!selected.length || !when || schedule.isPending}>Schedule test</Button>
        <Button type="button" variant="outline" disabled={!selected.length || schedule.isPending}
          onClick={() => schedule.mutate(true)}>Send test now</Button>
        <Button type="button" variant="ghost" onClick={close}>Close</Button>
      </div>
    </form>
  </AdminSection>;
}

export default function PushCampaigns() {
  const client = useQueryClient();
  const [editing, setEditing] = useState<Campaign | "new" | null>(null);
  const [scheduling, setScheduling] = useState<Campaign | null>(null);
  const query = useQuery({
    queryKey,
    queryFn: async ({ signal }): Promise<Data> => (await apiRequest("GET", path, { signal })).json(),
    refetchInterval: query => query.state.data?.campaigns.some(campaign => ["scheduled", "sending"].includes(campaign.state)) ? 15_000 : false,
  });
  const cancel = useMutation({
    mutationFn: (id: string) => apiRequest("POST", `${path}/${id}/cancel`, { body: {} }),
    onSuccess: () => client.invalidateQueries({ queryKey }),
  });
  const { campaigns = [], targets = [] } = query.data ?? {};
  return <AdminPage title="Push Campaigns" description="Draft localized mobile notifications and schedule sends to approved test devices."
    actions={<><Button variant="outline" onClick={() => void query.refetch()} disabled={query.isFetching}>Refresh</Button>
      <Button onClick={() => { setScheduling(null); setEditing("new"); }}><Plus className="mr-1 size-4" />New campaign</Button></>}>
    {editing && <CampaignEditor key={editing === "new" ? "new" : editing.id}
      campaign={editing === "new" ? undefined : editing} close={() => setEditing(null)} />}
    {scheduling && <ScheduleCampaign key={scheduling.id} campaign={scheduling} targets={targets} close={() => setScheduling(null)} />}
    {query.isError && <p role="alert" className="text-sm text-destructive">{errorMessage(query.error)}</p>}
    {cancel.isError && <p role="alert" className="text-sm text-destructive">{errorMessage(cancel.error)}</p>}
    <AdminSection title="Campaign history" description="Provider acceptance confirms handoff. Check the device for lock-screen delivery and tap behavior.">
      {query.isSuccess && !targets.length && <p role="status" className="mb-3 text-sm text-muted-foreground">No approved test devices are currently registered. Drafts can still be saved.</p>}
      <Table>
        <TableHeader><TableRow>{["Date", "Message", "Languages", "Test devices", "Tap destination", "Status", "Provider accepted / failed / unconfirmed", "Actions"].map(column =>
          <TableHead key={column}>{column}</TableHead>)}</TableRow></TableHeader>
        <TableBody>
          {campaigns.map(campaign => <TableRow key={campaign.id}>
            <TableCell className="whitespace-nowrap">{dateLabel(campaign.scheduledAt ?? campaign.createdAt)}</TableCell>
            <TableCell><p className="font-medium">{campaign.name}</p>
              <p className="max-w-56 truncate text-muted-foreground">{campaign.translations[campaign.fallbackLanguage].title}</p></TableCell>
            <TableCell>{Object.keys(campaign.translations).map(code => code.toUpperCase()).join(", ")}</TableCell>
            <TableCell>{campaign.targetDeviceIds.length}</TableCell>
            <TableCell>{campaign.stationId || "Notifications"}</TableCell>
            <TableCell><Badge variant="outline">{labels[campaign.state]}</Badge></TableCell>
            <TableCell>{campaign.acceptedCount} / {campaign.failedCount} / {campaign.uncertainCount}</TableCell>
            <TableCell className="whitespace-nowrap">
              {campaign.state === "draft" && <>
                <Button size="sm" variant="ghost" onClick={() => { setScheduling(null); setEditing(campaign); }}>Edit</Button>
                <Button size="sm" variant="outline" disabled={!targets.length} onClick={() => { setEditing(null); setScheduling(campaign); }}>Schedule or test</Button>
              </>}
              {campaign.state === "scheduled" && <Button size="sm" variant="outline" disabled={cancel.isPending}
                onClick={() => cancel.mutate(campaign.id)}>Cancel</Button>}
            </TableCell>
          </TableRow>)}
          {!campaigns.length && <TableRow><TableCell colSpan={8} className="py-6 text-center text-muted-foreground">
            {query.isPending ? "Loading campaigns…" : query.isError ? "Campaign history unavailable." : "No campaigns yet."}
          </TableCell></TableRow>}
        </TableBody>
      </Table>
    </AdminSection>
  </AdminPage>;
}
