import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import './player-feedback.css';

// Web counterpart of the mobile ProfilePhotoFeedback, above the measured player stack.
export function PlayerFeedback({ message, error, favoriteAction, onOpenChange }: {
  message: string;
  error: boolean;
  favoriteAction?: 'added' | 'removed';
  onOpenChange?: (open: boolean) => void;
}) {
  const added = favoriteAction === 'added';
  useEffect(() => {
    const timer = window.setTimeout(() => onOpenChange?.(false), error ? 9000 : 7000);
    return () => window.clearTimeout(timer);
  }, [error, onOpenChange]);

  return createPortal(
    <div className="player-feedback" role={error ? 'alert' : 'status'} aria-atomic="true">
      {favoriteAction && !error ? (
        <span className="player-feedback__favorite">
          {/* Same contour as the player heart, with an outline for removal. */}
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"
            fill={added ? '#FF4199' : 'none'} stroke={added ? 'none' : '#c6c6ca'}
            strokeWidth="1.8" strokeLinejoin="round">
            <path d="M16.44 3.1c-1.81 0-3.43.88-4.44 2.23C10.99 3.98 9.37 3.1 7.56 3.1 4.49 3.1 2 5.6 2 8.69c0 1.19.19 2.29.52 3.31 1.58 5 6.45 7.99 8.86 8.81.34.12.9.12 1.24 0 2.41-.82 7.28-3.81 8.86-8.81.33-1.02.52-2.12.52-3.31 0-3.09-2.49-5.59-5.56-5.59Z" />
          </svg>
          <span>{message}</span>
        </span>
      ) : message}
    </div>,
    document.body,
  );
}
