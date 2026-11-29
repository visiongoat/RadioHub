import { useState } from 'react';
import { Link } from 'wouter';
import { AuthFeedback, AuthField, AuthPage, validateAuthFields } from '@/components/layout/auth-page';
import { useSeoRouting } from '@/hooks/useSeoRouting';
import { useTranslation } from '@/hooks/useTranslation';
import { safeAuthReturnTo, withAuthReturnTo } from '@/lib/safe-auth-return';

export default function ForgotPassword() {
  const { getLocalizedUrl } = useSeoRouting();
  const { t, language } = useTranslation();
  const tr = language === 'tr';
  const returnTo = safeAuthReturnTo(new URLSearchParams(window.location.search).get('returnTo'));
  const [validation, setValidation] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<'idle' | 'pending' | 'sent' | 'error'>('idle');
  const title = t('auth_forgot_password', tr ? 'Şifreni mi unuttun?' : 'Forgot your password?');

  const submitForm = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const issue = validateAuthFields(event.currentTarget, language, t);
    setValidation(issue);
    if (issue) return;
    if (status === 'pending') return;
    setStatus('pending');
    try {
      const response = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: email.trim() }),
      });
      if (!response.ok) {
        setStatus('error');
        return;
      }
      setStatus('sent');
    } catch {
      setStatus('error');
    }
  };

  return (
    <AuthPage title={title} mobileHeading>
      {status !== 'sent' && <p className="auth-copy mb-6">
        {t('auth_forgot_password_description', tr ? 'E-posta adresini gir. Şifreni sıfırlamak için sana bir bağlantı gönderelim.' : 'Enter your email address to receive a password reset link.')}
      </p>}
      <form noValidate onSubmit={submitForm} className="auth-form">
        {status === 'sent' ? (
          <div className="space-y-4">
            <div className="auth-mail-sent" role="status">
              <img src="/icons/auth-web/mail-sent.svg" alt="" width="46" height="46" />
              <strong>{t('auth_check_your_email', tr ? 'E-postanı kontrol et' : 'Check your email')}</strong>
              <p>{t('auth_reset_email_sent', tr ? 'Bu adrese kayıtlı bir hesabın varsa şifre sıfırlama bağlantısı e-posta kutuna gelecek.' : 'If an account exists for this email, a password reset link will arrive in your inbox.')}</p>
            </div>
            <button type="button" className="auth-link" onClick={() => setStatus('idle')}>
              {t('auth_try_another_email', tr ? 'Başka e-posta kullan' : 'Use another email')}
            </button>
          </div>
        ) : (
          <>
            {validation && <AuthFeedback>{validation}</AuthFeedback>}
            {status === 'error' && !validation && <AuthFeedback>{t('auth_forgot_password_failed', tr ? 'Bağlantı gönderilemedi. Tekrar dene.' : 'The reset link could not be sent. Try again.')}</AuthFeedback>}
            <AuthField icon="email" name="email" type="email" autoComplete="email"
              placeholder={t('auth_email_placeholder', 'E-Mail')} value={email} onChange={event => { setEmail(event.target.value); setValidation(null); }} required />
            <button className="auth-submit" type="submit" disabled={status === 'pending'}>
              {t('auth_send_reset_link', tr ? 'Sıfırlama bağlantısı gönder' : 'Send reset link')}
            </button>
          </>
        )}
        <div className="auth-links">
          <Link href={withAuthReturnTo(getLocalizedUrl('/login'), returnTo)} className="auth-link">
            {t('auth_back_to_login', tr ? 'Girişe dön' : 'Back to login')}
          </Link>
          <Link href={withAuthReturnTo(getLocalizedUrl('/signup'), returnTo)} className="auth-link">
            {t('nav_signup', tr ? 'Kayıt ol' : 'Sign up')}
          </Link>
        </div>
      </form>
    </AuthPage>
  );
}
