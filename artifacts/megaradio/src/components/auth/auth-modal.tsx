import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'wouter';
import { AuthFeedback, AuthField, AuthPasswordToggle, AuthProviders, authFieldLabel, validateAuthFields } from '@/components/layout/auth-page';
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { useSeoRouting } from '@/hooks/useSeoRouting';
import { useToast } from '@/hooks/use-toast';
import { useTranslation } from '@/hooks/useTranslation';
import { safeAuthReturnTo, withAuthReturnTo } from '@/lib/safe-auth-return';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export default function AuthModal({ isOpen, onClose, onSuccess }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [validation, setValidation] = useState<string | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t, language } = useTranslation();
  const { getLocalizedUrl } = useSeoRouting();
  const [location] = useLocation();
  const returnTo = safeAuthReturnTo(location);
  const signingUp = mode === 'signup';
  const tr = language === 'tr';
  const loginLabel = t('nav_login', tr ? 'Giriş yap' : 'Log in');
  const signupLabel = t('nav_signup', tr ? 'Kayıt ol' : 'Sign up');
  const passwordLabel = authFieldLabel(t, 'auth_password_placeholder', tr ? 'Şifre' : 'Password');

  const auth = useMutation({
    mutationFn: async ({ mode, data }: { mode: 'login' | 'signup'; data: { email: string; password: string; fullName?: string; rememberMe?: boolean } }) => {
      const response = await fetch(`/api/auth/${mode}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (response.ok) return;
      const error = await response.json().catch(() => null);
      const fallback = mode === 'signup'
        ? t('auth_signup_failed', 'Could not create your account.')
        : t('auth_invalid_credentials', 'Invalid email or password.');
      throw new Error(mode === 'login' && response.status === 401 ? fallback : error?.error || error?.message || fallback);
    },
    onSuccess: async (_, { mode }) => {
      await queryClient.invalidateQueries({ queryKey: ['/api/auth/me'] });
      toast({ title: mode === 'signup' ? t('auth_account_created', 'Account created') : t('auth_welcome_back_toast', 'Welcome back!') });
      closeModal();
      onSuccess?.();
    },
  });

  const changeMode = (value: 'login' | 'signup') => {
    setMode(value);
    setRememberMe(false);
    setValidation(null);
    setShowPassword(false);
    setShowConfirmation(false);
    auth.reset();
  };

  const closeModal = () => {
    changeMode('login');
    onClose();
  };

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (auth.isPending) return;
    const form = event.currentTarget;
    const issue = validateAuthFields(form, language, t);
    setValidation(issue);
    if (issue) return;
    const fields = new FormData(form);
    const email = String(fields.get('email')).trim();
    const password = String(fields.get('password'));
    if (signingUp && password !== fields.get('confirmPassword')) {
      setValidation(t('passwords_not_match', language === 'tr' ? 'Şifreler eşleşmiyor.' : 'Passwords do not match.'));
      form.querySelector<HTMLInputElement>('[name="confirmPassword"]')?.focus();
      return;
    }
    const data = signingUp ? { email, password, fullName: String(fields.get('fullName')).trim() } : { email, password, rememberMe };
    auth.mutate({ mode, data });
  };

  const passwordVisibility = (visible: boolean, toggle: () => void, confirmation = false) => (
    <AuthPasswordToggle visible={visible} onToggle={toggle} label={confirmation
        ? authFieldLabel(t, 'auth_show_confirmation', tr ? 'Şifre tekrarını göster' : 'Show password confirmation')
        : authFieldLabel(t, 'auth_show_password', tr ? 'Şifreyi göster' : 'Show password')} />
  );

  return (
    <Dialog open={isOpen} onOpenChange={open => { if (!open) closeModal(); }}>
      <DialogContent aria-describedby={undefined} className="auth-modal"
        dismiss={<DialogClose asChild>
          <button type="button" className="auth-modal__close" aria-label={t('general_close', tr ? 'Kapat' : 'Close')}>
            <img src="/icons/auth-web/compact/close.svg" width="32" height="32" alt="" />
          </button>
        </DialogClose>}
        onClick={event => event.stopPropagation()} onMouseDown={event => event.stopPropagation()}
        onOpenAutoFocus={() => {
          returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }}
        onCloseAutoFocus={event => {
          if (!returnFocus.current?.isConnected) return;
          event.preventDefault();
          returnFocus.current.focus({ preventScroll: true });
        }}>
        <DialogTitle className="auth-modal__title">{signingUp ? signupLabel : loginLabel}</DialogTitle>
        <form key={mode} id="quick-auth-form" noValidate onSubmit={submit} className="auth-modal__form">
          {(validation || auth.error) && <AuthFeedback>{validation || auth.error?.message}</AuthFeedback>}
          {signingUp && <AuthField icon="name" name="fullName" autoComplete="name" required
            placeholder={authFieldLabel(t, 'auth_full_name_placeholder', tr ? 'Ad soyad' : 'Full name')} />}
          <AuthField icon="email" name="email" type="email" autoComplete={signingUp ? 'email' : 'username'} required
            placeholder={authFieldLabel(t, 'auth_email_placeholder', tr ? 'E-posta' : 'Email')} />
          <AuthField icon="password" name="password" type={showPassword ? 'text' : 'password'} required
            autoComplete={signingUp ? 'new-password' : 'current-password'} minLength={signingUp ? 8 : undefined} placeholder={passwordLabel}
            endAdornment={passwordVisibility(showPassword, () => setShowPassword(!showPassword))} />
          {signingUp ? (
            <AuthField icon="password" name="confirmPassword" type={showConfirmation ? 'text' : 'password'} required
              autoComplete="new-password" placeholder={authFieldLabel(t, 'auth_confirm_password_placeholder', tr ? 'Şifreyi tekrar gir' : 'Confirm password')}
              endAdornment={passwordVisibility(showConfirmation, () => setShowConfirmation(!showConfirmation), true)} />
          ) : (
            <div className="auth-modal__options">
              <Link className="auth-modal__reset" onClick={closeModal}
                href={withAuthReturnTo(getLocalizedUrl('/forgot-password'), returnTo)}>
                {t('auth_reset_password_link', tr ? 'Şifreyi sıfırla' : 'Reset password')}
              </Link>
              <label className="auth-modal__remember">
                {t('auth_remember_me', tr ? 'Beni hatırla' : 'Remember me')}
                <Switch checked={rememberMe} onCheckedChange={setRememberMe} className="auth-modal__switch" />
              </label>
            </div>
          )}
          <button type="submit" className="auth-submit" disabled={auth.isPending}>
            {signingUp ? signupLabel : t('auth_sign_in_with_email', tr ? 'E-posta ile giriş yap' : 'Sign in with email')}
          </button>
        </form>
        <AuthProviders compact label={t('auth_continue_with', tr ? 'Şununla giriş yap' : 'Continue with')} returnTo={returnTo} />
        <button type="button" className="auth-modal__change-mode" disabled={auth.isPending}
          onClick={() => changeMode(signingUp ? 'login' : 'signup')}>
          {signingUp ? (tr ? 'Zaten hesabın var mı?' : authFieldLabel(t, 'auth_have_account', 'Already have an account?'))
            : (tr ? 'Hesabın yok mu?' : authFieldLabel(t, 'auth_no_account', 'Don’t have an account?'))}
        </button>
      </DialogContent>
    </Dialog>
  );
}
