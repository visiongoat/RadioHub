import { useState } from "react";
import { Link } from "wouter";
import { useSeoRouting } from "@/hooks/useSeoRouting";
import { useTranslation } from "@/hooks/useTranslation";
import { safeAuthReturnTo, withAuthReturnTo } from '@/lib/safe-auth-return';

import { AuthFeedback, AuthField, AuthPage, validateAuthFields, AuthProfilePrompt, authFieldLabel, AuthProviders } from '@/components/layout/auth-page';

export default function Signup() {
  const { getLocalizedUrl } = useSeoRouting();
  const { t, language } = useTranslation();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [created, setCreated] = useState(false);
  const returnTo = safeAuthReturnTo(new URLSearchParams(window.location.search).get('returnTo'));
  const [signupForm, setSignupForm] = useState({
    fullName: '',
    username: '',
    email: '',
    password: '',
  });
  const [errors, setErrors] = useState<any>({});
  const [message, setMessage] = useState('');

  const submitForm = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrors({});
    setMessage('');

    const issue = validateAuthFields(e.currentTarget, language, t);
    if (issue) {
      setMessage(issue);
      return;
    }
    if (signupForm.password.length < 8) {
      setErrors({ password: t('auth_password_min_length', 'Password must be at least 8 characters') });
      return;
    }

    // Blank usernames use the server's unique full-name-based handle.
    const username = signupForm.username.trim() || undefined;

    if (isSubmitting || created) return;
    setIsSubmitting(true);
    try {
      const response = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: signupForm.fullName,
          username,
          email: signupForm.email,
          password: signupForm.password,
        }),
        credentials: 'include',
      });

      if (response.ok) {
        setCreated(true);
        setMessage(t('auth_account_created') || 'Account created successfully! You can now login.');
        setTimeout(() => {
          window.location.href = withAuthReturnTo(getLocalizedUrl('/login'), returnTo);
        }, 2000);
      } else {
        const errorData = await response.json();
        setErrors(errorData.errors || {});
        setMessage(errorData.error || t('auth_signup_failed') || 'Signup failed');
      }
    } catch (err) {
      setMessage(t('auth_something_wrong') || 'Something went wrong, please try again later');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthPage title={t('auth_signup_header', 'Sign Up')}>
      <AuthProviders label={t('auth_signup_with', 'Sign Up With')} returnTo={returnTo} />
      <AuthProfilePrompt />
      <form noValidate onSubmit={submitForm} className="auth-form">
        {message && <AuthFeedback success={created}>{message}</AuthFeedback>}
        <div>
          <AuthField icon="name" name="fullName" autoComplete="name" placeholder={authFieldLabel(t, 'auth_full_name_placeholder', language === 'tr' ? 'Ad soyad' : 'Full name')}
            value={signupForm.fullName} onChange={event => setSignupForm({ ...signupForm, fullName: event.target.value })} required />
          {errors.fullName && <p role="alert" className="mt-1 text-start text-xs text-red-300">{errors.fullName}</p>}
        </div>
        <div>
          <AuthField icon="email" name="email" type="email" autoComplete="email" placeholder={t('auth_email_placeholder', 'E-Mail')}
            value={signupForm.email} onChange={event => setSignupForm({ ...signupForm, email: event.target.value })} required />
          {errors.email && <p role="alert" className="mt-1 text-start text-xs text-red-300">{errors.email}</p>}
        </div>
        <div>
          <AuthField icon="password" name="password" type="password" autoComplete="new-password" minLength={8}
            placeholder={t('auth_password_placeholder', 'Password')} value={signupForm.password}
            onChange={event => setSignupForm({ ...signupForm, password: event.target.value })} required />
          {errors.password && <p role="alert" className="mt-1 text-start text-xs text-red-300">{errors.password}</p>}
        </div>
        <button className="auth-submit" type="submit" disabled={isSubmitting || created}>{t('auth_signup_button', 'Sign Up')}</button>
        <details className="auth-extra">
          <summary>{t('auth_username_optional', 'Username (optional)')}</summary>
          <AuthField icon="name" name="username" autoComplete="username" placeholder={t('auth_username_optional', 'Username (optional)')}
            value={signupForm.username} onChange={event => setSignupForm({ ...signupForm, username: event.target.value })} />
          {errors.username && <p role="alert" className="mt-1 text-start text-xs text-red-300">{errors.username}</p>}
        </details>
        <Link href={withAuthReturnTo(getLocalizedUrl('/login'), returnTo)} className="auth-link">{t('auth_already_have_account', 'Already have an account?')}</Link>
      </form>
    </AuthPage>
  );
}
