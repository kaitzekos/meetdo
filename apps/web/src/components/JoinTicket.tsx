import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { useJoinAddress } from '../lib/joinAddress';

export const joinUrl = (origin: string, code: string) => `${origin}/e/${code}`;
export const prettyCode = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

function useQrSvg(text: string) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    let alive = true;
    QRCode.toString(text, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#1b1b24', light: '#00000000' } })
      .then((s) => alive && setSvg(s))
      .catch(() => alive && setSvg(''));
    return () => {
      alive = false;
    };
  }, [text]);
  return svg;
}

/** The rotated ticket stub with the join code and a QR code, printed on yellow. */
export function JoinTicket({ code, size = 'lg', className = '' }: { code: string; size?: 'lg' | 'sm'; className?: string }) {
  const { origin } = useJoinAddress();
  const url = joinUrl(origin, code);
  const svg = useQrSvg(url);
  const host = new URL(origin).host;
  const lg = size === 'lg';
  return (
    <figure
      className={`ticket inline-flex flex-col bg-yellow text-on-ink ${lg ? 'w-[min(22rem,90vw)] -rotate-3' : 'w-56 -rotate-2'} ${className}`}
      style={{ background: 'var(--yellow)', borderColor: 'var(--on-ink)' }}
      aria-label={`Join at ${host} with code ${code}`}
    >
      <div className={lg ? 'px-5 pt-4 pb-3' : 'px-3 pt-2 pb-2'}>
        <p className={`font-bold ${lg ? 'text-lg' : 'text-sm'}`}>
          Join at <span className="underline decoration-2 underline-offset-4">{host}</span>
        </p>
        <p className={`display tnum ${lg ? 'mt-1 text-7xl' : 'text-4xl'}`} style={{ fontStretch: '100%' }}>
          {prettyCode(code)}
        </p>
      </div>
      <div className="perf mx-0" style={{ borderColor: 'var(--on-ink)' }} />
      <div className={`flex items-center gap-4 ${lg ? 'px-5 py-4' : 'px-3 py-2'}`}>
        <div
          className={lg ? 'size-28 shrink-0' : 'size-16 shrink-0'}
          role="img"
          aria-label="QR code that opens the join page"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
        <p className={`font-bold leading-snug ${lg ? 'text-base' : 'text-xs'}`}>Scan with your phone camera to join</p>
      </div>
    </figure>
  );
}
