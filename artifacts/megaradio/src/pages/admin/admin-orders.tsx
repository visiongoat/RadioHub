import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Badge, badgeVariants } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiRequest } from "@/lib/queryClient";
import { isoCountryAliases, isoCountryCode } from "@/lib/iso-country-code";
import { AdminPage, AdminSection } from "./AdminPage";
import { AdminOrderInsights, type OrderInsights } from "./AdminOrderInsights";

const PROVIDERS: Record<string, string> = {
  apple: "App Store", google: "Google Play", amazon: "Amazon Appstore", huawei: "Huawei AppGallery",
  paddle: "Paddle", stripe: "Stripe", legacy: "Legacy import", admin: "Admin",
};
const PLANS: Record<string, string> = {
  premium_monthly: "Premium monthly", premium_quarterly: "Premium quarterly",
  premium_yearly: "Premium yearly", premium_lifetime: "Premium lifetime", remove_ads: "Remove Ads",
};
const STATUSES: Record<string, string> = {
  paid: "Paid", trial: "Free trial", unpriced: "Amount unavailable", refunded: "Refunded",
  partially_refunded: "Partial refund", revoked: "Revoked", unverified: "Unverified import", grant: "Admin grant",
};
const ENVIRONMENTS: Record<string, string> = { production: "Live", sandbox: "Test", unknown: "Unknown" };
const PERIODS: Record<string, string> = { "1": "Today", "7": "Last 7 days", "30": "Last 30 days", "90": "Last 90 days" };
const KINDS: Record<string, string> = {
  initial: "First purchase", renewal: "Renewal", trial_conversion: "Trial converted", plan_change: "Plan change", one_time: "One-time purchase",
  trial: "Trial", grant: "Admin grant", unknown: "Unclassified",
};
const DEVICES: Record<string, string> = {
  iphone: "iPhone", ipad: "iPad", ios: "iOS", android: "Android mobile", "android-tablet": "Android tablet",
  androidtv: "Android TV", firetv: "Fire TV", macos: "Mac", tvos: "Apple TV",
  tizen: "Samsung TV", webos: "LG TV", web: "Web", tv: "TV",
};
const PAYMENT_METHODS: Record<string, string> = {
  card: "Card", paypal: "PayPal", apple_pay: "Apple Pay",
  amazon_pay: "Amazon Pay", amazonpay: "Amazon Pay",
  google_pay: "Google Pay", applepay: "Apple Pay", googlepay: "Google Pay",
  bank_transfer: "Bank transfer", wire_transfer: "Bank transfer", alipay: "Alipay",
  pix: "Pix", ideal: "iDEAL", blik: "BLIK", samsung_pay: "Samsung Pay", bancontact: "Bancontact",
};
const REGION_DISPLAY = new Intl.DisplayNames(["en"], { type: "region" });

function BillingCountry({ value }: { value?: string | null }) {
  const code = isoCountryCode(value);
  if (!code) return <span aria-label="Country unavailable">—</span>;
  const flag = String.fromCodePoint(...[...code].map(letter => letter.charCodeAt(0) + 127397));
  return <span title={REGION_DISPLAY.of(code)} className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium">
    <span aria-hidden="true" className="text-base leading-none">{flag}</span>{code}
  </span>;
}

const REFUND_STYLE = "border-amber-200 bg-amber-50 text-amber-900";
const PAID_STYLE = "border-emerald-200 bg-emerald-50 text-emerald-800";
const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Vienna",
});

function dateLabel(date: string | null) {
  return date && Number.isFinite(Date.parse(date)) ? dateFormatter.format(new Date(date)) : "—";
}

function AppleLogo() {
  return <svg aria-hidden="true" className="size-3.5 shrink-0" viewBox="0 0 24 24" fill="currentColor">
        <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"/>
  </svg>;
}

