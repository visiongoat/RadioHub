import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiFetch, apiRequest } from "@/lib/queryClient";
import { AdminSection } from "./AdminPage";

type Money = number | string | null;
type MoneyGroup = { provider: string; currency: string };
type Attention = { user_id: string; full_name: string | null; username: string | null; provider: string; plan: string; renews_at: string | null; expires_at: string | null; state: string };

export type OrderInsights = {
  active: { total: number; monthly: number; quarterly: number; yearly: number };
  sales?: { charged: number; initial: number; renewals: number; trialConversions: number; otherCharges: number; refunds: number; refundAmountUnknown: number; unpriced: number };
  lifecycle?: { trials: number; renewsSoon: number; endsAfterPeriod: number; billingRetry: number };
  money?: (MoneyGroup & { gross: Money; refunds: Money })[];
  proceeds?: (MoneyGroup & { proceeds: Money; reported_orders: number })[];
  mrr?: (MoneyGroup & { amount: Money; subscriptions: number })[];
  attention?: Attention[];
};

export function reportedAmount(amount: Money, currency: string) {
  return amount == null ? "—" : new Intl.NumberFormat(undefined, { style: "currency", currency, currencyDisplay: "code" }).format(Number(amount));
}

function SummaryCards({ values }: { values: Array<[string, number | undefined]> }) {
  return <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
    {values.map(([label, amount]) => <div key={label} className="rounded-lg border bg-card px-3 py-3 sm:px-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tabular-nums">{amount?.toLocaleString() ?? "—"}</dd>
    </div>)}
  </dl>;
}

const attentionLabels: Record<string, string> = {
  billing_retry: "Billing retry", ends_after_period: "Auto-renew off", renews_soon: "Renewing soon", trial: "Trial",
};

const financeKinds: Record<string, string> = { proceeds: "Store proceeds", payout: "Bank payout" };
const financeStores = ["apple", "google", "amazon", "huawei", "paddle", "stripe"];
const financePath = "/api/admin/orders/finance";
type FinanceRecord = MoneyGroup & {
  kind: string; reference: string; period_start: string; period_end: string; recorded_date: string; amount: string;
};
type FinanceTotal = MoneyGroup & { period_start: string; period_end: string; proceeds: Money; payout: Money; difference: Money };

