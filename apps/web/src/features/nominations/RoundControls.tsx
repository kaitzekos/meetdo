import type { RoundState, RoundSummary } from '@meetdo/shared';
import { Lock, MonitorUp, Pause, Play, Square } from 'lucide-react';
import { ConfirmButton } from '../../components/ConfirmButton';
import { ErrorText } from '../../components/ErrorText';
import { api } from '../../lib/api';
import { isOnPresenter, showOnPresenter } from '../../lib/presenter';
import { useAction } from '../../lib/useAction';
import { useRefocus } from '../../lib/useRefocus';
import type { StaffSession } from '../../modules/types';
import { stateLabel } from './hooks';

/** The round's state as a printed stamp: solid when live, dashed when paused or not started. */
export function StateStamp({ state }: { state: RoundState }) {
  const cls =
    state === 'open'
      ? 'line-live bg-pink text-on-ink'
      : state === 'locked'
        ? 'line-live bg-ink text-paper'
        : state === 'closed'
          ? 'line-live'
          : 'line-pending';
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-sm font-extrabold tracking-wide uppercase ${cls}`}
    >
      {state === 'locked' && <Lock size={14} strokeWidth={2.5} aria-hidden />}
      {stateLabel[state]}
    </span>
  );
}

export function RoundControls({ session, round }: { session: StaffSession; round: RoundSummary }) {
  const a = useAction();
  // Each state swaps the buttons, so focus moves to the new first one (or the section once locked).
  const { ref: focusRef, arm: armFocus } = useRefocus<HTMLElement>(round.state);
  const onPresenter = isOnPresenter(session, 'nominations', round.id);
  const set = (state: RoundState) => {
    armFocus();
    return a.run(() =>
      api(`/api/rounds/${round.id}/state`, { body: { state }, token: session.token }),
    );
  };
  const show = () => a.run(() => showOnPresenter(session, { module: 'nominations', id: round.id }));

  return (
    <section className="ticket p-4" aria-labelledby="round-controls" ref={focusRef} tabIndex={-1}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 id="round-controls" className="text-lg font-bold">
          Nominations window
        </h3>
        <StateStamp state={round.state} />
      </div>
      {round.state === 'locked' ? (
        <p className="text-ink-2">
          Results are locked and final. Download them below, or duplicate this round to run it
          again.
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {(round.state === 'draft' || round.state === 'paused' || round.state === 'closed') && (
            <button
              type="button"
              className="btn btn-pink"
              aria-disabled={a.busy}
              onClick={() => set('open')}
            >
              <Play size={18} aria-hidden />
              {round.state === 'draft'
                ? 'Open nominations'
                : round.state === 'paused'
                  ? 'Resume'
                  : 'Reopen'}
            </button>
          )}
          {round.state === 'open' && (
            <button
              type="button"
              className="btn"
              aria-disabled={a.busy}
              onClick={() => set('paused')}
            >
              <Pause size={18} aria-hidden />
              Pause
            </button>
          )}
          {(round.state === 'open' || round.state === 'paused') && (
            <button
              type="button"
              className="btn"
              aria-disabled={a.busy}
              onClick={() => set('closed')}
            >
              <Square size={16} aria-hidden />
              Close
            </button>
          )}
          {round.state === 'closed' && (
            <ConfirmButton
              className="btn"
              label="Lock results"
              confirm="Press again: lock for good"
              icon={<Lock size={16} aria-hidden />}
              busy={a.busy}
              onConfirm={() => void set('locked')}
            />
          )}
        </div>
      )}
      <button
        type="button"
        className={`btn btn-sm mt-3 ${onPresenter ? 'bg-yellow text-on-ink' : ''}`}
        aria-disabled={a.busy || onPresenter}
        onClick={() => !onPresenter && void show()}
      >
        <MonitorUp size={16} aria-hidden />
        {onPresenter ? 'On the presenter screen' : 'Show on presenter'}
      </button>
      <p className="mt-3 text-sm text-ink-2">
        {round.state === 'open'
          ? 'Counting chat now. Each person’s latest nomination counts once.'
          : round.state === 'paused'
            ? 'Paused: messages sent now are not counted. Resume to count again.'
            : round.state === 'closed'
              ? 'Closed: late messages are ignored. You can still fix the count before locking.'
              : round.state === 'draft'
                ? 'Messages are only counted while the window is open. Opening also puts this round on the presenter screen.'
                : ''}
      </p>
      <ErrorText>{a.error}</ErrorText>
    </section>
  );
}
