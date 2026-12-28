import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, ChevronRight, Mail, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { apiFetch, apiRequest } from '@/lib/queryClient';
import { useToast } from '@/hooks/use-toast';
import { asText, changeLabels, type Changes } from '@/components/stations/station-changes';

const endpoint = '/api/admin/station-requests';
const kinds = { claim: 'Ownership', update: 'Details update', remove: 'Removal', rights: 'Rights report' };
const statuses = {
  pending: 'Pending',
  review: 'In review',
  approved: 'Approved',
  rejected: 'Rejected',
  revoked: 'Revoked',
};
type Status = keyof typeof statuses;
type Action = Exclude<Status, 'pending'>;
type Entry = { actor: string; at: string; status: Action; note: string; authorityChecked: boolean };
type StationRequest = {
  id: string;
  station_id: string | null;
  content_url?: string | null;
  language?: string;
  removal_record?: { actor: string; checkedAt: string; deletedAt: string; blacklistId: string } | null;
  mail?: Array<{
    event: keyof typeof mailEvents;
    reason: string | null;
    acceptedAt: string | null;
    attempts: number;
  }> | null;
  station_name: string;
  homepage: string | null;
  name: string;
  email: string;
  kind: keyof typeof kinds;
  status: Status;
  details: string;
  proposed_changes?: Changes | null;
  created_at: string;
  history: Entry[];
  domain_match: boolean;
  email_verified_at: string | null;
  current_contact: string | null;
  listed: boolean;
};
type Page = { requests: StationRequest[]; total: number; limit: number };
const mailEvents = {
  receipt: 'Receipt',
  approved: 'Approval',
  rejected: 'Rejection',
  revoked: 'Revocation',
  removed: 'Removal confirmed',
};
const date = (value: string) =>
  new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const select = 'h-10 rounded-md border border-input bg-background pl-3 pr-9 text-sm';
