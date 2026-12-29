import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import './player-feedback.css';

// Web counterpart of the mobile ProfilePhotoFeedback, above the measured player stack.
export function PlayerFeedback({ message, error, onOpenChange }: {
  message: string;
  error: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  useEffect(() => {
    const timer = window.setTimeout(() => onOpenChange?.(false), error ? 9000 : 7000);
    return () => window.clearTimeout(timer);
  }, [error, onOpenChange]);

  return createPortal(
    <div className="player-feedback" role={error ? 'alert' : 'status'} aria-atomic="true">
      {message}
    </div>,
    document.body,
  );
}
