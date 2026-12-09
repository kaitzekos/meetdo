import { publicUrlProblem } from '@meetdo/shared';
import { CircleAlert, CircleCheck, CircleQuestionMark, Globe } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../lib/api';

/** What the server's "Test connection" answers. `ok: null` means it could not be tested yet. */
export interface CheckResult {
  ok: boolean | null;
  detail: string;
}

const LOOK = {
  ok: { Icon: CircleCheck, word: 'Works', line: 'line-live' },
  problem: { Icon: CircleAlert, word: 'Needs a fix', line: 'line-live' },
  unknown: { Icon: CircleQuestionMark, word: 'Not tested yet', line: 'line-pending' },
} as const;

/** The answer to a Test connection press. Icon and word carry the meaning, never colour alone. */
export function CheckResultLine({ result }: { result: CheckResult }) {
  const look = result.ok === true ? LOOK.ok : result.ok === false ? LOOK.problem : LOOK.unknown;
  return (
    <p className={`flex gap-2 p-3 text-sm ${look.line} ${result.ok === false ? 'bg-wash' : ''}`}>
      <look.Icon
        size={18}
        aria-hidden
        className={`mt-0.5 shrink-0 ${result.ok === true ? 'text-pink-text' : ''}`}
      />
      <span>
        <span className="font-bold">{look.word}.</span> {result.detail}
      </span>
    </p>
  );
}

/**
 * The address Zoom and Microsoft would be given: PUBLIC_URL when the server has one, otherwise this page's own origin
 * (which is what the setup steps show). Fetched once per dashboard.
 */
export function usePublicAddress() {
  const [publicUrl, setPublicUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    api<{ publicUrl: string | null }>('/api/server')
      .then((s) => live && setPublicUrl(s.publicUrl))
      .catch(() => live && setPublicUrl(null));
    return () => {
      live = false;
    };
  }, []);
  const address = publicUrl ?? window.location.origin;
  return { address, problem: publicUrl === undefined ? null : publicUrlProblem(address) };
}

/** Shown wherever a source needs Zoom or Microsoft to reach this server and they cannot. */
export function PublicAddressNotice({ problem }: { problem: string }) {
  return (
    <div className="line-pending flex gap-2 p-3 text-sm">
      <Globe size={18} aria-hidden className="mt-0.5 shrink-0" />
      <div>
        <p className="font-bold">Zoom and Microsoft cannot reach this address.</p>
        <p className="mt-1 text-ink-2">{problem}</p>
        <p className="mt-1 text-ink-2">
          Open this dashboard on that address and set <code className="font-bold">PUBLIC_URL</code>{' '}
          to it, so the endpoint URLs below use it too.
        </p>
      </div>
    </div>
  );
}
