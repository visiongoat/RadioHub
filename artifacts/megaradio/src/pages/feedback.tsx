import type { FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "@/hooks/useTranslation";
import { apiRequest } from "@/lib/queryClient";
import "./feedback.css";

export function Feedback() {
  const { t, language } = useTranslation();
  const isTurkish = language === 'tr';
  const emailLabel = t('auth_email_placeholder', isTurkish ? 'E-posta' : 'E-Mail');
  const messageLabel = t('feedback_message_placeholder', language === 'en'
    ? 'Anything you want to say'
    : t('contact_message_placeholder', isTurkish ? 'Geri bildiriminizi yazın' : 'Anything you want to say'));

  const { mutate, reset, isPending, isSuccess, isError } = useMutation({
    mutationFn: async (data: { email: string; message: string }) => {
      const response = await apiRequest('POST', '/api/feedback', { body: { type: 'FEEDBACK', ...data } });
      const result = await response.json();
      if (result.success !== true) throw new Error('Feedback was not saved');
    },
  });

  function submitForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending) return;

    const form = event.currentTarget;
    const values = new FormData(form);
    const email = String(values.get('email') ?? '').trim();
    const message = String(values.get('message') ?? '').trim();
    if (!email || !message) return;

    mutate({ email, message }, { onSuccess: () => form.reset() });
  }

  return (
    <div className="feedback-page">
      <div className="feedback-page__title">
        <h1 className="container">{t('footer_feedback', isTurkish ? 'Geri Bildirim' : 'Feedback')}</h1>
      </div>
      <section className="feedback-page__body" aria-labelledby="feedback-heading">
        <h2 id="feedback-heading">
          {t('general_send_us_feedback_and_report', isTurkish ? 'Geri bildiriminizi gönderin ve sorunları bildirin' : 'Send us feedback and report')}
        </h2>
        <form className="feedback-page__form" onSubmit={submitForm} onChange={() => { if (isSuccess || isError) reset(); }}>
          <div className="feedback-page__email">
            <img src="/icons/auth-web/name.svg" alt="" width={24} height={24} />
            <input
              type="email"
              name="email"
              autoComplete="email"
              aria-label={emailLabel}
              placeholder={emailLabel}
              maxLength={254}
              readOnly={isPending}
              required
            />
          </div>
          <textarea
            name="message"
            aria-label={messageLabel}
            placeholder={messageLabel}
            maxLength={10_000}
            readOnly={isPending}
            required
            onInput={event => {
              const field = event.currentTarget;
              const whitespaceOnly = field.value.length > 0 && !field.value.trim();
              field.setCustomValidity(whitespaceOnly ? t('feedback_message_required', isTurkish ? 'Geri bildiriminizi yazın.' : 'Enter a message.') : '');
            }}
          />
          <button type="submit" disabled={isPending}>
            {isPending ? t('general_sending', isTurkish ? 'Gönderiliyor…' : 'Sending…') : t('general_send', isTurkish ? 'Gönder' : 'Send')}
          </button>
          <div className="feedback-page__result">
            <p role="status">
              {isSuccess && t('general_thank_you_for_your_feedback', isTurkish ? 'Geri bildiriminiz gönderildi!' : 'Your feedback sent!')}
            </p>
            {isError && (
              <p role="alert">
                {t('general_error_message', isTurkish ? 'Bir şeyler ters gitti. Lütfen tekrar deneyin.' : 'Something went wrong. Please try again.')}
              </p>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}
