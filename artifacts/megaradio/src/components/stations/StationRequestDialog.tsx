import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ChevronRight,
  CircleCheck,
  Flag,
  Loader2,
  PencilLine,
  RefreshCw,
  ShieldCheck,
  Unlink,
  X,
} from 'lucide-react';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useQueryClient } from '@tanstack/react-query';
import { StationLogo } from '@/components/ui/station-logo';
import { useTranslation } from '@/hooks/useTranslation';
import { apiFetch } from '@/lib/queryClient';
import { requestCopy } from './station-request-copy';
import { StationChangeFields } from './StationChangeFields';
import { asText, changeFields, changeLabels, changedFields, currentInfo, type Changes, type StationInfo as Station } from './station-changes';

const options = { claim: ShieldCheck, update: PencilLine, remove: Unlink, rights: Flag };
type Kind = keyof typeof options;
type Copy = keyof typeof requestCopy;
type Check = { question: string; challenge: string };
const endpoint = '/api/station-rights';
const field =
  'mt-1.5 block w-full min-w-0 rounded-md border border-[#3f3f3f] bg-[#151515] px-3 py-2.5 text-base font-normal text-white placeholder:text-[#999] focus:border-[#ff4199] focus:outline-none focus:ring-1 focus:ring-[#ff4199]';
// Mobile confirmation style, with 44px touch targets around the 27px pills.
const action =
  'group inline-grid min-h-11 max-w-full place-items-center rounded-full focus-visible:outline-white disabled:opacity-60';
const pill =
  'flex min-h-[27px] min-w-[66px] items-center justify-center gap-1.5 rounded-[30px] text-center text-[13px] font-medium leading-[15px] text-white';
const primary = pill + ' bg-[#ff4199] px-3 py-1.5 group-hover:bg-[#e32c83]';
const secondary = pill + ' border-2 border-[#3f3f3f] px-2.5 py-1 group-hover:border-[#777]';
const link =
  'flex items-center justify-center gap-1 text-[13px] text-[#ccc] hover:text-white focus-visible:outline-[#ff4199]';

export function FooterRightsDialog({
  stationKey,
  trigger,
  onClose,
}: {
  stationKey?: string;
  trigger: HTMLButtonElement;
  onClose: () => void;
}) {
  const client = useQueryClient();
  // Keep the target fixed for the lifetime of the report, including navigation.
  const [station] = useState(() =>
    stationKey ? client.getQueryData<Station>(['/api/station/' + stationKey]) : undefined,
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <StationRequestDialog station={station?._id ? station : undefined} reportTrigger={trigger} />
    </Dialog>
  );
}

