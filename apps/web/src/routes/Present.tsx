import { Maximize } from 'lucide-react';
import { useParams } from 'react-router';
import { JoinSplash } from '../components/JoinSplash';
import { JoinTicket } from '../components/JoinTicket';
import { LogoMark } from '../components/Logo';
import { useLiveEvent } from '../lib/socket';
import { presenterViews } from '../modules';
import type { AudienceSession } from '../modules/types';
import { Message, useEventByCode } from './Audience';

/** The room screen: what is live fills the left, the join ticket sits top-right, a thin strip carries the title. */
export function Present() {
  const { code } = useParams();
  const { event, error } = useEventByCode(code);
  const live = useLiveEvent(event?.id);

  if (error) return <Message title="Event not found">{<p className="text-lg">{error}</p>}</Message>;
  if (live.error) return <Message title="Can’t connect">{<p className="text-lg">{live.error}</p>}</Message>;
  if (!live.hello) return <Message title="Connecting…" />;

  const session: AudienceSession = { code: code!, live, hello: live.hello, name: '' };
  const active = live.hello.activeItem;
  const view = (active && presenterViews.find((v) => v.module === active.module)) || presenterViews.find((v) => v.fallback);

  return (
    <div className="grid h-dvh grid-rows-[1fr_auto] overflow-hidden">
      <div className="relative grid grid-cols-[minmax(0,1fr)_auto] gap-[3vw] px-[4vw] pt-[5vh] pb-[3vh]">
        <main className="min-h-0 min-w-0">
          {view ? <view.Component session={session} itemId={active?.module === view.module ? active.id : null} /> : <JoinSplash title={live.hello.event.title} />}
        </main>
        <aside className="pt-2">
          <JoinTicket code={code!} />
        </aside>
        <span aria-hidden className="halftone pointer-events-none absolute right-0 bottom-0 h-[38vh] w-[30vw] opacity-60" style={{ maskImage: 'linear-gradient(to top left, black, transparent 70%)' }} />
      </div>
      <footer className="perf flex items-center gap-4 px-[4vw] py-3 text-lg">
        <LogoMark size={24} />
        <span className="min-w-0 flex-1 truncate font-bold">{live.hello.event.title}</span>
        {live.status !== 'live' && <span className="line-pending px-2 text-base font-bold">Reconnecting</span>}
        <button
          type="button"
          className="btn btn-sm opacity-60 hover:opacity-100 focus-visible:opacity-100"
          onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}
        >
          <Maximize size={16} aria-hidden />
          Full screen
        </button>
      </footer>
    </div>
  );
}
