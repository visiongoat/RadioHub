import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import './player-feedback.css';

// Web counterpart of the mobile ProfilePhotoFeedback, above the measured player stack.
export function PlayerFeedback({ message, error = false }: { message: string; error?: boolean }) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), error ? 9000 : 7000);
    return () => window.clearTimeout(timer);
  }, [error]);
  return visible
    ? createPortal(
        <div className="player-feedback" role={error ? 'alert' : 'status'} aria-atomic="true">
          {message}
        </div>,
        document.body,
      )
    : null;
}
