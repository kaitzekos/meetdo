import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

export function CopyButton({ text, label = 'Copy', className = '' }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={`btn btn-sm ${className}`}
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
      {done ? <Check size={16} strokeWidth={2.5} aria-hidden /> : <Copy size={16} strokeWidth={2.25} aria-hidden />}
      <span aria-live="polite">{done ? 'Copied' : label}</span>
    </button>
  );
}

/** A labelled link the host can copy. Secret links are partly masked on screen. */
export function LinkRow({ label, url, secret = false, hint }: { label: string; url: string; secret?: boolean; hint?: string }) {
  const shown = secret ? url.replace(/(#t=)(.{4}).+$/, '$1$2…') : url;
  return (
    <div className="flex flex-col gap-1">
      <span className="label mb-0">{label}</span>
      <div className="flex items-stretch gap-2">
        <code className="field flex min-w-0 flex-1 items-center overflow-hidden text-sm text-ellipsis whitespace-nowrap">{shown}</code>
        <CopyButton text={url} />
      </div>
      {hint && <span className="text-sm text-ink-2">{hint}</span>}
    </div>
  );
}
