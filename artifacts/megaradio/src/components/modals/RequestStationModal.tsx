import { useMemo, useRef, useState, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useMutation } from '@tanstack/react-query';
import { COUNTRY_TO_CODE } from '@workspace/seo-shared/seo-config';
import { useTranslation } from '@/hooks/useTranslation';
import { apiRequest } from '@/lib/queryClient';
import { getLocalizedCountryDisplayName } from '@/utils/localized-country';
import { StationChoiceField } from './station-submission-picker';
import styles from './AddYourStationModal.module.css';

export default function RequestStationModal({ onClose, returnFocusTo }: { onClose: () => void; returnFocusTo: HTMLElement | null }) {
  const { t, language } = useTranslation();
  const tr = language === 'tr';
  const [dialog, setDialog] = useState<HTMLDivElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [country, setCountry] = useState('');
  const choices = useMemo(() => Array.from(
    new Map(Object.entries(COUNTRY_TO_CODE).reverse().map(([name, code]) => [code, name])),
    ([code, name]) => ({ code, name, title: getLocalizedCountryDisplayName(name, language || 'en') }),
  ).sort((a, b) => a.title.localeCompare(b.title, language || 'en')), [language]);
  const { mutate, isPending, isSuccess, isError } = useMutation({
    mutationFn: async (body: { name: string; email: string; stream_url: string; country: string; description: string }) => {
      const response = await apiRequest('POST', '/api/station-requests', { body });
      if (!(await response.json()).success) throw new Error('Station request was not saved');
    },
  });
  const title = t('modal_request_station_title', tr ? 'İstasyon Talep Et' : 'Request a Station');
  const name = t('modal_station_name_placeholder', tr ? 'İstasyon adı' : 'Station name');
  const url = t('modal_station_url_placeholder', tr ? 'İstasyon adresi' : 'Station URL');
  const email = t('auth_email_label', tr ? 'E-posta adresi' : 'Email address');
  const description = t('modal_description_placeholder', tr ? 'Eklemek istedikleriniz' : 'Anything you want to say');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending || isSuccess) return;
    const data = new FormData(event.currentTarget);
    mutate({
      name: String(data.get('name') ?? '').trim(),
      email: String(data.get('email') ?? '').trim(),
      stream_url: String(data.get('stream_url') ?? '').trim(),
      country,
      description: String(data.get('description') ?? '').trim(),
    });
  }

  return <Dialog.Root open onOpenChange={open => { if (!open && !isPending) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className={styles.overlay} />
      <Dialog.Content className={`${styles.dialog} ${styles.requestDialog}`} ref={setDialog}
        onOpenAutoFocus={event => { event.preventDefault(); heading.current?.focus({ preventScroll: true }); }}
        onCloseAutoFocus={event => {
          if (!returnFocusTo?.isConnected) return;
          event.preventDefault();
          returnFocusTo.focus({ preventScroll: true });
        }}>
        <div className={styles.dialogScroller}>
          <Dialog.Title ref={heading} tabIndex={-1} className={styles.title}>{title}</Dialog.Title>
          <Dialog.Description className={styles.description}>
            {t('modal_request_station_description', tr ? 'Aradığınız radyoyu bulamadınız mı? Bize bildirin, en kısa sürede ekleyelim.' : "Didn't find the radio station you wanted? Let us know. We will add it as soon as possible.")}
          </Dialog.Description>
          <form onSubmit={submit} className={styles.form}>
            <div className={styles.fields}>
              <input className={styles.control} name="name" aria-label={name} placeholder={name} required maxLength={160} readOnly={isPending || isSuccess} />
              <input className={styles.control} type="url" name="stream_url" aria-label={url} placeholder={url} required maxLength={2048} readOnly={isPending || isSuccess} />
              <input className={styles.control} type="email" name="email" aria-label={email} placeholder={email}
                required autoComplete="email" maxLength={254} readOnly={isPending || isSuccess} />
              <StationChoiceField field={{
                'aria-label': t('modal_select_country', tr ? 'Ülke' : 'Country'), 'data-station-field': 'country',
              }} value={country} onChange={setCountry} disabled={isPending || isSuccess} container={dialog} choices={choices}
                searchLabel={t('general_search', tr ? 'Ara' : 'Search')} emptyLabel={t('no_results', tr ? 'Sonuç bulunamadı' : 'No results')}
                clearLabel={t('general_clear', tr ? 'Temizle' : 'Clear')} />
              <textarea className={`${styles.control} ${styles.requestDescription}`} name="description"
                aria-label={description} placeholder={description} maxLength={2000} readOnly={isPending || isSuccess} />
            </div>
            <div className={styles.actions}>
              <button type="button" className={styles.cancel} onClick={onClose} disabled={isPending}>
                {isSuccess ? t('nav_close', tr ? 'Kapat' : 'Close') : t('general_cancel', tr ? 'İptal' : 'Cancel')}
              </button>
              {!isSuccess && <button type="submit" className={styles.send} disabled={isPending}>
                {isPending ? t('general_sending', tr ? 'Gönderiliyor…' : 'Sending…') : t('general_send', tr ? 'Gönder' : 'Send')}
              </button>}
            </div>
            {isSuccess && <p className="mt-6 text-center text-[#7ad664]" role="status">{t('request_station_success', tr ? 'Talebiniz alındı. Teşekkür ederiz!' : 'We got your request. Thank you!')}</p>}
            {isError && <p className="mt-6 text-center text-[#ff829f]" role="alert">{t('modal_error_try_again', tr ? 'Bir şeyler ters gitti. Lütfen tekrar deneyin.' : 'Something went wrong. Please try again.')}</p>}
          </form>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