export default function StationRequestDialog({
  station: initialStation,
  reportTrigger,
  suggest,
}: {
  station?: Station;
  reportTrigger?: HTMLButtonElement;
  suggest?: boolean;
}) {
  const [station, setStation] = useState(initialStation);
  const [contentUrl, setContentUrl] = useState('');
  const { language, t } = useTranslation();
  const locale = language === 'tr' || language === 'de' ? language : 'en';
  const copy = (key: Copy) =>
    t('station_request_' + key, requestCopy[key][locale === 'tr' ? 0 : locale === 'de' ? 2 : 1]);
  const [kind, setKind] = useState<Kind | undefined>(reportTrigger || !station ? 'rights' : suggest ? 'update' : undefined);
  const label = (key: keyof Changes) =>
    t('station_change_' + key, changeLabels[key][locale === 'tr' ? 0 : locale === 'de' ? 2 : 1]);
  const [draft, setDraft] = useState<Changes>({});
  const [sourceUrl, setSourceUrl] = useState('');
  const [review, setReview] = useState(false);
  const current = station ? currentInfo(station) : {};
  const changes = changedFields(current, draft);
  const editing = kind === 'update' && !review;
  const [form, setForm] = useState({ name: '', email: '', details: '', attested: false });
  const [challenge, setChallenge] = useState<Check>();
  const [retry, setRetry] = useState(0);
  const [answer, setAnswer] = useState('');
  const [verification, setVerification] = useState('');
  const [code, setCode] = useState('');
  const [receipt, setReceipt] = useState('');
  const [error, setError] = useState<Copy>();
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const modal = useRef<HTMLDivElement>(null);
  const stage = receipt ? 'done' : verification ? 'otp' : kind === 'update' && review ? 'reviewChanges' : kind || 'choose';

  useEffect(() => {
    if (modal.current) modal.current.scrollTop = 0;
    heading.current?.focus({ preventScroll: true });
  }, [stage]);

  useEffect(() => {
    if (!kind || verification || receipt || editing) return;
    const abort = new AbortController();
    setAnswer('');
    setChallenge(undefined);
    void apiFetch(endpoint + '/challenge', { signal: abort.signal, cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) {
          if (!abort.signal.aborted) setError(response.status === 429 ? 'limited' : 'unavailable');
          return;
        }
        const result = await response.json();
        if (!abort.signal.aborted) setChallenge(result);
      })
      .catch(() => {
        if (!abort.signal.aborted) setError('unavailable');
      });
    return () => abort.abort();
  }, [kind, verification, receipt, retry, editing]);

  function back() {
    setError(undefined);
    setCode('');
    if (verification) setVerification('');
    else if (review) {
      setReview(false);
      setChallenge(undefined);
      setForm(prev => ({ ...prev, attested: false }));
    } else {
      setKind(undefined);
      setDraft({});
      setSourceUrl('');
      setForm((prev) => ({ ...prev, attested: false, details: '' }));
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (editing) {
      if (draft.genres && !draft.genres.length) return setError('chooseGenre');
      if (!Object.keys(changes).length) return setError('changeRequired');
      setError(undefined);
      setReview(true);
      return;
    }
    if (busy || !kind || (!verification && !challenge)) return;
    setBusy(true);
    setError(undefined);
    try {
      const input = {
        ...form, kind, ...(station ? { stationId: station._id } : { contentUrl }),
        ...(kind === 'update' ? { changes: { ...changes, ...(sourceUrl.trim() ? { sourceUrl: sourceUrl.trim() } : {}) } } : {}),
      };
      const response = await apiFetch(endpoint + (verification ? '/verify' : ''), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          verification
            ? { input, id: verification, code }
            : { input, language: locale, challenge: challenge?.challenge, answer },
        ),
      });
      const result = await response.json();
      if (!response.ok || !result.id) {
        setError(Object.hasOwn(requestCopy, result.error) ? result.error : 'unavailable');
        if (!verification) setRetry((n) => n + 1);
        else setCode('');
      } else if (result.verify) setVerification(result.id);
      else setReceipt(result.id);
    } catch {
      setError('unavailable');
    } finally {
      setBusy(false);
    }
  }

  return (
    <DialogContent
      ref={modal}
      onCloseAutoFocus={
        reportTrigger
          ? (e) => {
              e.preventDefault();
              reportTrigger.focus({ preventScroll: true });
            }
          : undefined
      }
      overlayClassName="bg-black/40 backdrop-blur-none"
      className="radio-theme w-[calc(100%-48px)] max-w-[302px] max-h-[calc(100dvh-32px)] grid-cols-[minmax(0,1fr)] gap-4 overflow-y-auto overscroll-contain rounded-[6px] border-[#292929] bg-black p-5 text-white shadow-none sm:rounded-[6px] data-[step=form]:max-w-[396px]"
      data-step={kind && !verification && !receipt ? 'form' : stage}
      data-station-edit={(editing && !receipt) || undefined}
      style={kind === 'update' && !verification && !receipt ? { width: 'min(452px, calc(100% - 32px))', maxWidth: 'none' } : undefined}
      dismiss={
        <DialogClose
          aria-label={copy('close')}
          className="absolute end-0 top-0 grid size-11 place-items-center rounded-full text-[#bababa] hover:text-white focus-visible:outline-offset-[-5px]"
        >
          <X size={18} />
        </DialogClose>
      }
    >
      <div className="min-w-0 text-center">
        <div className="mx-6 mb-3 flex items-center justify-center gap-2">
          {station ? (
            <StationLogo station={station} size="xs" alt="" className="shrink-0 rounded-[4px]" />
          ) : (
            <Flag size={19} className="shrink-0 text-[#ff4199]" aria-hidden />
          )}
          <p className="truncate text-[13px] font-medium leading-[15px] text-[#ccc]" dir="auto">
            {station?.name ?? 'MegaRadio'}
          </p>
        </div>
        <DialogTitle
          ref={heading}
          tabIndex={-1}
          className="break-words text-[20px] font-bold leading-[23px] tracking-normal outline-none"
        >
          {copy(stage === 'choose' ? 'title' : stage === 'update' && suggest ? 'suggest' : stage)}
        </DialogTitle>
        <DialogDescription className={kind ? 'sr-only' : 'mx-auto mt-2.5 max-w-[252px] text-balance text-[15px] font-medium leading-[17px] text-white'}>
          {copy(kind ? 'manual' : 'choose')}
        </DialogDescription>
      </div>
      {!kind ? (
        <>
          <div className="divide-y divide-[#292929] border-y border-[#292929]">
            {(Object.keys(options) as Kind[]).map((key) => {
              const Icon = options[key];
              return (
                <button
                  type="button"
                  key={key}
                  onClick={() => setKind(key)}
                  className="flex min-h-12 w-full items-center gap-2.5 px-1 py-2.5 text-start text-[15px] font-medium leading-5 hover:bg-[#151515] focus-visible:outline-offset-[-2px]"
                >
                  <Icon size={19} className="shrink-0 text-[#ff4199]" aria-hidden />
                  {copy(key)}
                  <ChevronRight className="ms-auto shrink-0 text-[#aaa] rtl:rotate-180" size={17} aria-hidden />
                </button>
              );
            })}
          </div>
          <p className="text-balance text-center text-[13px] leading-[17px] text-[#b8b8b8]">{copy('manual')}</p>
        </>
      ) : receipt ? (
        <div role="status" className="grid justify-items-center gap-4 text-center">
          <CircleCheck size={42} className="text-[#ff4199]" />
          <p className="text-sm leading-5 text-[#ddd]">{copy('received')}</p>
          <code className="select-all break-all text-xs text-[#ddd]">{receipt}</code>
          <DialogClose className={action}>
            <span className={primary}>{copy('close')}</span>
          </DialogClose>
        </div>
      ) : (
        <form onSubmit={submit} aria-busy={busy} className="min-w-0">
          <fieldset
            disabled={busy}
            className={`grid min-w-0 text-[13px] font-medium ${reportTrigger ? 'gap-2.5' : 'gap-4'}`}
            onChange={() => {
              if (!verification && error === 'duplicate') setError(undefined);
            }}
          >
            {editing ? (
              <StationChangeFields current={current} draft={draft} language={language} copy={copy} label={label}
                fieldClass={field} onChange={next => { setDraft(next); setError(undefined); }} />
            ) : verification ? (
              <>
                <div className="break-all text-sm font-normal leading-6 text-[#ccc]">
                  <strong className="text-white">{form.email}</strong>
                  <p className="break-normal">{copy('sent')}</p>
                </div>
                <label>
                  {copy('code')}
                  <input
                    required
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    value={code}
                    onChange={(e) => {
                      setCode(e.target.value.replace(/\D/g, ''));
                      if (error === 'invalid') setError(undefined);
                    }}
                    className={field + ' text-center text-xl tracking-[.34em]'}
                  />
                </label>
              </>
            ) : (
              <>
                {kind === 'update' ? (
                  <>
                    <dl className="grid gap-3 rounded-md border border-[#292929] bg-[#111] p-3">
                      {changeFields.filter(key => key in changes).map(key => (
                        <div key={key} className="min-w-0">
                          <dt className="text-[#ff82bd]">{label(key)}</dt>
                          <dd dir="auto" className="break-words text-sm [overflow-wrap:anywhere]">{asText(changes[key], language)}</dd>
                        </div>
                      ))}
                    </dl>
                    <label>
                      {label('sourceUrl')} · {copy('sourceHint')}
                      <input type="url" pattern="https?://.+" maxLength={2048} className={field}
                        placeholder="https://" dir="ltr" value={sourceUrl} onChange={e => setSourceUrl(e.target.value)} />
                    </label>
                  </>
                ) : <p className="text-sm font-normal leading-5 text-[#ccc]">{copy(`${kind}Hint`)}</p>}
                {reportTrigger && station && (
                  <button
                    type="button"
                    className={link + ' justify-self-start underline'}
                    onClick={() => {
                      setStation(undefined);
                      setForm((prev) => ({ ...prev, attested: false }));
                      setError(undefined);
                    }}
                  >
                    {copy('otherContent')}
                  </button>
                )}
                {!station && (
                  <label>
                    {copy('contentUrl')}
                    <input
                      type="url"
                      required
                      pattern="https?://.+"
                      maxLength={2048}
                      placeholder="https://"
                      autoComplete="off"
                      dir="ltr"
                      className={field}
                      value={contentUrl}
                      onChange={(e) => setContentUrl(e.target.value)}
                    />
                  </label>
                )}
                <label>
                  {copy('name')}
                  <input
                    className={field}
                    required
                    autoComplete="name"
                    minLength={2}
                    maxLength={120}
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </label>
                <label>
                  {copy('email')}
                  <input
                    className={field}
                    required
                    autoComplete="email"
                    type="email"
                    maxLength={254}
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                  />
                  {kind !== 'rights' && kind !== 'update' && (
                    <span className="mt-1 block text-xs font-normal leading-4 text-[#aaa]">
                      {copy('contact')}
                    </span>
                  )}
                </label>
                <label>
                  {copy('details')}{kind === 'update' && ' · ' + copy('sourceHint')}
                  <textarea
                    className={field + ' min-h-[82px] resize-y'}
                    required={kind !== 'update'}
                    minLength={kind === 'update' ? undefined : 12}
                    maxLength={3000}
                    rows={3}
                    value={form.details}
                    placeholder={copy('private')}
                    onChange={(e) => setForm({ ...form, details: e.target.value })}
                  />
                </label>
                <div className="flex items-center gap-2">
                  <label className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                    {copy('check')}
                    {challenge && (
                      <>
                        <span dir="ltr" className="ms-auto whitespace-nowrap">
                          {challenge.question} =
                        </span>
                        <input
                          required
                          inputMode="numeric"
                          pattern="[0-9]{1,2}"
                          maxLength={2}
                          className={field + ' !mt-0 !w-14 text-center'}
                          value={answer}
                          onChange={(e) => setAnswer(e.target.value.replace(/\D/g, ''))}
                        />
                      </>
                    )}
                  </label>
                  <button
                    type="button"
                    className={link + ' size-9'}
                    aria-label={copy('check')}
                    onClick={() => {
                      setError(undefined);
                      setRetry((n) => n + 1);
                    }}
                  >
                    <RefreshCw size={16} />
                  </button>
                </div>
                <label className="flex items-start gap-2 text-[13px] font-normal leading-5 text-[#ddd]">
                  <input
                    required
                    type="checkbox"
                    className="mt-0.5 size-4 shrink-0 accent-[#ff4199]"
                    checked={form.attested}
                    onChange={(e) => setForm({ ...form, attested: e.target.checked })}
                  />
                  {copy(kind === 'rights' ? 'rightsConfirm' : kind === 'update' ? 'suggestionConfirm' : 'confirm')}
                </label>
              </>
            )}
            <div className="station-request-actions flex flex-wrap items-center justify-center gap-x-[30px]">
              {error && (
                <p role="alert" className="basis-full py-1 text-center text-sm text-[#ff97c5]">
                  {copy(error)}
                </p>
              )}
              {!reportTrigger && station && !(suggest && editing) && (
                <button type="button" className={action} disabled={busy} onClick={back}>
                  <span className={secondary}>{copy('back')}</span>
                </button>
              )}
              <button
                className={action}
                type="submit"
                disabled={busy || (!editing && !verification && !challenge) || error === 'expired' || error === 'duplicate'}
              >
                <span className={primary}>
                  {busy && <Loader2 className="animate-spin" size={16} />}
                  {copy(editing ? 'continue' : verification ? 'finish' : kind === 'rights' ? 'submit' : 'send')}
                </span>
              </button>
              {verification && !reportTrigger && station && (
                <button type="button" className={link + ' min-h-11 w-full'} disabled={busy} onClick={back}>
                  {copy('resend')}
                </button>
              )}
            </div>
          </fieldset>
        </form>
      )}
    </DialogContent>
  );
}