function PaymentLabel({ method, source }: { method?: string | null; source?: string | null }) {
  const label = PAYMENT_METHODS[method ?? ""];
  if (!label) return <span className="text-muted-foreground" aria-label="Payment method unavailable" title="Payment method not reported">—</span>;
  return <span className="inline-flex items-center gap-1.5 whitespace-nowrap"
    title={source === "merchant_confirmed" ? "Confirmed by MegaRadio" : undefined}>
    {label === "Apple Pay" && <AppleLogo />}
    {label}
    {source === "merchant_confirmed" && <span className="sr-only"> (confirmed by MegaRadio)</span>}
  </span>;
}

type Order = {
  provider: string;
  transaction_id: string;
  plan: string;
  purchased_at: string | null;
  adjusted_at: string | null;
  status: string;
  order_kind?: string;
  environment: string | null;
  currency: string | null;
  storefront?: string | null;
  billing_country?: string | null;
  purchase_device?: string | null;
  account_device?: string | null;
  purchase_device_model?: string | null;
  checkout_origin?: string | null;
  payment_method?: string | null;
  payment_method_source?: string | null;
  subscription_started_at?: string | null;
  next_renewal_at?: string | null;
  period_ends_at?: string | null;
  trial_history?: Pick<Order, "transaction_id" | "purchased_at" | "currency" | "amount" | "minor_units"> | null;
  amount: number | null;
  minor_units: boolean;
  username: string | null;
  email: string | null;
  full_name: string | null;
};

type OrdersResponse = OrderInsights & {
  orders: Order[];
  total: number;
  countries?: string[];
  page: number;
  limit: number;
};

function orderAmount(order: Pick<Order, "amount" | "currency" | "minor_units">) {
  if (order.amount == null || !order.currency || !/^[A-Z]{3}$/.test(order.currency)) return "—";
  const formatter = new Intl.NumberFormat(undefined, { style: "currency", currency: order.currency, currencyDisplay: "code" });
  const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
  return formatter.format(order.minor_units ? order.amount / 10 ** digits : order.amount);
}

function OrderStatus({ order }: { order: Order }) {
  const label = STATUSES[order.status] || order.status;
  const style = order.status === "paid" ? PAID_STYLE :
    order.status.includes("refund") || order.status === "revoked" ? REFUND_STYLE : "";
  const trial = order.trial_history;
  if (!trial) return <Badge variant="outline" className={style}>{label}</Badge>;

  return (
    <Popover>
      <PopoverTrigger type="button" aria-label={`${label}, view transaction history`}
        className={badgeVariants({ variant: "outline", className: `${style} gap-1 hover:brightness-95` })}>
        {label}<ChevronDown className="size-3" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Transaction history" className="max-w-[calc(100vw-2rem)] space-y-3">
        <h3 className="text-sm font-semibold">Transaction history</h3>
        <ol className="space-y-2.5 text-xs">
          <li>
            <div className="flex justify-between gap-2 font-medium"><span>Free trial started</span><span>{orderAmount(trial)}</span></div>
            <div className="text-muted-foreground">{dateLabel(trial.purchased_at)}</div>
            <div className="break-all text-muted-foreground">{trial.transaction_id}</div>
          </li>
          <li className="border-t pt-2.5">
            <div className="flex justify-between gap-2 font-medium"><span>First payment</span><span>{orderAmount(order)}</span></div>
            <div className="text-muted-foreground">{dateLabel(order.purchased_at)}</div>
            <div className="break-all text-muted-foreground">{order.transaction_id}</div>
            {order.adjusted_at && <div className="mt-1 text-muted-foreground">{label} · {dateLabel(order.adjusted_at)}</div>}
          </li>
        </ol>
      </PopoverContent>
    </Popover>
  );
}

