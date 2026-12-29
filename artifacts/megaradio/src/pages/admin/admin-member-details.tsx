import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Ban, CheckCircle2, ChevronLeft, ChevronRight, Clock3, Headphones, Heart,
  Loader2, MessageSquare, Radio, ReceiptText, ShoppingCart, UserRound, UsersRound } from 'lucide-react';
import { subscriptionAccess } from '@workspace/db-shared/subscription-access';
import { apiRequest } from '@/lib/queryClient';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DEVICE_LABELS, MemberAvatar, CountryDataNote, CountryFlag, getSubscriptionBadge, planNames, signInLabel, type MemberPresence, type UserProfile } from './admin-member-ui';

type Details = UserProfile & {
  role: string;
  lastLoginAt?: string;
  lastPlayed?: string;
  emailVerified: boolean;
  publicProfile: boolean;
  bio?: string;
  following: number;
  seconds: number;
  stations: number;
  topStations: { name: string; seconds: number }[];
};

const sections = [
  ['favorites', 'Favorites', Heart], ['listening', 'Listening', Headphones],
  ['orders', 'Orders', ReceiptText], ['logins', 'Activity', Clock3],
  ['feedback', 'Feedback', MessageSquare],
] as const;
type Section = typeof sections[number][0];
type Activity = { at: string; name?: string; seconds?: number; country?: string; genre?: string;
  provider?: string; plan?: string; status?: string; environment?: string; currency?: string;
  amount?: number | string | null; minor_units?: boolean; method?: string; event?: string;
  device?: string; ok?: boolean; subject?: string; type?: string; message?: string };

const dateTime = (date?: string | null) => date && Number.isFinite(Date.parse(date))
  ? new Date(date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';

function duration(seconds = 0) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  if (hours) return `${hours}h ${minutes}m`;
  return minutes ? `${minutes}m ${Math.floor(seconds % 60)}s` : `${Math.floor(seconds)}s`;
}

function Profile({ member, presence }: { member: Details; presence?: MemberPresence }) {
  const sub = member.subscription;
  const fields: [string, ReactNode][] = [
    ['Full name', member.fullName], ['Email', member.email],
    ['Username', member.username && '@' + member.username], ['Profile country', <CountryFlag code={member.profileCountryCode} source="Profile" full />],
    ['Signup network', <CountryFlag code={member.registrationCountryCode} source="Estimate" full />],
    ['Device region', <CountryFlag code={member.deviceCountryCode} source="OS" full />],
    ['Last network', <CountryFlag code={member.networkCountryCode} source="Estimate" full />],
    ['Network observed', dateTime(member.networkCountryAt)],
    ['Registered', dateTime(member.createdAt)], ['Last login', dateTime(member.lastLoginAt)],
    ['Sign-in method', signInLabel(member)], ['Devices', member.devices?.map(d => DEVICE_LABELS[d] || d).join(', ')],
    ['Email verified', member.emailVerified ? 'Yes' : 'No'], ['Profile', member.publicProfile ? 'Public' : 'Private'],
    ['Plan', subscriptionAccess(sub).active ? planNames[sub!.plan] : 'Free'], ['Access ends', sub?.plan === 'premium_lifetime' ? 'Lifetime' : dateTime(sub?.expiresAt)],
    ['Plan source', sub?.platform], ['Plan started', dateTime(sub?.startedAt)],
    ['Following', member.following], ['Last listened', dateTime(member.lastPlayed)],
    ['Member ID', member._id], ['Last update', dateTime(member.updatedAt)],
  ];
  if (member.bio) fields.push(['Bio', member.bio]);
  return <>
    <div className="flex flex-col items-center gap-3 px-4 py-6">
      <MemberAvatar user={member} large presence={presence} />
      <div className="flex flex-wrap items-center justify-center gap-2">
        <span className={'inline-flex items-center gap-1.5 text-sm font-medium ' + (member.isActive ? 'text-slate-600' : 'text-red-700')}>
          {member.banned ? 'Banned' : member.isActive ? 'Account active' : 'Inactive'}
        </span>
        {getSubscriptionBadge(sub)}
      </div>
    </div>
    <div className="grid grid-cols-2 gap-y-4 border-y border-slate-100 py-5 sm:grid-cols-4">
      {([
        [Headphones, 'Listening time', duration(member.seconds)], [Radio, 'Stations heard', member.stations],
        [Heart, 'Favorites', member.favorites ?? 0], [UsersRound, 'Followers', member.followers ?? 0],
      ] as const).map(([Icon, label, value]) => <div key={label} className="flex flex-col items-center gap-1 even:border-l sm:[&:not(:first-child)]:border-l">
        <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 sm:text-sm"><Icon className="size-4" />{label}</span>
        <strong className="text-xl tabular-nums text-slate-900">{value}</strong>
      </div>)}
    </div>
    <dl className="grid md:grid-cols-2">
      {fields.map(([name, value]) => <div key={name} className="grid min-w-0 grid-cols-[36%_1fr] border-b border-slate-100 text-sm md:odd:border-r">
        <dt className="flex items-center bg-slate-50 px-3 py-3.5 text-slate-600 sm:px-5">{name}</dt>
        <dd className="min-w-0 self-center px-3 py-3.5 [overflow-wrap:anywhere] sm:px-5">{value === 0 ? 0 : value || '—'}</dd>
      </div>)}
    </dl>
    <CountryDataNote />
  </>;
}