const stateColor = {
  pending: 'bg-amber-100 text-amber-900',
  review: 'bg-blue-100 text-blue-900',
  approved: 'bg-emerald-100 text-emerald-900',
  rejected: 'bg-red-100 text-red-900',
  revoked: 'bg-slate-200 text-slate-800',
};
function StatusBadge({ status }: { status: Status }) {
  return (
    <Badge variant="outline" className={stateColor[status] + ' border-0 whitespace-nowrap'}>
      {statuses[status]}
    </Badge>
  );
}
function Evidence({ item }: { item: StationRequest }) {
  if (!item.email_verified_at) return <span className="text-muted-foreground">Unverified email</span>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <ShieldCheck size={16} className="shrink-0 text-emerald-600" />
      {item.domain_match ? 'Domain matches' : 'Email verified'}
    </span>
  );
}
function Review({ item, close }: { item: StationRequest; close: () => void }) {
  const [action, setAction] = useState<Action>('review');
  const [note, setNote] = useState('');
  const [publicReason, setPublicReason] = useState('');
  const [checked, setChecked] = useState(false);
  const { toast } = useToast();
  const client = useQueryClient();
  const active = item.status === 'pending' || item.status === 'review';
  const owner = item.kind === 'claim' && item.status === 'approved';
  const decision = owner ? 'revoked' : action;
  const needsCheck = decision === 'approved' || decision === 'revoked';
  const conflict = item.kind === 'claim' && !!item.current_contact && !owner;
  const confirmation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(endpoint + '/' + item.id + '/confirm-removal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (!res.ok)
        throw Error(
          res.status === 409
            ? 'No matching removal was confirmed. Check the directory and the blocklist, then refresh.'
            : 'Could not verify removal. Please try again.',
        );
    },
    onSettled: () => client.invalidateQueries({ queryKey: [endpoint] }),
    onSuccess: () => {
      close();
      toast({ title: 'Catalog removal verified', description: 'Confirmation email queued.' });
    },
  });
  const mutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(endpoint + '/' + item.id, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: decision,
          note,
          ...(decision !== 'review' && { publicReason: publicReason.trim() }),
          authorityChecked: needsCheck && checked,
          version: item.history.length,
        }),
      });
      if (!res.ok) {
        const { error } = await res.json().catch(() => ({}));
        if (error === 'existing')
          throw Error('A contact is already approved. Review the existing claim first.');
        if (res.status === 409)
          throw Error('Another reviewer updated this request. Close it and reopen the latest version.');
        if (res.status === 404) throw Error('Station or request no longer available.');
        throw Error('Could not save your decision. Please retry.');
      }
    },
    onSettled: () => client.invalidateQueries({ queryKey: [endpoint] }),
    onSuccess: () => {
      close();
      toast({ title: 'Review saved', description: item.station_name + ' · ' + statuses[decision] });
    },
  });
  return (
    <DialogContent className="max-h-[90dvh] w-[calc(100%-24px)] max-w-xl gap-4 overflow-y-auto rounded-lg p-5 sm:p-6">
      <div className="min-w-0 space-y-1 pe-7">
        <DialogTitle className="break-words text-xl">{item.station_name}</DialogTitle>
        <DialogDescription>
          {kinds[item.kind]} · {date(item.created_at)}
        </DialogDescription>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <StatusBadge status={item.status} />
        {item.listed && item.station_id ? (
          <a
            className="inline-flex items-center gap-1 font-medium text-blue-700"
            target="_blank"
            rel="noopener noreferrer"
            href={'/admin/stations?search=' + encodeURIComponent('id:' + item.station_id)}
          >
            Manage station <ArrowUpRight size={16} />
          </a>
        ) : (
          <span>{item.station_id ? 'Station no longer listed' : 'Content report'}</span>
        )}
      </div>
      <div className="grid min-w-0 gap-2 break-words rounded-lg border bg-muted/40 p-4 text-sm">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <strong>{item.name}</strong>
            <p className="break-all">{item.email}</p>
          </div>
          <a
            className="inline-flex items-center gap-1.5 text-blue-700"
            href={
              'mailto:' +
              encodeURIComponent(item.email).replace('%40', '@') +
              '?subject=' +
              encodeURIComponent('MegaRadio · ' + item.id)
            }
          >
            <Mail size={15} /> Contact
          </a>
        </div>
        <Evidence item={item} />
        <div className="break-all text-xs text-muted-foreground">
          {item.content_url
            ? 'Reported URL · ' + item.content_url
            : 'Website at submission · ' + (item.homepage || 'Not listed')}
        </div>
        {item.current_contact && (
          <p className="break-all text-xs font-medium">Approved contact · {item.current_contact}</p>
        )}
        {item.kind === 'update' && item.proposed_changes && (
          <section aria-label="Proposed changes" className="space-y-2 border-t pt-3">
            <h4 className="font-semibold">Proposed changes</h4>
            <dl className="divide-y rounded border px-3">
              {(Object.keys(changeLabels) as (keyof Changes)[]).map(key => {
                const proposed = item.proposed_changes?.[key];
                if (proposed == null) return null;
                return <div key={key} className="grid gap-1 py-2 sm:grid-cols-[9rem_minmax(0,1fr)]">
                  <dt className="text-muted-foreground">{changeLabels[key][1]}</dt>
                  <dd dir="auto" className="whitespace-pre-wrap [overflow-wrap:anywhere]">{asText(proposed, 'en')}</dd>
                </div>;
              })}
            </dl>
          </section>
        )}
        {item.details && <p className="whitespace-pre-wrap break-words border-t pt-3 leading-6">{item.details}</p>}
      </div>
      <div className="min-w-0 break-all text-xs text-muted-foreground">
        Request · {item.id}
        {item.station_id && (
          <>
            <br />
            Station · {item.station_id}
          </>
        )}
      </div>
      {item.removal_record ? (
        <section className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">
          <h3 className="font-bold">Catalog removal verified</h3>
          <p>
            Removed {date(item.removal_record.deletedAt)} · Verified by {item.removal_record.actor} on{' '}
            {date(item.removal_record.checkedAt)}
          </p>
          <p className="break-all text-xs">Blocklist record · {item.removal_record.blacklistId}</p>
          {item.listed && <strong>Station is currently listed again. Check the catalog.</strong>}
        </section>
      ) : (
        item.status === 'approved' &&
        item.station_id &&
        ['remove', 'rights'].includes(item.kind) && (
          <section className="grid gap-2 rounded-lg border p-3 text-sm">
            <h3 className="font-semibold">Catalog removal</h3>
            <p>
              Use this after a separate removal in Manage station. The server checks the catalog and blocklist
              before recording the removal and notifying the applicant.
            </p>
            <Button
              type="button"
              variant="outline"
              disabled={confirmation.isPending}
              onClick={() => confirmation.mutate()}
            >
              Verify removal and notify
            </Button>
            {confirmation.error && (
              <p role="alert" className="text-red-600">
                {confirmation.error.message}
              </p>
            )}
          </section>
        )
      )}
      {!!item.mail?.length && (
        <section className="grid min-w-0 gap-2 border-t pt-3 text-sm">
          <h3 className="font-bold">Applicant emails</h3>
          {item.mail.map((m) => (
            <div key={m.event}>
              <p>
                {mailEvents[m.event]} ·{' '}
                {m.acceptedAt
                  ? 'Accepted by provider ' + date(m.acceptedAt)
                  : m.attempts >= 5
                    ? 'Not confirmed after 5 attempts'
                    : m.attempts
                      ? 'Sending or retrying'
                      : 'Queued'}
              </p>
              {m.reason && (
                <p className="whitespace-pre-wrap break-words text-muted-foreground">{m.reason}</p>
              )}
            </div>
          ))}
        </section>
      )}
      {item.history.length > 0 && (
        <section className="min-w-0 space-y-2 border-t pt-3">
          <h3 className="text-sm font-bold">Review history</h3>
          {item.history.map((entry, i) => (
            <div key={i} className="space-y-1 border-s-2 ps-3 text-sm">
              <p className="text-xs text-muted-foreground">
                {date(entry.at)} · {entry.actor} · {statuses[entry.status]}
                {entry.authorityChecked ? ' · Evidence checked' : ''}
              </p>
              <p className="whitespace-pre-wrap break-words">{entry.note}</p>
            </div>
          ))}
        </section>
      )}
      {(active || owner) && (
        <form
          className="grid min-w-0 gap-3 border-t pt-4 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            mutation.mutate();
          }}
        >
          {owner ? (
            <h3 className="font-semibold">Revoke verified contact</h3>
          ) : (
            <label className="grid gap-1.5 font-medium">
              Decision
              <select
                className={select}
                value={action}
                onChange={(e) => {
                  setAction(e.target.value as Action);
                  setChecked(false);
                  setPublicReason('');
                  mutation.reset();
                }}
              >
                <option value="review">
                  {item.status === 'review' ? 'Add a review note' : 'Start review'}
                </option>
                <option disabled={conflict || (item.kind === 'claim' && !item.listed)} value="approved">
                  Approve request
                </option>
                <option value="rejected">Reject request</option>
              </select>
            </label>
          )}
          <p className="text-xs leading-5 text-muted-foreground">
            {conflict ? 'Resolve the existing ownership claim before approving another. ' : ''}
            {item.kind === 'claim'
              ? 'Verify the representative independently. A matching domain only proves mailbox access. Approval records a contact without granting account access.'
              : item.kind === 'rights'
                ? 'Anyone can report a violation. Check the content and evidence independently. Record the outcome and handle any catalog changes separately in Manage station.'
                : item.kind === 'update' && item.proposed_changes
                  ? 'Listeners can suggest edits. Verify each change with an independent station source. Approval only records the review. Apply verified edits separately in Manage station.'
                  : 'Verify the request through an independent station contact. This decision records the review only. Confirm any catalog changes separately in Manage station.'}
          </p>
          <label className="grid gap-1.5 font-medium">
            Internal note
            <Textarea
              required
              minLength={5}
              maxLength={1500}
              placeholder="Record the evidence checked and the reason for the decision."
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          {decision !== 'review' && (
            <label className="grid gap-1.5 font-medium">
              Reason sent to applicant ({(item.language || 'en').toUpperCase()})
              <Textarea
                required
                minLength={5}
                maxLength={900}
                placeholder="Explain the outcome without internal notes, private information or contact details."
                value={publicReason}
                onChange={(e) => setPublicReason(e.target.value)}
              />
              <span className="text-xs font-normal text-muted-foreground">
                {!item.email_verified_at && 'The recipient address is unverified. '}
                Saving queues an email with this reason and appeal instructions.
              </span>
            </label>
          )}
          {needsCheck && (
            <label className="flex items-start gap-2">
              <input
                required
                type="checkbox"
                className="mt-1"
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
              />
              {item.kind === 'rights'
                ? 'I independently checked the reported content and evidence.'
                : item.kind === 'update' && item.proposed_changes
                  ? 'I independently verified the proposed edits.'
                  : 'I independently checked the evidence and authority for this action.'}
            </label>
          )}
          {mutation.error && (
            <p role="alert" className="text-sm text-red-600">
              {mutation.error.message}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button
              variant={owner ? 'destructive' : 'default'}
              type="submit"
              disabled={
                mutation.isPending ||
                note.trim().length < 5 ||
                (decision !== 'review' && publicReason.trim().length < 5) ||
                (needsCheck && !checked)
              }
            >
              {mutation.isPending ? 'Saving…' : owner ? 'Revoke contact' : 'Save review'}
            </Button>
          </div>
        </form>
      )}
    </DialogContent>
  );
}

