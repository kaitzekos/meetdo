import { Maximize } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { JoinSplash } from '../components/JoinSplash';
import { JoinTicket } from '../components/JoinTicket';
import { LogoMark } from '../components/Logo';
import { useLiveEvent } from '../lib/socket';
import { useTitle } from '../lib/useTitle';
import { presenterViews } from '../modules/presenter';
import type { AudienceSession } from '../modules/types';
import { Message } from '../components/Message';
import { useEventByCode } from '../lib/useEventByCode';

const IDLE_MS = 3000;

/** True once the cursor has rested for a few seconds, and straight away on entering full screen. Any movement wakes it. */
function useIdleChrome() {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let timer = setTimeout(() => setIdle(true), IDLE_MS);
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), IDLE_MS);
    };
    const onFullscreen = () => {
      clearTimeout(timer);
      setIdle(Boolean(document.fullscreenElement));
    };
    window.addEventListener('pointermove', wake);
    window.addEventListener('keydown', wake);
    document.addEventListener('fullscreenchange', onFullscreen);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('keydown', wake);
      document.removeEventListener('fullscreenchange', onFullscreen);
    };
  }, []);
  return idle;
}

/** The room screen: what is live fills the sheet, the join ticket sits top-right, a thin strip carries the title. */
export function Present() {
  const { code } = useParams();
  const { event, error, errorTitle } = useEventByCode(code);
  const live = useLiveEvent(event?.id, null, { resyncOnSwitch: true });
  const idle = useIdleChrome();
  const title = live.hello?.event.title ?? event?.title;
  useTitle(title ? `Presenter · ${title}` : 'Presenter · meetdo');

  if (error) return <Message title={errorTitle}>{<p className="text-lg">{error}</p>}</Message>;
  if (live.error)
    return <Message title="Can’t connect">{<p className="text-lg">{live.error}</p>}</Message>;
  if (!live.hello) return <Message title="Connecting…" />;

  const session: AudienceSession = { code: code!, live, hello: live.hello, name: '' };
  const active = live.hello.activeItem;
  const view =
    (active && presenterViews.find((v) => v.module === active.module)) ||
    presenterViews.find((v) => v.fallback);

  return (
    <div className="grid h-dvh grid-rows-[1fr_auto] overflow-hidden">
      <div className="relative isolate min-h-0 px-[4vw] pt-[5vh] pb-[3vh]">
        <main className="stage h-full">
          {view ? (
            <view.Component
              session={session}
              itemId={active?.module === view.module ? active.id : null}
            />
          ) : (
            <JoinSplash title={live.hello.event.title} />
          )}
          <aside className="stage-ticket pt-2">
            <JoinTicket code={code!} />
          </aside>
        </main>
        <span
          aria-hidden
          className="halftone pointer-events-none absolute right-0 bottom-0 -z-10 h-[38vh] w-[30vw] opacity-60"
          style={{ maskImage: 'linear-gradient(to top left, black, transparent 70%)' }}
        />
      </div>
      <footer className="perf flex items-center gap-4 px-[4vw] py-3 text-lg">
        <LogoMark size={24} />
        <span
          className={`min-w-0 flex-1 truncate font-bold transition-opacity duration-500 ${idle ? 'opacity-0' : ''}`}
        >
          {live.hello.event.title}
        </span>
        <span role="status" aria-live="polite">
          {live.status !== 'live' && (
            <span className="line-pending px-2 text-base font-bold">Reconnecting</span>
          )}
        </span>
        <span
          className={`transition-opacity duration-500 focus-within:opacity-100 ${idle ? 'opacity-0' : 'opacity-90 hover:opacity-100'}`}
        >
          <button
            type="button"
            className="btn btn-sm"
            onClick={() =>
              (document.fullscreenElement
                ? document.exitFullscreen()
                : document.documentElement.requestFullscreen()
              ).catch(() => {})
            }
          >
            <Maximize size={16} aria-hidden />
            Full screen
          </button>
        </span>
      </footer>
    </div>
  );
}
