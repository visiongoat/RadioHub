import type { ComponentProps, ReactNode } from 'react';
import { withAuthReturnTo } from '@/lib/safe-auth-return';
import { useTranslation } from '@/hooks/useTranslation';
import './auth-page.css';

export function AuthPage({ title, mobileHeading = false, children }: {
  title: string;
  mobileHeading?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="auth-page">
      <div className={mobileHeading ? 'auth-title' : 'auth-title sr-only md:not-sr-only'}>
        <h1 className="container auth-title__text">{title}</h1>
      </div>
      <div className="auth-content">{children}</div>
    </div>
  );
}

const providers = [['facebook', 'Facebook'], ['google', 'Google'], ['apple', 'Apple']] as const;

export function AuthProviders({ label, returnTo, compact = false }: { label: string; returnTo?: string | null; compact?: boolean }) {
  const { t } = useTranslation();
  return (
    <section className={compact ? "auth-providers auth-providers--compact" : "auth-providers"} aria-label={label}>
      <p>{label}</p>
      <div className="auth-providers__buttons">
        {(compact ? [providers[2], providers[1], providers[0]] : providers).map(([key, name]) => (
          <a className="auth-provider" key={key} href={withAuthReturnTo(`/api/auth/${key}${key === 'facebook' ? '' : '?surface=web'}`, returnTo)}
            aria-label={t(`auth_continue_${key}`, name)} data-testid={`social-login-${key}`}>
            <picture>
              {!compact && <source media="(max-width: 767px)" srcSet={`/icons/auth-web/${key}-mobile.svg`} />}
              <img src={`/icons/auth-web/${compact ? "compact/" : ""}${key}.svg`} alt="" />
            </picture>
          </a>
        ))}
      </div>
    </section>
  );
}

export function AuthProfilePrompt() {
  const { t, language } = useTranslation();
  return (
    <h2 className="auth-profile-prompt">
      <span>{t('auth_manage_profile', 'Manage Your Profile')}</span>
      <span>{t('auth_enjoy_when_you_listen', language === 'tr' ? 'Dinlerken keyfini çıkar' : 'Enjoy When You Listen')}</span>
    </h2>
  );
}

export function AuthField({ icon, placeholder, endAdornment, ...props }: ComponentProps<'input'> & {
  endAdornment?: ReactNode;
  icon?: 'email' | 'password' | 'name';
}) {
  return (
    <div className="auth-field">
      {icon && <span className="auth-field__icon" aria-hidden="true">
        <img src={`/icons/auth-web/compact/${icon === 'name' ? 'person' : icon}-input.svg`} alt="" />
      </span>}
      <input {...props} className={`auth-input ${icon ? 'auth-input--icon' : ''} ${endAdornment ? 'auth-input--trailing' : ''}`}
        aria-label={props['aria-label'] || placeholder} placeholder={placeholder} />
      {endAdornment}
    </div>
  );
}

export function AuthPasswordToggle({ visible, onToggle, label }: { visible: boolean; onToggle: () => void; label: string }) {
  return <button type="button" onClick={onToggle} className="auth-password-toggle" aria-pressed={visible} aria-label={label}>
    <img src={`/icons/auth-web/compact/${visible ? 'eye' : 'eye-off'}.svg`} width="22" height="22" alt="" />
  </button>;
}

export function AuthFeedback({ children, success = false }: { children: ReactNode; success?: boolean }) {
  return <p className="auth-feedback" role={success ? 'status' : 'alert'}>{children}</p>;
}

export function authFieldLabel(t: (key: string, fallback?: string) => string, key: string, fallback: string) {
  const text = t(key, fallback).trim();
  return !text || text.toLowerCase().replace(/[ _]+/g, '_') === key ? fallback : text;
}

export function validateAuthFields(form: HTMLFormElement, language: string, t: (key: string, fallback?: string) => string) {
  const field = form.querySelector<HTMLInputElement>('input:invalid');
  if (!field) return null;
  field.focus();
  const tr = language === 'tr';
  if (field.validity.typeMismatch) return t('auth_invalid_email', tr ? 'Geçerli bir e-posta adresi gir.' : 'Enter a valid email address.');
  if (field.validity.tooShort) {
    return t('auth_password_min_length', tr ? 'Şifren en az 8 karakter olmalı.' : 'Password must be at least 8 characters.');
  }
  if (field.name === 'email') return t('auth_email_required', tr ? 'E-posta adresini gir.' : 'Enter your email address.');
  if (field.name === 'fullName') return t('auth_full_name_required', tr ? 'Adını ve soyadını gir.' : 'Enter your full name.');
  return t('auth_password_required', tr ? 'Şifreni gir.' : 'Enter your password.');
}