function OrderFilter({ label, all, options, value, onChange }: {
  label: string; all: string; options: Record<string, string>; value: string; onChange: (value: string) => void;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="w-full sm:w-44"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{all}</SelectItem>
        {Object.entries(options).map(([key, title]) => <SelectItem key={key} value={key}>{title}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

export default function AdminOrders() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState({ search: "", provider: "all", status: "all", environment: "all",
    device: "all", period: "30", plan: "all", country: "all", kind: "all", page: 1 });
  const query = useQuery<OrdersResponse>({
    queryKey: ["/api/admin/orders", filters],
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ ...filters, page: String(filters.page), country: isoCountryAliases(filters.country),
        groupTrialConversions: "true" });
      return (await apiRequest("GET", `/api/admin/orders?${params}`, { signal })).json();
    },
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    refetchInterval: 30_000,
  });
  const { data } = query;
  const countries = Object.fromEntries([...new Set((data?.countries ?? []).map(isoCountryCode).filter((code): code is string => !!code))]
    .map(code => [code, REGION_DISPLAY.of(code) || code])
    .sort((left, right) => left[1].localeCompare(right[1])));
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / (data?.limit ?? 50)));
  const updateFilter = (key: Exclude<keyof typeof filters, "page" | "search">, value: string) =>
    setFilters(current => ({ ...current, [key]: value, page: 1 }));

  return (
    <AdminPage title="Orders" description="Purchases, refunds and admin grants · Europe/Vienna"
      actions={<Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => {
        void query.refetch();
        void queryClient.invalidateQueries({ queryKey: ["/api/admin/orders/finance"] });
      }}>
        <RefreshCw className="mr-2 size-4" aria-hidden="true" /> Refresh
      </Button>}>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <OrderFilter label="Date range" all="All time" options={PERIODS} value={filters.period} onChange={value => updateFilter("period", value)} />
        <OrderFilter label="Store" all="All stores" options={PROVIDERS} value={filters.provider} onChange={value => updateFilter("provider", value)} />
        <OrderFilter label="Plan" all="All plans" options={PLANS} value={filters.plan} onChange={value => updateFilter("plan", value)} />
        <OrderFilter label="Country" all="All countries" options={countries} value={filters.country} onChange={value => updateFilter("country", value)} />
      </div>
      <AdminOrderInsights data={data} provider={filters.provider} providers={PROVIDERS} plans={PLANS}
        currentDateLabel={dateLabel} periodLabel={PERIODS[filters.period] || "All time"} />
      <AdminSection title="Transactions"
        bodyClassName="px-0 pb-0 sm:px-0 sm:pb-0">
        <div className="flex flex-wrap gap-2 px-4 pb-4 sm:px-5">
          <form className="flex w-full gap-2 sm:w-auto" onSubmit={(event) => {
            event.preventDefault();
            setFilters(current => ({ ...current, search: search.trim(), page: 1 }));
          }}>
            <Input placeholder="Name, email or order ID" aria-label="Search orders" value={search}
              onChange={event => {
                setSearch(event.target.value);
                if (!event.target.value) setFilters(current => ({ ...current, search: "", page: 1 }));
              }} className="min-w-0 sm:w-72" />
            <Button type="submit" variant="outline">Search</Button>
          </form>
          <OrderFilter label="Transaction type" all="All types" options={KINDS} value={filters.kind} onChange={value => updateFilter("kind", value)} />
          <OrderFilter label="Device" all="All devices" options={DEVICES} value={filters.device} onChange={value => updateFilter("device", value)} />
          <OrderFilter label="Status" all="All statuses" options={STATUSES} value={filters.status} onChange={value => updateFilter("status", value)} />
          <OrderFilter label="Environment" all="All environments" options={ENVIRONMENTS} value={filters.environment} onChange={value => updateFilter("environment", value)} />
        </div>
        {query.isError && <p role="alert" className="border-t px-5 py-3 text-sm text-destructive">Orders could not be refreshed.</p>}
        <Table className="min-w-[940px]">
          <TableHeader>
            <TableRow className="bg-muted/40">
              <TableHead>Transaction</TableHead><TableHead>Customer</TableHead><TableHead>Channel</TableHead>
              <TableHead>Country</TableHead><TableHead>Plan</TableHead><TableHead>Payment</TableHead>
              <TableHead className="text-right">Amount</TableHead><TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(data?.orders ?? []).map(order => (
              <TableRow key={`${order.provider}:${order.transaction_id}`}>
                <TableCell className="whitespace-nowrap tabular-nums">
                  <div className="font-medium">{dateLabel(order.purchased_at)}</div>
                  <div className="max-w-40 truncate text-xs text-muted-foreground" title={order.transaction_id}>{order.transaction_id}</div>
                  {order.order_kind && !["unknown", "grant", "trial"].includes(order.order_kind) &&
                    <div className="text-xs text-muted-foreground">{KINDS[order.order_kind]}</div>}
                  {order.adjusted_at && <div className="text-xs text-muted-foreground">{dateLabel(order.adjusted_at)} · {order.status === "revoked" ? "Revoked" : "Refund"}</div>}
                </TableCell>
                <TableCell>
                  <div className="font-medium">{order.full_name || (order.username && `@${order.username}`) || order.email || "Unlinked order"}</div>
                  {(order.full_name || order.username) && order.email && <div className="max-w-52 truncate text-xs text-muted-foreground" title={order.email}>{order.email}</div>}

                </TableCell>
                <TableCell>
                  <div className="inline-flex items-center gap-1.5 font-medium">
                    {order.provider === "apple" && <AppleLogo />}
                    {PROVIDERS[order.provider] || order.provider}
                  </div>
                  {order.checkout_origin && DEVICES[order.checkout_origin]
                    ? <div className="whitespace-nowrap text-xs text-muted-foreground">{DEVICES[order.checkout_origin]} → Web</div>
                    : <div className="text-xs text-muted-foreground" title={order.purchase_device_model ? "Reported by merchant" : order.purchase_device ? "Reported during checkout" : undefined}>
                      {order.purchase_device_model || DEVICES[order.purchase_device ?? ""] ||
                        (DEVICES[order.account_device ?? ""] ? `${DEVICES[order.account_device!]} · Account device` :
                          order.provider === "admin" ? "Manual entitlement" : "Device unavailable")}
                    </div>}
                </TableCell>
                <TableCell><BillingCountry value={order.billing_country || order.storefront} /></TableCell>
                <TableCell className="whitespace-nowrap">
                  <div className="font-medium">{PLANS[order.plan] || order.plan}</div>
                  {order.subscription_started_at && <div className="text-xs text-muted-foreground">Started {dateLabel(order.subscription_started_at)}</div>}
                  {order.status === "trial" && order.period_ends_at &&
                    <div className="text-xs text-muted-foreground">Trial ends {dateLabel(order.period_ends_at)}</div>}
                  {order.next_renewal_at && <div className="text-xs text-muted-foreground">Next payment {dateLabel(order.next_renewal_at)}</div>}
                  {!order.next_renewal_at && order.status !== "trial" && order.period_ends_at &&
                    <div className="text-xs text-muted-foreground">Period ends {dateLabel(order.period_ends_at)}</div>}
                </TableCell>
                <TableCell className="text-sm"><PaymentLabel method={order.payment_method} source={order.payment_method_source} /></TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums" title={order.amount == null ? "The provider amount is unavailable" : undefined}>{orderAmount(order)}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1.5 whitespace-nowrap">
                    <OrderStatus order={order} />
                    {order.environment !== "production" && <Badge variant="outline">{ENVIRONMENTS[order.environment || "unknown"]}</Badge>}
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {!data?.orders.length && <TableRow>
              <TableCell className="py-12 text-center text-muted-foreground" colSpan={8}>
                {query.isPending ? "Loading orders…" : query.isError ? "Orders are unavailable." : "No matching orders."}
              </TableCell>
            </TableRow>}
          </TableBody>
        </Table>
        {data && <div className="flex items-center justify-between gap-3 border-t px-4 py-3 text-sm sm:px-5">
          <span className="tabular-nums text-muted-foreground">{data.total.toLocaleString()} orders · Page {data.page} of {pages}</span>
          <div className="flex gap-2">
            <Button size="icon" variant="outline" aria-label="Previous page" disabled={filters.page <= 1 || query.isPlaceholderData}
              onClick={() => setFilters(current => ({ ...current, page: current.page - 1 }))}><ChevronLeft className="size-4" /></Button>
            <Button size="icon" variant="outline" aria-label="Next page" disabled={filters.page >= pages || query.isPlaceholderData}
              onClick={() => setFilters(current => ({ ...current, page: current.page + 1 }))}><ChevronRight className="size-4" /></Button>
          </div>
        </div>}
      </AdminSection>
    </AdminPage>
  );
}