function MemberActions({ member }: { member: Details }) {
  const [dialog, setDialog] = useState<'product' | 'ban' | 'unban' | null>(null);
  const [plan, setPlan] = useState('');
  const client = useQueryClient();
  const { toast } = useToast();
  const access = subscriptionAccess(member.subscription);
  const canGrant = member.isActive && !access.active && !(member.subscription?.isActive && access.status === 'invalid_expiry');
  const banLabel = member.banned ? 'Unban' : 'Ban';
  const mutation = useMutation({
    mutationFn: (command: { action: 'ban'; banned: boolean } | { action: 'product'; plan: string }) => {
      const { action, ...body } = command;
      return apiRequest('POST', `/api/admin/users/${encodeURIComponent(member._id)}/${action}`, { body });
    },
    retry: false,
    onSuccess: (_, command) => {
      setDialog(null);
      toast({ title: command.action === 'product' ? 'Product assigned' : command.banned ? 'Member banned' : 'Member unbanned',
        description: member.fullName || member.email });
    },
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['/api/admin/users'] }),
        client.invalidateQueries({ queryKey: ['admin-member', member._id] }),
      ]);
    },
  });
  const busy = mutation.isPending;
  function open(action: 'ban' | 'unban' | 'product') {
    mutation.reset();
    setPlan('');
    setDialog(action);
  }
  if (member.role !== 'user') return null;
  const product = dialog === 'product';
  const unban = dialog === 'unban';
  const actionLabel = unban ? 'Unban member' : 'Ban member';
  return <div className="flex shrink-0 items-center gap-2">
    <Button size="sm" variant="ghost" disabled={busy || (!member.isActive && !member.banned)}
      className={member.banned ? 'text-emerald-700' : 'text-red-600 hover:bg-red-50 hover:text-red-700'} onClick={() => open(member.banned ? 'unban' : 'ban')}>
      {member.banned ? <CheckCircle2 /> : <Ban />}{banLabel}
    </Button>
    <Button size="sm" disabled={busy || !member.isActive} className="bg-pink-600 text-white hover:bg-pink-700" onClick={() => open('product')}>
      <ShoppingCart />Assign product
    </Button>
    <Dialog open={!!dialog} onOpenChange={open => { if (!open && !busy) setDialog(null); }}>
      <DialogContent aria-busy={busy} className="aria-busy:[&>button:last-child]:hidden max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-xl bg-white text-slate-900">
        <DialogHeader>
          <DialogTitle>{product ? 'Assign product' : actionLabel + '?'}</DialogTitle>
          <DialogDescription className="break-words">{member.fullName} · {member.email}</DialogDescription>
        </DialogHeader>
        {product ? canGrant ? <>
          <fieldset className="space-y-2" disabled={busy}>
            <legend className="mb-2 text-sm font-medium">Choose a product</legend>
            {['remove_ads','premium_monthly','premium_quarterly','premium_yearly'].map(id =>
              <label key={id} className={'flex cursor-pointer items-center gap-3 rounded-lg border p-3 text-sm font-medium ' +
                (plan === id ? 'border-pink-400 bg-pink-50' : 'border-slate-200')}>
                <input className="accent-pink-600" type="radio" name="product" value={id} checked={plan === id} onChange={() => setPlan(id)} />
                {id === 'remove_ads' ? 'No Ads · Yearly' : planNames[id]}
              </label>)}
          </fieldset>
          <p className="text-sm text-slate-600">Access starts immediately. The member will not be charged and access will not renew automatically.</p>
        </> : <p className="text-sm">This account already has access or requires a plan review. Check the existing plan before assigning a product.</p>
          : <p className="text-sm">{unban
            ? 'The member will be able to sign in again. Previous sessions remain signed out.'
            : 'This signs the member out and blocks sign-in. Their data and subscription will be kept. Billing will continue for paid subscriptions.'}</p>}
        {mutation.isError && <p role="alert" className="text-sm text-red-700">Could not complete the change. Check the account and plan, then try again.</p>}
        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={busy} onClick={() => setDialog(null)}>{product && !canGrant ? 'Close' : 'Cancel'}</Button>
          {(!product || canGrant) && <Button disabled={busy || (product ? !plan : unban !== !!member.banned || (!unban && !member.isActive))}
            className={product ? 'bg-pink-600 text-white hover:bg-pink-700' : undefined}
            variant={!product && !unban ? 'destructive' : 'default'}
            onClick={() => mutation.mutate(product ? { action: 'product', plan } : { action: 'ban', banned: !unban })}>
            {busy && <Loader2 className="animate-spin" />}{product ? 'Confirm assignment' : actionLabel}
          </Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}

