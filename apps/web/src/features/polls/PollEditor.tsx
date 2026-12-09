import {
  MAX_POLL_OPTIONS,
  optionLetter,
  pollTypes,
  type PollSummary,
  type PollType,
} from '@meetdo/shared';
import { useState } from 'react';
import { ErrorText } from '../../components/ErrorText';
import { api } from '../../lib/api';
import { useAction } from '../../lib/useAction';
import type { StaffSession } from '../../modules/types';
import { typeLabel } from './hooks';

const typeDetail: Record<PollType, string> = {
  multiple_choice: 'Lettered options. Chat can vote with A, B, C.',
  word_cloud: `Short words, up to 3 each. Bigger when more people send them.`,
  rating: 'A score from 1 to 5 or 1 to 10, with the average.',
  open_text: 'Free answers. You can hide any of them.',
};

/** Create a poll, or edit one when `poll` is given. */
export function PollEditor({
  session,
  poll,
  onSaved,
  onCancel,
}: {
  session: StaffSession;
  poll?: PollSummary;
  onSaved(id: string): void;
  onCancel?: () => void;
}) {
  const a = useAction();
  const [title, setTitle] = useState(poll?.title ?? '');
  const [type, setType] = useState<PollType>(poll?.type ?? 'multiple_choice');
  const [options, setOptions] = useState(poll?.options.join('\n') ?? '');
  const [multiSelect, setMultiSelect] = useState(poll?.multiSelect ?? false);
  const [scale, setScale] = useState(poll?.scale ?? 5);
  const [hideResults, setHideResults] = useState(poll?.hideResults ?? false);
  const optionList = options
    .split('\n')
    .map((o) => o.trim())
    .filter(Boolean);

  return (
    <form
      className="ticket flex max-w-2xl flex-col gap-5 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        void a.run(async () => {
          const body = {
            type,
            title: title.trim(),
            options: type === 'multiple_choice' ? optionList : [],
            multiSelect,
            scale,
            hideResults,
          };
          const saved = poll
            ? await api<PollSummary>(`/api/polls/${poll.id}`, {
                method: 'PATCH',
                body,
                token: session.token,
              })
            : await api<PollSummary>(`/api/events/${session.eventId}/polls`, {
                body,
                token: session.token,
              });
          onSaved(saved.id);
        });
      }}
    >
      <h2 className="display text-3xl">{poll ? 'Edit poll' : 'New poll'}</h2>
      <div>
        <label className="label" htmlFor="poll-title">
          Question
        </label>
        <input
          id="poll-title"
          className="field"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={300}
          required
          placeholder="Where should we go for lunch?"
          autoFocus
        />
      </div>

      <fieldset>
        <legend className="label">Type</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {pollTypes.map((t) => (
            <label
              key={t}
              className={`flex cursor-pointer gap-3 p-3 ${type === t ? 'line-live bg-wash' : 'line-hair'}`}
            >
              <input
                type="radio"
                name="poll-type"
                className="mt-1 size-4 accent-[var(--pink-text)]"
                checked={type === t}
                onChange={() => setType(t)}
              />
              <span>
                <span className="block font-bold">{typeLabel[t]}</span>
                <span className="block text-sm text-ink-2">{typeDetail[t]}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {type === 'multiple_choice' && (
        <div className="flex flex-col gap-3">
          <div>
            <label className="label" htmlFor="poll-options">
              Options
            </label>
            <textarea
              id="poll-options"
              className="field min-h-32"
              value={options}
              onChange={(e) => setOptions(e.target.value)}
              placeholder={'Pizza\nTacos\nSushi'}
              aria-describedby="poll-options-hint"
            />
            <p id="poll-options-hint" className="mt-1 text-sm text-ink-2">
              One per line, 2 to {MAX_POLL_OPTIONS}.
              {optionList.length > 0 && optionList.length <= MAX_POLL_OPTIONS && (
                <> Chat voters type {optionList.map((_, i) => optionLetter(i)).join(', ')}.</>
              )}
              {optionList.length > MAX_POLL_OPTIONS && (
                <strong className="text-pink-text">
                  {' '}
                  That is {optionList.length}; remove some.
                </strong>
              )}
            </p>
          </div>
          <label className="flex cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              className="size-5 accent-[var(--pink-text)]"
              checked={multiSelect}
              onChange={(e) => setMultiSelect(e.target.checked)}
            />
            People can pick more than one
          </label>
        </div>
      )}

      {type === 'rating' && (
        <fieldset>
          <legend className="label">Scale</legend>
          <div className="flex gap-2">
            {[5, 10].map((s) => (
              <label
                key={s}
                className={`flex cursor-pointer items-center gap-2 px-3 py-2 ${scale === s ? 'line-live bg-wash' : 'line-hair'}`}
              >
                <input
                  type="radio"
                  name="poll-scale"
                  className="size-4 accent-[var(--pink-text)]"
                  checked={scale === s}
                  onChange={() => setScale(s)}
                />
                <span className="tnum font-bold">1 to {s}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <label className="flex cursor-pointer gap-3">
        <input
          type="checkbox"
          className="mt-1 size-5 accent-[var(--pink-text)]"
          checked={hideResults}
          onChange={(e) => setHideResults(e.target.checked)}
        />
        <span>
          <span className="block font-bold">Hide results until I close the poll</span>
          <span className="block text-sm text-ink-2">
            The audience and presenter screen see only the question until voting ends. You always
            see the count here.
          </span>
        </span>
      </label>

      <div className="flex gap-2">
        <button
          type="submit"
          className="btn btn-pink"
          disabled={
            !title.trim() ||
            (type === 'multiple_choice' &&
              (optionList.length < 2 || optionList.length > MAX_POLL_OPTIONS))
          }
          aria-disabled={a.busy}
        >
          {a.busy ? 'Saving…' : poll ? 'Save changes' : 'Create poll'}
        </button>
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
      <ErrorText>{a.error}</ErrorText>
    </form>
  );
}
