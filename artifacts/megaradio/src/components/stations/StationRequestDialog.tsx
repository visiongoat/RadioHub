import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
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

const options = { claim: ShieldCheck, update: PencilLine, remove: Unlink, rights: Flag };
type Kind = keyof typeof options;
type Copy = keyof typeof requestCopy;
type Check = { question: string; challenge: string };
const endpoint = '/api/station-rights';
const field =
  'mt-1.5 block w-full min-w-0 rounded-md border border-[#494949] bg-[#202020] px-3 py-2.5 text-[15px] font-normal text-white placeholder:text-[#999] focus:border-[#ff4199] focus:outline-none focus:ring-1 focus:ring-[#ff4199]';
const primary =
  'flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-[#ff4199] px-4 py-2 text-sm font-medium text-white hover:bg-[#e32c83] disabled:opacity-60';
const link =
  'flex items-center justify-center gap-1 text-[13px] text-[#ccc] hover:text-white focus-visible:outline-[#ff4199]';
type Station = { _id: string; name: string; favicon?: string; country?: string; slug?: string };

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
}: {
  station?: Station;
  reportTrigger?: HTMLButtonElement;
}) {
  const [station, setStation] = useState(initialStation);
  const [contentUrl, setContentUrl] = useState('');
  const { language, t } = useTranslation();
  const locale = language === 'tr' || language === 'de' ? language : 'en';
  const copy = (key: Copy) =>
    t('station_request_' + key, requestCopy[key][locale === 'tr' ? 0 : locale === 'de' ? 2 : 1]);
  const [kind, setKind] = useState<Kind | undefined>(reportTrigger || !station ? 'rights' : undefined);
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
  const stage = receipt ? 'done' : verification ? 'otp' : kind || 'choose';

  useEffect(() => {
    if (modal.current) modal.current.scrollTop = 0;
    heading.current?.focus({ preventScroll: true });
  }, [stage]);

  useEffect(() => {
    if (!kind || verification || receipt) return;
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
  }, [kind, verification, receipt, retry]);

  function back() {
    setError(undefined);
    setCode('');
    if (verification) setVerification('');
    else {
      setKind(undefined);
      setForm((prev) => ({ ...prev, attested: false, details: '' }));
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !kind || (!verification && !challenge)) return;
    setBusy(true);
    setError(undefined);
    try {
      const input = { ...form, kind, ...(station ? { stationId: station._id } : { contentUrl }) };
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
      className="radio-theme max-h-[92dvh] w-[calc(100%-32px)] max-w-[444px] gap-5 overflow-y-auto overscroll-contain rounded-2xl border-[#686868] bg-[#101010] p-5 text-white sm:rounded-2xl sm:p-7"
      dismiss={
        <DialogClose
          aria-label={copy('close')}
          className="absolute end-3 top-3 grid size-9 place-items-center rounded-full text-[#bababa] hover:bg-white/10 hover:text-white"
        >
          <X size={19} />
        </DialogClose>
      }
    >
      <div className="flex items-center gap-3 pe-8">
        {station ? (
          <StationLogo station={station} size="md" className="shrink-0 rounded-lg" />
        ) : (
          <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-[#282828] text-[#ff4199]">
            <Flag size={21} aria-hidden />
          </span>
        )}
        <div className="min-w-0">
          <p className="truncate text-[13px] text-[#bbb]">{station?.name ?? 'MegaRadio'}</p>
          <DialogTitle
            ref={heading}
            tabIndex={-1}
            className="mt-1 text-[19px] font-bold leading-tight tracking-normal outline-none"
          >
            {copy(stage === 'choose' ? 'title' : stage)}
          </DialogTitle>
        </div>
      </div>
      <DialogDescription className="sr-only">{copy('manual')}</DialogDescription>
      {!kind ? (
        <>
          <div>
            <p className="mb-3 text-sm text-[#ccc]">{copy('choose')}</p>
            <div className="overflow-hidden rounded-xl border border-[#373737] bg-[#1d1d1d]">
              {(Object.keys(options) as Kind[]).map((key) => {
                const Icon = options[key];
                return (
                  <button
                    type="button"
                    key={key}
                    onClick={() => setKind(key)}
                    className="flex min-h-14 w-full items-center gap-3 border-b border-[#353535] px-4 py-3 text-start text-[15px] font-medium last:border-0 hover:bg-[#282828] focus-visible:outline-offset-[-3px]"
                  >
                    <Icon size={19} className="shrink-0 text-[#ff4199]" aria-hidden />
                    {copy(key)}
                    <ChevronRight className="ms-auto text-[#aaa] rtl:rotate-180" size={17} aria-hidden />
                  </button>
                );
              })}
            </div>
          </div>
          <p className="text-center text-[13px] leading-5 text-[#b8b8b8]">{copy('manual')}</p>
        </>
      ) : receipt ? (
        <div role="status" className="grid justify-items-center gap-4 text-center">
          <CircleCheck size={42} className="text-[#ff4199]" />
          <p className="text-sm leading-5 text-[#ddd]">{copy('received')}</p>
          <code className="select-all break-all text-xs text-[#ddd]">{receipt}</code>
          <DialogClose className={primary}>{copy('close')}</DialogClose>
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
            {verification ? (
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
                <p className="text-sm font-normal leading-5 text-[#ccc]">{copy(`${kind}Hint`)}</p>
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
                  {kind !== 'rights' && (
                    <span className="mt-1 block text-xs font-normal leading-4 text-[#aaa]">
                      {copy('contact')}
                    </span>
                  )}
                </label>
                <label>
                  {copy('details')}
                  <textarea
                    className={field + ' min-h-[82px] resize-y'}
                    required
                    minLength={12}
                    maxLength={3000}
                    rows={3}
                    value={form.details}
                    placeholder={copy('private')}
                    onChange={(e) => setForm({ ...form, details: e.target.value })}
                  />
                </label>
                <div className="flex items-center gap-2">
                  <label className="flex flex-1 items-center gap-2">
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
                  {copy(kind === 'rights' ? 'rightsConfirm' : 'confirm')}
                </label>
              </>
            )}
            {error && (
              <p role="alert" className="text-sm text-[#ff97c5]">
                {copy(error)}
              </p>
            )}
            <button
              className={primary}
              type="submit"
              disabled={busy || (!verification && !challenge) || error === 'expired' || error === 'duplicate'}
            >
              {busy && <Loader2 className="animate-spin" size={16} />}
              {copy(verification ? 'finish' : kind === 'rights' ? 'submit' : 'send')}
            </button>
            {!reportTrigger && station && (
              <div className="flex justify-between">
                <button type="button" className={link} disabled={busy} onClick={back}>
                  <ArrowLeft size={15} />
                  {copy('back')}
                </button>
                {verification && (
                  <button type="button" className={link} disabled={busy} onClick={back}>
                    {copy('resend')}
                  </button>
                )}
              </div>
            )}
          </fieldset>
        </form>
      )}
    </DialogContent>
  );
}
