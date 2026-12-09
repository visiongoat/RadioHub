import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiRequest } from "@/lib/queryClient";
import { isoCountryCode } from "@/lib/iso-country-code";
import { AdminPage, AdminSection } from "./AdminPage";

const PROVIDERS: Record<string, string> = {
  apple: "App Store", google: "Google Play", amazon: "Amazon Appstore", huawei: "Huawei AppGallery",
  paddle: "Paddle", stripe: "Stripe", legacy: "Legacy import", admin: "Admin",
};
const PLANS: Record<string, string> = {
  premium_monthly: "Premium monthly", premium_quarterly: "Premium quarterly",
  premium_yearly: "Premium yearly", premium_lifetime: "Premium lifetime", remove_ads: "Remove Ads",
};
const STATUSES: Record<string, string> = {
  paid: "Paid", unpriced: "Amount unavailable", refunded: "Refunded",
  partially_refunded: "Partial refund", revoked: "Revoked", unverified: "Unverified import", grant: "Admin grant",
};
const ENVIRONMENTS: Record<string, string> = { production: "Live", sandbox: "Test", unknown: "Unknown" };
const DEVICES: Record<string, string> = {
  iphone: "iPhone", ipad: "iPad", ios: "iOS", android: "Android mobile", "android-tablet": "Android tablet",
  androidtv: "Android TV", firetv: "Fire TV", macos: "Mac", tvos: "Apple TV",
  tizen: "Samsung TV", webos: "LG TV", web: "Web", tv: "TV",
};
const ACQUISITION: Record<string, string> = {
  "google-search": "Google Search", "google-ads": "Google Ads", "bing-search": "Bing Search",
  facebook: "Facebook", instagram: "Instagram", youtube: "YouTube", tiktok: "TikTok",
  newsletter: "Newsletter", referral: "Referral", partner: "Partner",
};
const PAYMENT_METHODS: Record<string, string> = {
  "app-store-billing": "App Store billing", "google-play-billing": "Google Play Billing",
  "amazon-appstore-billing": "Amazon IAP", "huawei-iap": "Huawei IAP", "stripe-checkout": "Stripe Checkout",
  "paddle-checkout": "Paddle Checkout", card: "Card", paypal: "PayPal", apple_pay: "Apple Pay",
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
const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Vienna",
});

function dateLabel(date: string | null) {
  return date && Number.isFinite(Date.parse(date)) ? dateFormatter.format(new Date(date)) : "—";
}

type Order = {
  provider: string;
  transaction_id: string;
  plan: string;
  purchased_at: string | null;
  adjusted_at: string | null;
  status: string;
  environment: string | null;
  currency: string | null;
  storefront?: string | null;
  billing_country?: string | null;
  purchase_device?: string | null;
  checkout_origin?: string | null;
  payment_method?: string | null;
  acquisition_source?: string | null;
  amount: number | null;
  minor_units: boolean;
  username: string | null;
  email: string | null;
  full_name: string | null;
};

type OrdersResponse = {
  orders: Order[];
  total: number;
  active: { total: number; monthly: number; quarterly: number; yearly: number };
  salesToday: number;
  refundsToday: number;
  page: number;
  limit: number;
};

