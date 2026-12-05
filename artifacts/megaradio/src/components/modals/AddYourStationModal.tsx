import { useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { COUNTRY_TO_CODE } from '@workspace/seo-shared/seo-config';
import { genreDisplayName } from '@workspace/seo-shared/genre-localization';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useTranslation } from '@/hooks/useTranslation';
import { apiFetch, apiRequest } from '@/lib/queryClient';
import { cn } from '@/lib/utils';
import { getLocalizedCountryDisplayName } from '@/utils/localized-country';
import { countryFlagUrl } from '@/utils/country-flag';
import styles from './AddYourStationModal.module.css';
import { stationSubmissionLabel, type StationSubmissionLabel } from './station-submission-copy';
import { StationChoiceField, StationCityField } from './station-submission-picker';

interface AddYourStationModalProps {
  isOpen: boolean;
  onClose: () => void;
  returnFocusTo: HTMLElement;
}

const genres = ['Pop', 'Rock', 'Jazz', 'Classical', 'Electronic', 'Country', 'Hip Hop', 'R&B', 'Folk', 'Blues', 'Reggae', 'Dance', 'Ambient'];
const countries = new Map(Object.entries(COUNTRY_TO_CODE).reverse().map(([name, code]) => [code, name]));
const emptyForm = { name: '', email: '', stream_url: '', genre: '', website: '', country: '', state: '' };
type Field = keyof typeof emptyForm;
type Errors = Partial<Record<Field | 'logo', string>>;
type Status = 'required' | 'invalid' | 'failed' | 'success' | null;
const logoTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const fieldOrder = ['name', 'email', 'stream_url', 'genre', 'website', 'country', 'state'] as const;

function isWebUrl(value: string) {
  if (!/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password;
  } catch {
    return false;
  }
}

