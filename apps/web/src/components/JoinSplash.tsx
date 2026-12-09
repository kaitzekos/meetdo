import { Riso } from './Riso';

/** What the presenter shows before anything is live: the event title, printed big. */
export function JoinSplash({ title }: { title: string }) {
  return (
    <div className="flex h-full flex-col justify-center gap-6">
      <h1 className="display max-w-[14ch] text-[clamp(3.5rem,8vw,6rem)]">
        <Riso>{title}</Riso>
      </h1>
      <p className="max-w-[32ch] text-[clamp(1.25rem,2vw,2rem)] font-bold">Join on your phone with the code. Everything you send prints here live.</p>
    </div>
  );
}
