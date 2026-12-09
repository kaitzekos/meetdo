/** A form or action error. Give it an `id` and point the field's aria-describedby at it to tie the two together. */
export function ErrorText({ children, id }: { children: string | null | undefined; id?: string }) {
  if (!children) return null;
  return (
    <p id={id} role="alert" className="mt-2 text-sm font-bold text-pink-text">
      {children}
    </p>
  );
}