function ActivityRow({ section, item }: { section: Section; item: Activity }) {
  let title = item.name;
  let info = [item.country, item.genre].filter(Boolean).join(' · ');
  let metric: string | null = null;
  if (section === 'listening') metric = duration(item.seconds);
  if (section === 'orders') {
    title = planNames[item.plan || ''] || item.plan;
    info = [item.provider, item.status, item.environment].filter(Boolean).join(' · ');
    if (item.amount != null && item.currency && /^[A-Z]{3}$/.test(item.currency)) {
      const format = new Intl.NumberFormat(undefined, { style: 'currency', currency: item.currency });
      const scale = item.minor_units ? 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2) : 1;
      metric = format.format(Number(item.amount) / scale);
    }
  }
  if (section === 'logins') {
    title = item.method === 'admin' ? item.event?.replaceAll('_', ' ') : item.ok ? 'Signed in' : 'Sign-in blocked';
    info = [item.method, item.plan && planNames[item.plan], item.device && (DEVICE_LABELS[item.device] || item.device)].filter(Boolean).join(' · ');
  }
  if (section === 'feedback') {
    title = item.subject;
    info = item.message || '';
    metric = item.status || '';
  }
  return <li className="flex flex-wrap items-center gap-x-6 gap-y-1 py-4 text-sm">
    <div className="min-w-[50%] flex-1 [overflow-wrap:anywhere]">
      <div className="font-medium first-letter:uppercase">{title}</div>
      {info && <p className="mt-1 whitespace-pre-line text-slate-500">{info}</p>}
    </div>
    {metric && <span className="font-medium tabular-nums">{metric}</span>}
    <time className="text-xs text-slate-500" dateTime={item.at}>{dateTime(item.at)}</time>
  </li>;
}

