import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'wouter';
import { useQuery } from '@tanstack/react-query';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { AuthFeedback, AuthField, AuthPage } from '@/components/layout/auth-page';
import { useAuth } from '@/hooks/useAuth';
import { useSeoRouting } from '@/hooks/useSeoRouting';
import { useTranslation } from '@/hooks/useTranslation';
import { apiFetch } from '@/lib/queryClient';
import { profileAccountCopy } from '@/lib/profile-account-copy';
import { getProfileSettingsCopy } from '@/lib/profile-settings-copy';

const passwordEndpoint = '/api/auth/password';
const emptyPasswords = { currentPassword: '', newPassword: '', confirmPassword: '' };

interface PasswordState { hasPassword: boolean; canSetPassword: boolean }

function PasswordForm({ owner }: { owner: string }) {
  const { getLocalizedUrl } = useSeoRouting();
  const { language, localeTranslations } = useTranslation();
  const copy = profileAccountCopy(language);
  const settings = getProfileSettingsCopy(language, localeTranslations);
  const [passwords, setPasswords] = useState(emptyPasswords);
  const [message, setMessage] = useState<{ text: string; success?: boolean }>();
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  const query = useQuery({
    queryKey: [passwordEndpoint, owner], retry: false, gcTime: 0,
    queryFn: async ({ signal }): Promise<PasswordState> => {
      const response = await apiFetch(passwordEndpoint, { signal, cache: 'no-store' });
      if (!response.ok) throw new Error('Password settings unavailable');
      const data = await response.json();
      if (typeof data.hasPassword !== 'boolean' || typeof data.canSetPassword !== 'boolean') throw new Error('Invalid password settings');
      return data;
    },
  });
  const hasPassword = query.data?.hasPassword === true;
  const title = query.data ? hasPassword ? copy.changePassword : copy.createPassword : copy.managePassword;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || !query.data || (!hasPassword && !query.data.canSetPassword)) return;
    const { currentPassword, newPassword, confirmPassword } = passwords;
    if (hasPassword) {
      const encoder = new TextEncoder();
      const invalid = !currentPassword || encoder.encode(currentPassword).length > 72 ? copy.invalidCurrent
        : newPassword.length < 8 || encoder.encode(newPassword).length > 72 ? settings.passwordInvalid
          : newPassword !== confirmPassword ? copy.mismatch : undefined;
      if (invalid) { setMessage({ text: invalid }); return; }
    }
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage(undefined);
    try {
      const response = await apiFetch(hasPassword ? '/api/auth/change-password' : `${passwordEndpoint}/setup`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify(hasPassword ? { currentPassword, newPassword } : { language }),
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (response.ok && (hasPassword ? typeof data.message === 'string' : data.sent === true)) {
        setPasswords(emptyPasswords);
        setMessage({ success: true, text: hasPassword ? copy.passwordChanged : copy.linkSent });
      } else {
        if (response.status === 409 || data.code === 'VERIFIED_EMAIL_REQUIRED') void query.refetch();
        if (response.status === 409) setPasswords(emptyPasswords);
        const errors: Record<string, string> = {
          INVALID_CURRENT_PASSWORD: copy.invalidCurrent,
          INVALID_NEW_PASSWORD: settings.passwordInvalid,
          VERIFIED_EMAIL_REQUIRED: copy.verifyEmail,
          PASSWORD_STATE_CHANGED: copy.stateChanged,
          PASSWORD_ALREADY_SET: copy.stateChanged,
          PASSWORD_NOT_SET: copy.stateChanged,
        };
        setMessage({ text: errors[data.code] || settings.saveFailed });
      }
    } catch {
      if (!controller.signal.aborted) setMessage({ text: settings.saveFailed });
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const fields = [
    ['currentPassword', copy.currentPassword, 'current-password'],
    ['newPassword', copy.newPassword, 'new-password'],
    ['confirmPassword', copy.confirmPassword, 'new-password'],
  ] as const;

  return <AuthPage title={title} mobileHeading>
    <form noValidate onSubmit={submit} className="auth-form">
      {message && <AuthFeedback success={message.success === true}>{message.text}</AuthFeedback>}
      {query.isPending && <p role="status">{copy.checking}</p>}
      {query.isError && <>
        <AuthFeedback>{settings.saveFailed}</AuthFeedback>
        <button className="auth-submit" type="button" onClick={() => void query.refetch()}>{copy.retry}</button>
      </>}
      {query.isSuccess && hasPassword && !message?.success && fields.map(([name, label, autoComplete]) => (
        <AuthField key={name} icon="password" type="password" name={name} autoComplete={autoComplete}
          aria-label={label} placeholder={label} value={passwords[name]} required disabled={busy}
          onChange={event => setPasswords(previous => ({ ...previous, [name]: event.target.value }))} />
      ))}
      {query.isSuccess && !hasPassword && !message?.success && <p>{query.data.canSetPassword ? copy.setupHint : copy.verifyEmail}</p>}
      {query.isSuccess && (hasPassword || query.data.canSetPassword) && !message?.success &&
        <button className="auth-submit" type="submit" disabled={busy}>
          {busy ? settings.saving : hasPassword ? copy.changePassword : copy.sendLink}
        </button>}
      {hasPassword && !message?.success && <Link href={getLocalizedUrl('/forgot-password')} className="auth-link">
        {copy.forgotPassword}
      </Link>}
      <Link href={getLocalizedUrl('/profile/settings')} className="auth-link">{settings.profile}</Link>
    </form>
  </AuthPage>;
}

function SignedInPasswordForm() {
  const { user } = useAuth();
  return user ? <PasswordForm key={user._id} owner={user._id} /> : null;
}

export default function ChangePassword() {
  return <ProtectedRoute><SignedInPasswordForm /></ProtectedRoute>;
}
