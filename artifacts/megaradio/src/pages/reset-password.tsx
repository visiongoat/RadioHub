import { useState, useEffect } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { useTranslation } from "@/hooks/useTranslation";
import { useSeoRouting } from '@/hooks/useSeoRouting';
import { AuthFeedback, AuthField, AuthPage, validateAuthFields } from '@/components/layout/auth-page';

const MIN_PASSWORD_LENGTH = 8;
const setupCopy = {
  en: { heading: 'Create your password', success: 'You can now sign in with your MegaRadio password.' },
  tr: { heading: 'Şifreni oluştur', success: 'Artık MegaRadio şifrenle giriş yapabilirsin.' },
  de: { heading: 'Erstelle dein Passwort', success: 'Du kannst dich jetzt mit deinem MegaRadio-Passwort anmelden.' },
};

export default function ResetPassword() {
  const { t, language } = useTranslation();
  const [, setLocation] = useLocation();
  const { getLocalizedUrl } = useSeoRouting();
  const params = new URLSearchParams(useSearch());
  const token = params.get('token') || '';
  const isSetup = params.get('mode') === 'setup';
  const loginUrl = getLocalizedUrl('/login');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const setup = language === 'tr' || language === 'de' ? setupCopy[language] : setupCopy.en;

  useEffect(() => {
    if (status !== 'success') return;
    const timeout = window.setTimeout(() => setLocation(loginUrl), 3000);
    return () => window.clearTimeout(timeout);
  }, [status, loginUrl, setLocation]);

  const submitForm = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (status === 'loading' || status === 'success' || !token) return;
    const issue = validateAuthFields(e.currentTarget, language, t);
    if (issue) {
      setStatus('error');
      setMessage(issue);
      return;
    }
    setMessage('');
    setStatus('loading');

    if (newPassword !== confirmPassword) {
      setStatus('error');
      setMessage(t('passwords_not_match', 'Passwords do not match'));
      return;
    }

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setStatus('error');
      setMessage(t('auth_password_min_length', 'Password must be at least 8 characters'));
      return;
    }

    try {
      const response = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, newPassword }),
      });

      const data = await response.json();

      if (response.ok) {
        setStatus('success');
        setMessage(isSetup ? t('password_setup_success', setup.success) : (data.message || t('password_reset_success', 'Password has been reset successfully!')));
      } else {
        setStatus('error');
        setMessage(data.error || t('password_reset_failed', 'Failed to reset password. The link may have expired.'));
      }
    } catch (error) {
      setStatus('error');
      setMessage(t('something_went_wrong', 'Something went wrong, please try again later'));
    }
  };
  const heading = isSetup ? setup.heading : t('reset_password', 'Reset Password');

  return (
    <AuthPage title={heading} mobileHeading>
      {!token ? (
        <div className="auth-form">
          <AuthFeedback>{t('invalid_reset_link', language === 'tr' ? 'Şifre bağlantısı geçersiz veya eksik.' : 'Invalid or missing reset link.')}</AuthFeedback>
          <Link href={getLocalizedUrl('/forgot-password')} className="auth-link">
            {t('request_new_link', 'Request a new password reset link')}
          </Link>
        </div>
      ) : (
        <form noValidate onSubmit={submitForm} className="auth-form">
          {message && <AuthFeedback success={status === 'success'}>{message}</AuthFeedback>}
          {status === 'success' ? <Link href={loginUrl} className="auth-link">{t('nav_login', 'Log in')}</Link> : (
            <>
              <AuthField icon="password" type="password" name="newPassword" autoComplete="new-password"
                placeholder={t('new_password', 'New password')} value={newPassword}
                onChange={event => setNewPassword(event.target.value)} minLength={MIN_PASSWORD_LENGTH} required
                data-testid="input-new-password" />
              <AuthField icon="password" type="password" name="confirmPassword" autoComplete="new-password"
                placeholder={t('confirm_password', 'Confirm password')} value={confirmPassword}
                onChange={event => setConfirmPassword(event.target.value)} required
                data-testid="input-confirm-password" />
              <button className="auth-submit" type="submit" disabled={status === 'loading'} data-testid="button-reset-password">
                {isSetup ? setup.heading : t('reset_password', 'Reset password')}
              </button>
            </>
          )}
        </form>
      )}
    </AuthPage>
  );
}
