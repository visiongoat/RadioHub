import { useRef } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Link } from 'wouter';
import { useTranslation } from '@/hooks/useTranslation';
import { useSeoRouting } from '@/hooks/useSeoRouting';
import { playerInvitationCopy } from '@/lib/listener-invitation';
import './signup-invite.css';

interface AskToSignupModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function AskToSignupModal({ isOpen, onClose }: AskToSignupModalProps) {
  const translation = useTranslation();
  const { t, language } = translation;
  const copy = playerInvitationCopy('signup', translation, true);
  const { getLocalizedUrl } = useSeoRouting();
  const returnFocus = useRef<HTMLElement | null>(null);
  const later = useRef<HTMLButtonElement>(null);

  return (
    <Dialog open={isOpen} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="signup-invite" dismiss={false} data-testid="ask-to-signup-modal"
        onOpenAutoFocus={event => {
          returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          event.preventDefault();
          later.current?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={event => {
          if (!returnFocus.current?.isConnected) return;
          event.preventDefault();
          returnFocus.current.focus({ preventScroll: true });
        }}>
        <div className="signup-invite__art">
          <img src="/images/ask-signup-modal-image.png" alt="" width="1800" height="1200" />
        </div>
        <div className="signup-invite__body">
          <DialogTitle className="signup-invite__title">{copy.title}</DialogTitle>
          <DialogDescription className="signup-invite__description">{copy.description}</DialogDescription>
          <Link href={getLocalizedUrl('/signup')} className="signup-invite__signup"
            onClick={onClose} data-testid="signup-modal-signup-button">
            {copy.action}
          </Link>
          <button ref={later} type="button" className="signup-invite__later" onClick={onClose} data-testid="signup-modal-later-button">
            {t('remind_me_later', language === 'tr' ? 'Daha sonra hatırlat' : 'Remind me later')}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
