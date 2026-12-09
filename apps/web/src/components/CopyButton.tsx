import { Check, Copy } from 'lucide-react';
import { useId, useState } from 'react';

/** Copies `text`. Pass `labelledBy` (the id of what is being copied's label) so it reads as "Copy Audience", not just "Copy". */
export function CopyButton({
  text,
  label = 'Copy',
  labelledBy,
  className = '',
}: {
  text: string;
  label?: string;
  labelledBy?: string;
  className?: string;
}) {
  const [done, setDone] = useState(false);
  const own = useId();
  return (
    <>
      <button
        type="button"
        className={`btn btn-sm ${className}`}
        aria-labelledby={labelledBy ? `${own} ${labelledBy}` : undefined}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setDone(true);
            setTimeout(() => setDone(false), 1600);
          } catch {
            window.prompt('Copy this:', text);
          }
        }}
      >
        {done ? (
          <Check size={16} strokeWidth={2.5} aria-hidden />
        ) : (
          <Copy size={16} strokeWidth={2.25} aria-hidden />
        )}
        <span id={own}>{done ? 'Copied' : label}</span>
      </button>
      <span className="sr-only" aria-live="polite">
        {done ? 'Copied' : ''}
      </span>
    </>
  );
}

/** A labelled link the host can copy. Secret links are partly masked on screen. */
export function LinkRow({
  label,
  url,
  secret = false,
  hint,
}: {
  label: string;
  url: string;
  secret?: boolean;
  hint?: string;
}) {
  const shown = secret ? url.replace(/(#t=)(.{4}).+$/, '$1$2…') : url;
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <span className="label mb-0" id={id}>
        {label}
      </span>
      <div className="flex items-stretch gap-2">
        <code className="field flex min-w-0 flex-1 items-center overflow-hidden text-sm text-ellipsis whitespace-nowrap">
          {shown}
        </code>
        <CopyButton text={url} labelledBy={id} />
      </div>
      {hint && <span className="text-sm text-ink-2">{hint}</span>}
    </div>
  );
}
