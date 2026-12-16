import { useEffect, useRef, useState } from 'react';
import type { User } from '../types';

interface MenuDialogProps {
  open: boolean;
  view: 'home' | 'phrasebook' | 'choose' | 'correct' | 'finish';
  user: User;
  slow: boolean;
  onClose: () => void;
  onHome: () => void;
  onPhrasebook: () => void;
  onToggleSlow: () => void;
  onRetry: () => void;
  onResetProgress: () => void;
  onOpenAdmin?: () => void;
  onLogout: () => void;
}

export function MenuDialog({
  open,
  view,
  user,
  slow,
  onClose,
  onHome,
  onPhrasebook,
  onToggleSlow,
  onRetry,
  onResetProgress,
  onOpenAdmin,
  onLogout
}: MenuDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const isHome = view === 'home';
  const isPhrasebook = view === 'phrasebook';
  const isExercise = view === 'choose' || view === 'correct' || view === 'finish';

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setConfirmReset(false);
      if (!dialog.open) dialog.showModal?.();
    } else if (dialog.open) {
      dialog.close?.();
    }
  }, [open]);

  if (!open) {
    return <dialog ref={dialogRef} id="picker" aria-labelledby="menuTitle" />;
  }

  function handleReset() {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    setConfirmReset(false);
    onResetProgress();
  }

  return (
    <dialog
      ref={dialogRef}
      id="picker"
      aria-labelledby="menuTitle"
      onCancel={e => {
        e.preventDefault();
        onClose();
      }}
      onClick={e => {
        if (e.target !== dialogRef.current) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
          onClose();
        }
      }}
    >
      <div className="dialogHead">
        <span />
        <h2 id="menuTitle">Menu</h2>
        <button type="button" aria-label="Close" onClick={onClose}>
          <img alt="" src="/assets/icons/close.svg" />
        </button>
      </div>

      {!isHome && (
        <button type="button" className="row" onClick={() => { onClose(); onHome(); }}>
          <span>Home</span>
          <span>
            10-day board
            <img alt="" src="/assets/icons/chevron-right.svg" />
          </span>
        </button>
      )}

      {!isPhrasebook && (
        <button type="button" className="row" onClick={() => { onClose(); onPhrasebook(); }}>
          <span>Phrasebook</span>
          <span>
            Key expressions
            <img alt="" src="/assets/icons/book-open.svg" />
          </span>
        </button>
      )}

      <button type="button" className={`row${slow ? ' current' : ''}`} onClick={onToggleSlow}>
        <span>Slow audio (0.8×)</span>
        <span>
          {slow ? 'On' : 'Off'}
          {slow && <img alt="" src="/assets/icons/check.svg" />}
        </span>
      </button>

      {isExercise && (
        <button type="button" className="row" onClick={() => { onRetry(); onClose(); }}>
          <span>Try this one again</span>
          <span><img alt="" src="/assets/icons/reload.svg" /></span>
        </button>
      )}

      <button type="button" className={`row${confirmReset ? ' current' : ''}`} onClick={handleReset}>
        <span>{confirmReset ? 'Tap again to clear progress' : 'Reset progress'}</span>
        <span><img alt="" src="/assets/icons/reload.svg" /></span>
      </button>

      {user.role === 'admin' && onOpenAdmin && (
        <button type="button" className="row" onClick={() => { onClose(); onOpenAdmin(); }}>
          <span>Admin panel</span>
          <span>
            Manage courses
            <img alt="" src="/assets/icons/chevron-right.svg" />
          </span>
        </button>
      )}

      <a className="row guideMenu" href="/how-it-works" target="_blank" rel="noopener" onClick={onClose}>
        <span>How the app works</span>
        <span><img alt="" src="/assets/icons/chevron-right.svg" /></span>
      </a>

      <div className="reportActions">
        <button type="button" className="row" onClick={() => { onClose(); onLogout(); }}>
          <span>Sign out</span>
          <span>{user.displayName}</span>
        </button>
      </div>
    </dialog>
  );
}
