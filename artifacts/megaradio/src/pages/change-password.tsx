import { useState } from "react";
import { Link } from "wouter";
import { useSeoRouting } from '@/hooks/useSeoRouting';
import { useTranslation } from '@/hooks/useTranslation';
import { AuthFeedback, AuthField, AuthPage, validateAuthFields } from '@/components/layout/auth-page';

export default function ChangePassword() {
  const { getLocalizedUrl } = useSeoRouting();
  const { t, language } = useTranslation();
  const title = t('change_password', 'Change password');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [errors, setErrors] = useState<any>({});
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState<boolean | null>(null);

  const submitForm = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrors({});
    setMessage('');
    setStatus(null);

    const issue = validateAuthFields(e.currentTarget, language, t);
    if (issue) {
      setMessage(issue);
      return;
    }

    // Client-side validation
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setErrors({ confirmPassword: t('passwords_not_match', 'Passwords do not match') });
      return;
    }

    if (passwordForm.newPassword.length < 6) {
      setErrors({ newPassword: 'Password must be at least 6 characters' });
      return;
    }

    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const response = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: passwordForm.currentPassword,
          newPassword: passwordForm.newPassword,
        }),
        credentials: 'include',
      });

      if (response.ok) {
        setStatus(true);
        setMessage(t('password_change_success', 'Password changed successfully!'));
        setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      } else {
        const errorData = await response.json();
        setStatus(false);
        setErrors(errorData.errors || {});
        setMessage(errorData.message || 'Failed to change password');
      }
    } catch (error) {
      setStatus(false);
      setMessage(t('something_went_wrong', 'Something went wrong, please try again later'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const fields = [
    ['currentPassword', t('current_password', 'Current password'), 'current-password'],
    ['newPassword', t('new_password', 'New password'), 'new-password'],
    ['confirmPassword', t('confirm_password', 'Confirm new password'), 'new-password'],
  ] as const;

  return (
    <AuthPage title={title} mobileHeading>
      <form noValidate onSubmit={submitForm} className="auth-form">
        {message && <AuthFeedback success={status === true}>{message}</AuthFeedback>}
        {fields.map(([name, label, autoComplete]) => (
          <div key={name}>
            <AuthField icon="password" type="password" name={name} autoComplete={autoComplete}
              placeholder={label} value={passwordForm[name]} required
              onChange={event => setPasswordForm({ ...passwordForm, [name]: event.target.value })} />
            {errors[name] && <p role="alert" className="mt-1 text-start text-xs text-red-300">{errors[name]}</p>}
          </div>
        ))}
        <button className="auth-submit" type="submit" disabled={isSubmitting}>{title}</button>
        <Link href={getLocalizedUrl('/profile/settings')} className="auth-link">{t('back_to_profile', 'Back to profile')}</Link>
      </form>
    </AuthPage>
  );
}