async function isValidLogo(file: File) {
  if (!logoTypes.includes(file.type) || !file.size || file.size > 500_000) return false;
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image.naturalWidth <= 300 && image.naturalHeight <= 300;
  } catch {
    return false;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function AddYourStationModal({ isOpen, onClose, returnFocusTo }: AddYourStationModalProps) {
  const { language, localeTranslations } = useTranslation();
  const label = (key: StationSubmissionLabel) => stationSubmissionLabel(key, language, localeTranslations);
  const id = useId();
  const [dialog, setDialog] = useState<HTMLDivElement | null>(null);
  const formElement = useRef<HTMLFormElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const submissionPending = useRef(false);
  const logoVersion = useRef(0);
  const pendingErrorFocus = useRef<Field | 'logo' | undefined>(undefined);

  const [values, setValues] = useState(emptyForm);
  const [logo, setLogo] = useState<File | null>(null);
  const [checkingLogo, setCheckingLogo] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [status, setStatus] = useState<Status>(null);
  const [sending, setSending] = useState(false);

  const countryOptions = useMemo(() => Array.from(countries, ([code, name]) => ({
    code, name, title: getLocalizedCountryDisplayName(name, language || 'en'), flag: countryFlagUrl(code),
  }))
    .sort((a, b) => a.title.localeCompare(b.title, language || 'en')), [language]);
  const { data: countryCities, isPlaceholderData } = useQuery<Array<{ name: string }>>({
    queryKey: ['/api/cities/precomputed', values.country],
    enabled: isOpen && !!values.country && values.country !== 'Other',
    queryFn: async ({ signal }) => {
      const response = await apiRequest('GET', `/api/cities/precomputed?country=${encodeURIComponent(values.country)}`, { signal });
      return (await response.json()).data?.cities ?? [];
    },
    staleTime: 24 * 60 * 60 * 1000,
    retry: false,
  });

  const cities = useMemo(() => {
    if (!values.country || values.country === 'Other' || !Array.isArray(countryCities) || isPlaceholderData) return [];
    const names = countryCities.map(city => typeof city?.name === 'string' ? city.name.trim() : '');
    return [...new Set(names.filter(Boolean))];
  }, [countryCities, isPlaceholderData, values.country]);

  useLayoutEffect(() => {
    if (status === 'success' && !sending) closeButton.current?.focus();
  }, [status, sending]);

  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    if (!isOpen || !dialog || !viewport) return;
    const update = () => {
      dialog.style.setProperty('--station-viewport-height', `${viewport.height}px`);
      dialog.style.setProperty('--station-viewport-top', `${viewport.offsetTop}px`);
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, [dialog, isOpen]);

  useLayoutEffect(() => {
    const field = pendingErrorFocus.current;
    if (!field || sending) return;
    pendingErrorFocus.current = undefined;
    formElement.current?.querySelector<HTMLElement>(`[data-station-field="${field}"]`)?.focus();
  }, [errors, sending]);

  function updateField(field: Field, value: string) {
    setValues(previous => ({
      ...previous,
      [field]: value,
      ...(field === 'country' && previous.country && previous.country !== value ? { state: '' } : {}),
    }));
    setErrors(previous => ({ ...previous, [field]: undefined, ...(field === 'country' ? { state: undefined } : {}) }));
    setStatus(null);
  }

  function close() {
    if (submissionPending.current) return;
    logoVersion.current++;
    setValues(emptyForm);
    setLogo(null);
    setCheckingLogo(false);
    setDragging(false);
    setErrors({});
    setStatus(null);
    onClose();
  }

  async function chooseLogo(file?: File) {
    if (!file || submissionPending.current || status === 'success') return;
    const version = ++logoVersion.current;
    setCheckingLogo(true);
    setStatus(null);
    const valid = await isValidLogo(file);
    if (version !== logoVersion.current) return;
    setCheckingLogo(false);
    setLogo(valid ? file : null);
    setErrors(previous => ({ ...previous, logo: valid ? undefined : label('logoInvalid') }));
  }

  function removeLogo() {
    logoVersion.current++;
    setCheckingLogo(false);
    setLogo(null);
    setErrors(previous => ({ ...previous, logo: undefined }));
    setStatus(null);
  }

  function showErrors(nextErrors: Errors, nextStatus: Status) {
    pendingErrorFocus.current = ([...fieldOrder, 'logo'] as const).find(field => nextErrors[field]);
    setErrors(nextErrors);
    setStatus(nextStatus);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionPending.current || checkingLogo || status === 'success') return;
    const data = Object.fromEntries(fieldOrder.map(field => [field, values[field].trim()])) as typeof emptyForm;
    const nextErrors: Errors = {};
    for (const field of ['name', 'email', 'stream_url'] as const) {
      if (!data[field]) nextErrors[field] = label('needed');
    }
    const missing = Object.keys(nextErrors).length > 0;
    if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) nextErrors.email = label('emailInvalid');
    for (const field of ['stream_url', 'website'] as const) {
      if (data[field] && !isWebUrl(data[field])) nextErrors[field] = label('urlInvalid');
    }
    if (errors.logo) nextErrors.logo = errors.logo;
    if (Object.keys(nextErrors).length) {
      showErrors(nextErrors, missing ? 'required' : 'invalid');
      return;
    }

    submissionPending.current = true;
    setSending(true);
    setStatus(null);
    const request = new AbortController();
    const timeout = window.setTimeout(() => request.abort(), 30_000);
    try {
      const body = new FormData();
      for (const field of fieldOrder) body.append(field, data[field]);
      if (logo) body.append('logo', logo);
      const response = await apiFetch('/api/station-submissions', { method: 'POST', body, signal: request.signal });
      const result = await response.json();
      if (response.ok && result.success === true) {
        setStatus('success');
      } else if (result.errors && typeof result.errors === 'object') {
        const serverErrors: Errors = {};
        for (const field of fieldOrder) {
          if (result.errors[field]) serverErrors[field] = label('invalid');
        }
        if (result.errors.logo) serverErrors.logo = label('logoInvalid');
        showErrors(serverErrors, Object.keys(serverErrors).length ? 'invalid' : 'failed');
      } else {
        setStatus('failed');
      }
    } catch {
      setStatus('failed');
    } finally {
      window.clearTimeout(timeout);
      submissionPending.current = false;
      setSending(false);
    }
  }

  function errorMessage(field: Field | 'logo') {
    return errors[field] && <p className={styles.error} id={`${id}-${field}`}>{errors[field]}</p>;
  }

  function fieldProps(field: Field | 'logo') {
    return {
      'aria-label': label(field),
      'aria-invalid': !!errors[field],
      'aria-describedby': errors[field] ? `${id}-${field}` : undefined,
      'data-station-field': field,
    };
  }

  function input(field: 'name' | 'email' | 'stream_url' | 'website', type: 'text' | 'email' | 'url', maxLength: number) {
    return (
      <div>
        <Input {...fieldProps(field)} className={styles.control} name={field} type={type}
          placeholder={label(field)} maxLength={maxLength} value={values[field]} required={field !== 'website'}
          autoComplete={field === 'email' ? 'email' : 'off'}
          onChange={event => updateField(field, event.target.value)} />
        {errorMessage(field)}
      </div>
    );
  }

  const complete = status === 'success';
  const controlsDisabled = sending || complete;
  const other = { name: 'Other', title: label('other') };
  return (
    <Dialog.Root open={isOpen} onOpenChange={open => { if (!open) close(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content className={styles.dialog} ref={setDialog} tabIndex={-1}
          onOpenAutoFocus={event => {
            event.preventDefault();
            formElement.current?.closest<HTMLElement>('[role="dialog"]')?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={event => {
            event.preventDefault();
            if (returnFocusTo.isConnected) returnFocusTo.focus({ preventScroll: true });
          }}>
          <div className={styles.dialogScroller}>
            <Dialog.Title className={styles.title}>{label('title')}</Dialog.Title>
            <Dialog.Description className={styles.description}>{label('description')}</Dialog.Description>
            <form className={styles.form} ref={formElement} onSubmit={submit} noValidate aria-busy={sending}>
              <fieldset disabled={controlsDisabled} className={styles.fields}>
                {input('name', 'text', 160)}
                {input('email', 'email', 254)}
                {input('stream_url', 'url', 2048)}
                <div>
                  <StationChoiceField field={fieldProps('genre')} value={values.genre} onChange={value => updateField('genre', value)}
                    disabled={controlsDisabled} container={dialog} searchLabel={label('searchGenre')} emptyLabel={label('noOptions')}
                    clearLabel={label('clearOption')}
                    choices={[...genres.map(name => ({ name, title: genreDisplayName({ name }, language) })), other]} />
                  {errorMessage('genre')}
                </div>
                {input('website', 'url', 2048)}
                <div>
                  <StationChoiceField field={fieldProps('country')} value={values.country} onChange={value => updateField('country', value)}
                    disabled={controlsDisabled} container={dialog} searchLabel={label('searchCountry')} emptyLabel={label('noOptions')}
                    clearLabel={label('clearOption')} choices={[...countryOptions, other]} />
                  {errorMessage('country')}
                </div>
                <div>
                  <StationCityField key={values.country} field={fieldProps('state')} value={values.state} onChange={value => updateField('state', value)}
                    disabled={controlsDisabled} container={dialog} placeholder={label('manualCity')} cities={cities} suggestionLabel={label('citySuggestions')} />
                  {errorMessage('state')}
                </div>
                <div>
                  <input ref={uploadInput} hidden type="file" accept={logoTypes.join(',')} onChange={event => {
                    void chooseLogo(event.target.files?.[0]);
                    event.target.value = '';
                  }} />
                  <button {...fieldProps('logo')} type="button" className={cn(styles.dropzone, dragging && styles.dragging)}
                    aria-describedby={errors.logo ? `${id}-logo-limit ${id}-logo` : `${id}-logo-limit`}
                    onClick={() => uploadInput.current?.click()}
                    onDragOver={event => { event.preventDefault(); setDragging(true); }}
                    onDragLeave={event => {
                      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
                    }}
                    onDrop={event => {
                      event.preventDefault();
                      setDragging(false);
                      void chooseLogo(event.dataTransfer.files[0]);
                    }}>
                    <span className={styles.logoTitle}>{label('logo')}</span>
                    <span className={styles.logoInstruction}>{logo?.name ?? label('upload')}</span>
                    <span id={`${id}-logo-limit`} className={styles.logoLimit}>{label('logoLimit')}</span>
                  </button>
                  {(logo || errors.logo || checkingLogo) && !complete && (
                    <button type="button" className={styles.removeLogo} onClick={removeLogo}>
                      {label('remove_logo')}
                    </button>
                  )}
                  {errorMessage('logo')}
                </div>
              </fieldset>
              <div className={styles.actions}>
                <Button variant="outline" type="button" ref={closeButton} className={styles.cancel} onClick={close} disabled={sending}>
                  {label(complete ? 'close' : 'cancel')}
                </Button>
                <Button type="submit" className={styles.send} disabled={sending || checkingLogo || complete}>
                  {label(sending ? 'sending' : 'send')}
                </Button>
              </div>
            </form>
            {status && <p role={complete ? 'status' : 'alert'} className={cn(styles.status, complete && styles.success)}>{label(status)}</p>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