function FinanceRecords({ provider, providers }: { provider: string; providers: Record<string, string> }) {
  const [formOpen, setFormOpen] = useState(false);
  const queryClient = useQueryClient();
  const supportsFinance = provider === "all" || financeStores.includes(provider);
  const records = useQuery<{ records: FinanceRecord[]; totals: FinanceTotal[] }>({
    queryKey: [financePath, provider],
    queryFn: async ({ signal }) => (await apiRequest("GET", `${financePath}?provider=${encodeURIComponent(provider)}`, { signal })).json(),
    enabled: supportsFinance,
    staleTime: 30_000,
  });
  const save = useMutation({
    mutationFn: async (body: Record<string, FormDataEntryValue>) => {
      const result = await apiFetch(financePath, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      if (!result.ok) {
        const error = await result.json().catch(() => null);
        throw new Error(error?.error || "The finance record could not be saved.");
      }
    },
    onSuccess: async () => {
      setFormOpen(false);
      await queryClient.invalidateQueries({ queryKey: [financePath] });
    },
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    save.mutate(Object.fromEntries(new FormData(event.currentTarget)));
  };
  if (!supportsFinance) {
    return <AdminSection title="Reconciliation">
      <p className="text-sm text-muted-foreground">Select a payment store to view its finance records.</p>
    </AdminSection>;
  }
  return <AdminSection title="Reconciliation" description="Record totals attributable to MegaRadio from a store report or bank statement."
    actions={<Button type="button" size="sm" variant="outline" aria-expanded={formOpen} onClick={() => { save.reset(); setFormOpen(value => !value); }}>
      {formOpen ? "Close form" : "Add record"}
    </Button>}>
    {formOpen && <form onSubmit={submit} className="mb-4 grid grid-cols-2 gap-3 rounded-lg border p-3 lg:grid-cols-4">
      <label className="grid gap-1 text-sm">Store
        <select name="provider" className="h-10 rounded-md border bg-background px-2" defaultValue={financeStores.includes(provider) ? provider : "apple"}>
          {financeStores.map(store => <option key={store} value={store}>{providers[store]}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-sm">Record type
        <select name="kind" className="h-10 rounded-md border bg-background px-2">
          {Object.entries(financeKinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-sm">Period start<Input required type="date" name="periodStart" /></label>
      <label className="grid gap-1 text-sm">Period end<Input required type="date" name="periodEnd" /></label>
      <label className="grid gap-1 text-sm">Report or payout date<Input required type="date" name="recordedDate" /></label>
      <label className="grid gap-1 text-sm">Source reference<Input required maxLength={120} name="reference" /></label>
      <label className="grid gap-1 text-sm">Amount<Input required type="number" step="0.001" name="amount" /></label>
      <label className="grid gap-1 text-sm">Currency<Input required maxLength={3} pattern="[A-Z]{3}" name="currency" placeholder="EUR" /></label>
      {save.isError && <p className="col-span-full text-sm text-destructive" role="alert">{save.error.message}</p>}
      <Button type="submit" className="w-fit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save record"}</Button>
    </form>}
    {records.isError && <p role="alert" className="text-sm text-destructive">Finance records could not be loaded.</p>}
    {!!records.data?.totals.length && <Table className="mb-4 min-w-[560px]">
      <TableHeader><TableRow><TableHead>Store and period</TableHead><TableHead className="text-right">Net proceeds</TableHead>
        <TableHead className="text-right">Bank payout</TableHead><TableHead className="text-right">Difference</TableHead>
      </TableRow></TableHeader>
      <TableBody>{records.data.totals.map(row => <TableRow key={JSON.stringify([row.provider, row.period_start, row.period_end, row.currency])}>
        <TableCell>{providers[row.provider]}<div className="whitespace-nowrap text-xs text-muted-foreground">{row.period_start} – {row.period_end}</div></TableCell>
        <TableCell className="whitespace-nowrap text-right tabular-nums">{reportedAmount(row.proceeds, row.currency)}</TableCell>
        <TableCell className="whitespace-nowrap text-right tabular-nums">{reportedAmount(row.payout, row.currency)}</TableCell>
        <TableCell className="whitespace-nowrap text-right tabular-nums">{reportedAmount(row.difference, row.currency)}</TableCell>
      </TableRow>)}</TableBody>
    </Table>}
    {!!records.data?.records.length && <Table className="min-w-[670px]">
      <TableHeader><TableRow><TableHead>Store</TableHead><TableHead>Type</TableHead><TableHead>Reporting period</TableHead>
        <TableHead>Report or payout date</TableHead><TableHead>Reference</TableHead><TableHead className="text-right">Amount</TableHead>
      </TableRow></TableHeader>
      <TableBody>{records.data.records.map(row => <TableRow key={JSON.stringify([row.provider, row.kind, row.reference, row.currency])}>
        <TableCell>{providers[row.provider]}</TableCell><TableCell>{financeKinds[row.kind]}</TableCell>
        <TableCell className="whitespace-nowrap">{row.period_start} – {row.period_end}</TableCell><TableCell>{row.recorded_date}</TableCell>
        <TableCell className="max-w-40 truncate" title={row.reference}>{row.reference}</TableCell>
        <TableCell className="whitespace-nowrap text-right tabular-nums">{reportedAmount(row.amount, row.currency)}</TableCell>
      </TableRow>)}</TableBody>
    </Table>}
    {records.isSuccess && !records.data.records.length && <p className="text-sm text-muted-foreground">No store statements or bank payouts recorded.</p>}
  </AdminSection>;
}

export function AdminOrderInsights({ data, provider, providers, plans, currentDateLabel, periodLabel }: {
  data?: OrderInsights; provider: string; providers: Record<string, string>; plans: Record<string, string>;
  currentDateLabel: (date: string | null) => string; periodLabel: string;
}) {
  const sales = data?.sales;
  const lifecycle = data?.lifecycle;
  return <Tabs defaultValue="sales">
    <TabsList aria-label="Orders overview">
      <TabsTrigger value="sales">Sales</TabsTrigger>
      <TabsTrigger value="subscriptions">Subscriptions</TabsTrigger>
      <TabsTrigger value="finance">Finance</TabsTrigger>
    </TabsList>
    <TabsContent value="sales" className="space-y-3">
      <SummaryCards values={[["Paid transactions", sales?.charged], ["First paid orders", sales?.initial], ["Renewals", sales?.renewals], ["Refunded orders", sales?.refunds]]} />
      <AdminSection title="Customer charges" description={periodLabel}>
        {!!data?.money?.length ? <Table>
          <TableHeader><TableRow><TableHead>Store</TableHead><TableHead className="text-right">Gross charges</TableHead>
            <TableHead className="text-right">Verified full refunds</TableHead></TableRow></TableHeader>
          <TableBody>{data.money.map(row => <TableRow key={`${row.provider}:${row.currency}`}>
            <TableCell>{providers[row.provider]}</TableCell><TableCell className="text-right tabular-nums">{reportedAmount(row.gross, row.currency)}</TableCell>
            <TableCell className="text-right tabular-nums">{reportedAmount(row.refunds, row.currency)}</TableCell>
          </TableRow>)}</TableBody>
        </Table> : <p className="text-sm text-muted-foreground">No verified amounts for this period.</p>}
        {sales && <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {sales.trialConversions > 0 && <span>{sales.trialConversions} trials converted to paid</span>}
          {sales.otherCharges > 0 && <span>{sales.otherCharges} other paid transactions</span>}
          {sales.unpriced > 0 && <span>{sales.unpriced} orders missing amounts</span>}
          {sales.refundAmountUnknown > 0 && <span>{sales.refundAmountUnknown} refunds without a verified full amount</span>}
        </div>}
      </AdminSection>
    </TabsContent>
    <TabsContent value="subscriptions" className="space-y-3">
      <SummaryCards values={[["Active paid", data?.active.total], ["Renewing in 7 days", lifecycle?.renewsSoon], ["Auto-renew off", lifecycle?.endsAfterPeriod], ["Billing retry", lifecycle?.billingRetry]]} />
      <AdminSection title="Monthly recurring revenue" description="Known active paid plans normalized to one month, in the original currency.">
        {!!data?.mrr?.length ? <Table>
          <TableHeader><TableRow><TableHead>Store</TableHead><TableHead className="text-right">Priced subscriptions</TableHead><TableHead className="text-right">MRR</TableHead></TableRow></TableHeader>
          <TableBody>{data.mrr.map(row => <TableRow key={`${row.provider}:${row.currency}`}>
            <TableCell>{providers[row.provider]}</TableCell><TableCell className="text-right tabular-nums">{row.subscriptions}</TableCell>
            <TableCell className="text-right tabular-nums">{reportedAmount(row.amount, row.currency)}</TableCell>
          </TableRow>)}</TableBody>
        </Table> : <p className="text-sm text-muted-foreground">No priced active subscriptions.</p>}
        {data && <p className="mt-3 text-xs text-muted-foreground">
          {data.active.monthly} monthly · {data.active.quarterly} quarterly · {data.active.yearly} yearly · {lifecycle?.trials ?? 0} trials
        </p>}
      </AdminSection>
      {!!data?.attention?.length && <AdminSection title="Upcoming renewals and billing issues">
        <Table><TableHeader><TableRow><TableHead>Subscriber</TableHead><TableHead>Store and plan</TableHead><TableHead>Status</TableHead><TableHead>Date</TableHead></TableRow></TableHeader>
          <TableBody>{data.attention.map(item => <TableRow key={item.user_id}>
            <TableCell>{item.full_name || item.username || "—"}</TableCell>
            <TableCell>{providers[item.provider]} · {plans[item.plan] || item.plan}</TableCell><TableCell>{attentionLabels[item.state]}</TableCell>
            <TableCell className="whitespace-nowrap">{currentDateLabel(item.renews_at || item.expires_at)}</TableCell>
          </TableRow>)}</TableBody>
        </Table>
      </AdminSection>}
    </TabsContent>
    <TabsContent value="finance" className="space-y-3">
      <AdminSection title="Store-reported proceeds" description={periodLabel + " · Orders with proceeds reported by the provider"}>
        {!!data?.proceeds?.length ? <Table>
          <TableHeader><TableRow><TableHead>Store</TableHead><TableHead className="text-right">Orders with proceeds</TableHead><TableHead className="text-right">Proceeds</TableHead></TableRow></TableHeader>
          <TableBody>{data.proceeds.map(row => <TableRow key={`${row.provider}:${row.currency}`}>
            <TableCell>{providers[row.provider]}</TableCell><TableCell className="text-right tabular-nums">{row.reported_orders}</TableCell>
            <TableCell className="text-right tabular-nums">{reportedAmount(row.proceeds, row.currency)}</TableCell>
          </TableRow>)}</TableBody>
        </Table> : <p className="text-sm text-muted-foreground">No transaction-level proceeds reported for this period.</p>}
      </AdminSection>
      <FinanceRecords provider={provider} providers={providers} />
    </TabsContent>
  </Tabs>;
}
