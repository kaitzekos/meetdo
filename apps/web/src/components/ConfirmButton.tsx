import { useEffect, useState, type ReactNode } from 'react';

/**
 * A button that asks for a second press before it does something hard to undo.
 * The second press stays available while the button has focus, and the request to press again is read out.
 */
export function ConfirmButton({
  label,
  confirm,
  icon,
  busy = false,
  disabled = false,
  className = 'btn btn-sm',
  armedClassName = 'btn-yellow',
  onConfirm,
}: {
  label: string;
  confirm: string;
  icon?: ReactNode;
  /** A request is running: the button keeps focus but ignores presses. */
  busy?: boolean;
  disabled?: boolean;
  className?: string;
  armedClassName?: string;
  onConfirm(): void;
}) {
  const [armed, setArmed] = useState(false);
  const [focused, setFocused] = useState(false);

  // Disarm a few seconds after it last had focus, never while someone is on it.
  useEffect(() => {
    if (!armed || focused) return;
    const t = setTimeout(() => setArmed(false), 5000);
    return () => clearTimeout(t);
  }, [armed, focused]);

  return (
    <>
      <button
        type="button"
        className={`${className} ${armed ? armedClassName : ''}`}
        disabled={disabled}
        aria-disabled={busy || undefined}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onClick={() => {
          if (busy) return;
          if (!armed) return setArmed(true);
          setArmed(false);
          onConfirm();
        }}
      >
        {icon}
        {armed ? confirm : label}
      </button>
      <span className="sr-only" aria-live="polite">
        {armed ? confirm : ''}
      </span>
    </>
  );
}