export default function StationRequests() {
  const [status, setStatus] = useState('');
  const [kind, setKind] = useState('');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [item, setItem] = useState<StationRequest>();
  const { data, isLoading, isError, isFetching, refetch } = useQuery<Page>({
    queryKey: [endpoint, status, kind, search, page],
    queryFn: async ({ signal }) =>
      (
        await apiRequest(
          'GET',
          endpoint + '?' + new URLSearchParams({ status, kind, search, page: String(page) }),
          { signal },
        )
      ).json(),
    gcTime: 0,
    staleTime: 0,
    retry: false,
  });
  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-5 px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Station requests</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Review station representatives, changes and rights reports.
          </p>
        </div>
        <Button
          variant="outline"
          size="icon"
          aria-label="Refresh"
          disabled={isFetching}
          onClick={() => void refetch()}
        >
          <RefreshCw size={17} className={isFetching ? 'animate-spin' : ''} />
        </Button>
      </div>
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b p-4">
          <form
            className="flex min-w-0 flex-1 basis-64 gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setSearch(query.trim());
              setPage(1);
            }}
          >
            <Input
              type="search"
              aria-label="Search requests"
              placeholder="Station, name, email or request ID"
              maxLength={120}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (!e.target.value) {
                  setSearch('');
                  setPage(1);
                }
              }}
            />
            <Button type="submit" size="icon" variant="outline" aria-label="Search">
              <Search size={16} />
            </Button>
          </form>
          <select
            aria-label="Filter by type"
            className={select}
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All types</option>
            {Object.entries(kinds).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by status"
            className={select}
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {Object.entries(statuses).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              {['Station', 'Request', 'Contact', 'Status', 'Received', ''].map((h) => (
                <TableHead key={h}>{h}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {data?.requests.map((r) => (
              <TableRow key={r.id} className="cursor-pointer" onClick={() => setItem(r)}>
                <TableCell className="max-w-56 break-words font-semibold">
                  <button className="text-start hover:underline" onClick={() => setItem(r)}>
                    {r.station_name}
                  </button>
                </TableCell>
                <TableCell>{kinds[r.kind]}</TableCell>
                <TableCell className="max-w-60 break-words">
                  {r.name}
                  <div className="mt-1 text-xs text-muted-foreground">
                    <Evidence item={r} />
                  </div>
                </TableCell>
                <TableCell>
                  <StatusBadge status={r.status} />
                  {r.removal_record && (
                    <p className="mt-1 text-xs">{r.listed ? 'Listed again' : 'Removal verified'}</p>
                  )}
                  {!r.removal_record && r.status === 'approved' && r.kind === 'remove' && (
                    <p className="mt-1 text-xs">Removal unconfirmed</p>
                  )}
                  {r.mail?.some((m) => !m.acceptedAt && m.attempts >= 5) && (
                    <p className="mt-1 text-xs text-red-600">Email needs attention</p>
                  )}
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">{date(r.created_at)}</TableCell>
                <TableCell>
                  <ChevronRight size={16} className="text-muted-foreground" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {(!data?.requests.length || isError) && (
          <p role="status" className="p-8 text-center text-sm text-muted-foreground">
            {isError
              ? 'Could not load requests. Please refresh.'
              : isLoading
                ? 'Loading requests…'
                : 'No matching requests.'}
          </p>
        )}
        {data && (
          <div className="flex items-center justify-between gap-2 border-t p-4 text-sm">
            <span>
              {data.total} {data.total === 1 ? 'request' : 'requests'} · Page {page}
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page * data.limit >= data.total}
                onClick={() => setPage(page + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>
      <Dialog
        open={!!item}
        onOpenChange={(open) => {
          if (!open) setItem(undefined);
        }}
      >
        {item && <Review key={item.id} item={item} close={() => setItem(undefined)} />}
      </Dialog>
    </div>
  );
}