function MemberHistory({ member, section }: { member: Details; section: Section }) {
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, refetch } = useQuery<{ items: Activity[]; hasMore: boolean }>({
    queryKey: ['admin-member', member._id, section, page],
    queryFn: async ({ signal }) => (await apiRequest('GET',
      `/api/admin/users/${encodeURIComponent(member._id)}/details/${section}?page=${page}`, { signal })).json(),
    retry: 1, gcTime: 0,
  });
  const title = { favorites: 'Favorite stations', listening: 'Listening history', orders: 'Store orders',
    logins: 'Sign-in and account activity', feedback: 'Member feedback' }[section];
  return <div className="px-4 py-6 sm:px-7">
    {section === 'listening' && page === 1 && <div className="mb-7">
      <div className="flex flex-wrap justify-between gap-2">
        <h2 className="font-semibold">Most listened stations</h2>
        <span className="text-sm text-slate-600">{duration(member.seconds)} total · {member.stations} stations</span>
      </div>
      <ol className="mt-4 space-y-3">
        {member.topStations.map(({ name, seconds }, index) => <li key={index} className="flex items-center gap-3 text-sm">
          <span className="w-[36%] max-w-52 truncate" title={name}>{name}</span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-pink-500" style={{ width: (100 * seconds / Math.max(1, member.topStations[0].seconds)) + '%' }} />
          </div>
          <span className="w-16 text-right tabular-nums">{duration(seconds)}</span>
        </li>)}
      </ol>
    </div>}
    <h2 className="border-b pb-3 font-semibold">{title}</h2>
    {isLoading ? <p className="py-8 text-center" role="status">Loading…</p>
      : isError ? <div role="alert" className="py-6">Unable to load records. <Button variant="outline" onClick={() => refetch()}>Retry</Button></div>
      : !data?.items.length ? <p className="py-12 text-center text-sm text-slate-500">No records found.</p>
      : <ul className="divide-y divide-slate-100">{data.items.map((item, index) =>
          <ActivityRow key={index} section={section} item={item} />)}</ul>}
    {(page > 1 || data?.hasMore) && <div className="flex items-center justify-end gap-3 border-t pt-4 text-sm">
      <Button variant="outline" size="sm" disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft />Previous</Button>
      <span>Page {page}</span>
      <Button variant="outline" size="sm" disabled={!data?.hasMore} onClick={() => setPage(page + 1)}>Next<ChevronRight /></Button>
    </div>}
  </div>;
}

export function AdminMemberDetails({ id, onBack, presence }: { id: string; presence?: MemberPresence; onBack: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView?.({ block: 'nearest' });
  }, [id]);
  const { data: member, isError, refetch } = useQuery<Details>({
    queryKey: ['admin-member', id],
    queryFn: async ({ signal }) => (await apiRequest('GET', `/api/admin/users/${encodeURIComponent(id)}/details`, { signal })).json(),
    retry: 1, gcTime: 0,
  });
  return <div className="mx-auto w-full max-w-[1600px] px-4 py-5 sm:p-6 lg:px-8">
    <article className="overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-sm">
      <header className="flex items-center gap-3 border-b px-4 py-4 sm:px-6">
        <Button size="icon" variant="ghost" className="shrink-0" aria-label="Back to users" onClick={onBack}><ArrowLeft /></Button>
        <h1 ref={heading} tabIndex={-1} className="min-w-0 outline-none text-xl font-bold tracking-tight [overflow-wrap:anywhere]">
          {member ? (member.fullName || member.username || member.email) + ' – Member details' : 'Member details'}
        </h1>
      </header>
      {!member ? isError ? <p role="alert" className="p-8">Member unavailable. <Button variant="outline" onClick={() => refetch()}>Retry</Button></p>
        : <p role="status" className="p-8">Loading member…</p>
        : <Tabs defaultValue="profile">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-4 pb-2 sm:px-6 xl:pb-0">
            <div className="max-w-full overflow-x-auto max-sm:w-full">
              <TabsList className="h-auto gap-3 rounded-none bg-transparent p-0 max-sm:grid max-sm:grid-cols-3 max-sm:gap-0 sm:gap-5">
                <TabsTrigger value="profile" className="member-tab"><UserRound />Profile</TabsTrigger>
                {sections.map(([key, title, Icon]) => <TabsTrigger key={key} value={key} className="member-tab">
                  <Icon />{title}
                </TabsTrigger>)}
              </TabsList>
            </div>
            <MemberActions member={member} />
          </div>
          <TabsContent value="profile" className="mt-0"><Profile member={member} presence={presence} /></TabsContent>
          {sections.map(([key]) => <TabsContent key={key} value={key} className="mt-0">
            <MemberHistory member={member} section={key} />
          </TabsContent>)}
        </Tabs>}
    </article>
  </div>;
}
