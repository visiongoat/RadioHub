import { useContext, useRef, useState } from "react";
import { Link } from "wouter";
import { useSeoRouting } from "@/hooks/useSeoRouting";
import { useTranslation } from "@/hooks/useTranslation";
import { safeAuthReturnTo, withAuthReturnTo } from '@/lib/safe-auth-return';

import { ChevronDown, Globe } from 'lucide-react';
import { countryFlagUrl, knownCountryCode } from '@/utils/country-flag';
import { getLocalizedCountryDisplayName } from '@/utils/localized-country';
import { AuthFeedback, AuthField, AuthPage, AuthPasswordToggle, authFieldLabel, validateAuthFields, AuthProfilePrompt, AuthProviders } from '@/components/layout/auth-page';
import { CountryPickerAnchorContext } from '@/components/layout/country-picker-anchor';

export default function Login({ selectedCountry = 'all' }: { selectedCountry?: string }) {
  const { getLocalizedUrl } = useSeoRouting();
  const { t, language } = useTranslation();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const countryCode = selectedCountry === 'all' ? '' : knownCountryCode(selectedCountry);
  const countryPicker = useContext(CountryPickerAnchorContext);
  const countryTrigger = useRef<HTMLButtonElement>(null);
  const countryLabel = countryCode ? getLocalizedCountryDisplayName(selectedCountry, language) : t('nav_global', 'Global');
  const returnTo = safeAuthReturnTo(new URLSearchParams(window.location.search).get('returnTo'));
  const [loginForm, setLoginForm] = useState({
    email: '',
    password: '',
  });
  const [error, setError] = useState<string | null>(()=>{
    const reason=new URLSearchParams(window.location.search).get('error');
    const provider = reason?.startsWith('apple_auth_') ? 'Apple' : reason?.startsWith('google_auth_') ? 'Google' : null;
    if (provider) {
      const tr = language.startsWith('tr');
      const de = language.startsWith('de');
      const cancelled = reason?.endsWith('_cancelled');
      if (cancelled) return tr ? `${provider} ile giriş iptal edildi.`
        : de ? `Die Anmeldung mit ${provider} wurde abgebrochen.` : `Sign-in with ${provider} was cancelled.`;
      return tr ? `${provider} ile giriş tamamlanamadı. Tekrar deneyin.`
        : de ? `Die Anmeldung mit ${provider} konnte nicht abgeschlossen werden. Bitte versuche es erneut.`
        : `Sign-in with ${provider} could not be completed. Please try again.`;
    }
    if(reason==='facebook_account_link_required')return t('auth_existing_account_login','This email already has an account. Please use your existing sign-in method.');
    if(reason?.startsWith('facebook_')&&reason!=='facebook_cancelled')return t('auth_social_error','Facebook sign-in could not be completed. Please try again.');
    return null;
  });

  const submitForm = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);

    const issue = validateAuthFields(e.currentTarget, language, t);
    if (issue) {
      setError(issue);
      return;
    }

    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(loginForm),
        credentials: 'include',
      });

      if (response.ok) {
        window.location.href = returnTo || getLocalizedUrl('/');
      } else {
        const errorData = await response.json();
        setError(errorData.error || t('auth_invalid_credentials'));
      }
    } catch (err) {
      setError(t('auth_network_error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthPage title={t('auth_login_header', 'Log In')}>
      <AuthProviders label={t('auth_continue_with', 'Continue With')} returnTo={returnTo} />
      <AuthProfilePrompt />
      <form noValidate onSubmit={submitForm} className="auth-form">
        {!error && new URLSearchParams(window.location.search).get('created') === '1' && (
          <AuthFeedback success>{t('auth_account_created', 'Account created successfully! You can now login.')}</AuthFeedback>
        )}
        {error && <AuthFeedback>{error}</AuthFeedback>}
        {countryPicker && (
          <button type="button" ref={countryTrigger} className="auth-country"
            data-country-button data-country-picker-form
            aria-haspopup="listbox" aria-expanded={countryPicker.anchor !== null && countryPicker.anchor === countryTrigger.current}
            aria-label={`${t('general_select_country', 'Select country')}: ${countryLabel}`}
            onClick={event => countryPicker.setAnchor(countryPicker.anchor === event.currentTarget ? null : event.currentTarget)}>
            {countryCode
              ? <img className="auth-country__flag" src={countryFlagUrl(countryCode)} alt="" />
              : <Globe size={24} aria-hidden="true" />}
            <span className="min-w-0 flex-1 truncate text-start">{countryLabel}</span>
            <span className="auth-country__caret" aria-hidden="true"><ChevronDown size={22} /></span>
          </button>
        )}
        <AuthField icon="email" name="email" type="email" autoComplete="username"
          placeholder={t('auth_email_placeholder', 'E-Mail')} value={loginForm.email}
          onChange={event => setLoginForm({ ...loginForm, email: event.target.value })} required />
        <AuthField icon="password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password"
          placeholder={t('auth_password_placeholder', 'Password')} value={loginForm.password}
          endAdornment={<AuthPasswordToggle visible={showPassword} onToggle={() => setShowPassword(value => !value)}
            label={authFieldLabel(t, 'auth_show_password', language === 'tr' ? 'Şifreyi göster' : 'Show password')} />}
          onChange={event => setLoginForm({ ...loginForm, password: event.target.value })} required />
        <button className="auth-submit" type="submit" disabled={isSubmitting}>{t('auth_login_button', 'Log In')}</button>
        <div className="auth-links">
          <Link href={withAuthReturnTo(getLocalizedUrl('/forgot-password'), returnTo)} className="auth-link">
            {t('auth_forgot_password', 'Forgot your password?')}
          </Link>
          <Link href={withAuthReturnTo(getLocalizedUrl('/signup'), returnTo)} className="auth-link">{t('nav_signup', 'Sign up')}</Link>
        </div>
      </form>
    </AuthPage>
  );
}