function orderAmount(order: Order) {
  if (order.amount == null || !order.currency || !/^[A-Z]{3}$/.test(order.currency)) return "—";
  const formatter = new Intl.NumberFormat(undefined, { style: "currency", currency: order.currency, currencyDisplay: "code" });
  const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
  return formatter.format(order.minor_units ? order.amount / 10 ** digits : order.amount);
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
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState({ search: "", provider: "all", status: "all", environment: "all", device: "all", page: 1 });
  const query = useQuery<OrdersResponse>({
    queryKey: ["/api/admin/orders", filters],
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ ...filters, page: String(filters.page) });
      return (await apiRequest("GET", `/api/admin/orders?${params}`, { signal })).json();
    },
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    refetchInterval: 30_000,
  });
  const { data } = query;
  const metrics = [
    ["Subscription sales today", data?.salesToday],
    ["Refunds today", data?.refundsToday],
    ["Active subscribers", data?.active.total],
    ["Monthly", data?.active.monthly],
    ["Quarterly", data?.active.quarterly],
    ["Yearly", data?.active.yearly],
  ] as const;
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / (data?.limit ?? 50)));
  const updateFilter = (key: "provider" | "status" | "environment" | "device", value: string) =>
    setFilters(current => ({ ...current, [key]: value, page: 1 }));

  return (
    <AdminPage title="Orders" description="Purchases, refunds and admin grants · Europe/Vienna"
      actions={<Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>
        <RefreshCw className="mr-2 size-4" aria-hidden="true" /> Refresh
      </Button>}>
      <section aria-label="Live subscription summary" className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
        {metrics.map(([label, value]) => (
          <div className="rounded-xl border bg-card px-4 py-3.5 shadow-sm" key={label}>
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{value?.toLocaleString() ?? "—"}</p>
          </div>
        ))}
      </section>
      <AdminSection title="Transactions" description="Amounts are customer charges. Store payouts are reported by each provider."
        bodyClassName="px-0 pb-0 sm:px-0 sm:pb-0">
        <div className="flex flex-wrap gap-2 px-4 pb-4 sm:px-5">
          <form className="flex w-full gap-2 sm:w-auto" onSubmit={(event) => {
            event.preventDefault();
            setFilters(current => ({ ...current, search: search.trim(), page: 1 }));
          }}>
            <Input placeholder="Name, order ID, country or source" aria-label="Search orders" value={search}
              onChange={event => {
                setSearch(event.target.value);
                if (!event.target.value) setFilters(current => ({ ...current, search: "", page: 1 }));
              }} className="min-w-0 sm:w-72" />
            <Button type="submit" variant="outline">Search</Button>
          </form>
          <OrderFilter label="Store" all="All stores" options={PROVIDERS} value={filters.provider} onChange={value => updateFilter("provider", value)} />
          <OrderFilter label="Purchase device" all="All devices" options={DEVICES} value={filters.device} onChange={value => updateFilter("device", value)} />
          <OrderFilter label="Status" all="All statuses" options={STATUSES} value={filters.status} onChange={value => updateFilter("status", value)} />
          <OrderFilter label="Environment" all="All environments" options={ENVIRONMENTS} value={filters.environment} onChange={value => updateFilter("environment", value)} />
        </div>
        {query.isError && <p role="alert" className="border-t px-5 py-3 text-sm text-destructive">Orders could not be refreshed.</p>}
        <Table className="min-w-[1040px]">
          <TableHeader>
            <TableRow className="bg-muted/40">
              <TableHead>Transaction</TableHead><TableHead>Customer</TableHead><TableHead>Channel</TableHead>
              <TableHead>Country</TableHead><TableHead>Plan</TableHead><TableHead>Payment</TableHead><TableHead>Acquisition</TableHead>
              <TableHead className="text-right">Amount</TableHead><TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(data?.orders ?? []).map(order => (
              <TableRow key={`${order.provider}:${order.transaction_id}`}>
                <TableCell className="whitespace-nowrap tabular-nums">
                  <div className="font-medium">{dateLabel(order.purchased_at)}</div>
                  <div className="max-w-40 truncate text-xs text-muted-foreground" title={order.transaction_id}>{order.transaction_id}</div>
                  {order.adjusted_at && <div className="text-xs text-muted-foreground">{dateLabel(order.adjusted_at)} · {order.status === "revoked" ? "Revoked" : "Refund"}</div>}
                </TableCell>
                <TableCell>
                  <div className="font-medium">{order.full_name || (order.username && `@${order.username}`) || order.email || "Unlinked order"}</div>
                  {(order.full_name || order.username) && order.email && <div className="max-w-52 truncate text-xs text-muted-foreground" title={order.email}>{order.email}</div>}

                </TableCell>
                <TableCell>
                  <div className="font-medium">{PROVIDERS[order.provider] || order.provider}</div>
                  {order.checkout_origin && DEVICES[order.checkout_origin]
                    ? <div className="whitespace-nowrap text-xs text-muted-foreground">{DEVICES[order.checkout_origin]} → Web</div>
                    : <div className="text-xs text-muted-foreground" title={order.purchase_device ? "Reported during checkout" : undefined}>{DEVICES[order.purchase_device ?? ""] ?? (order.provider === "admin" ? "Manual entitlement" : "Device unavailable")}</div>}
                </TableCell>
                <TableCell><BillingCountry value={order.billing_country || order.storefront} /></TableCell>
                <TableCell className="whitespace-nowrap">{PLANS[order.plan] || order.plan}</TableCell>
                <TableCell className="text-sm">{PAYMENT_METHODS[order.payment_method ?? ""] ?? "—"}</TableCell>
                <TableCell className="whitespace-nowrap text-sm">{ACQUISITION[order.acquisition_source ?? ""] ?? "—"}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums" title={order.amount == null ? "The provider amount is unavailable" : undefined}>{orderAmount(order)}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1.5 whitespace-nowrap">
                    <Badge variant="outline" className={
                      order.status === "paid" ? "border-emerald-200 bg-emerald-50 text-emerald-800" :
                      order.status.includes("refund") || order.status === "revoked" ? REFUND_STYLE : ""
                    }>{STATUSES[order.status] || order.status}</Badge>
                    {order.environment !== "production" && <Badge variant="outline">{ENVIRONMENTS[order.environment || "unknown"]}</Badge>}
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {!data?.orders.length && <TableRow>
              <TableCell className="py-12 text-center text-muted-foreground" colSpan={9}>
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
