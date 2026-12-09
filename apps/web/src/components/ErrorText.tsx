export function ErrorText({ children }: { children: string | null | undefined }) {
  if (!children) return null;
  return (
    <p role="alert" className="mt-2 text-sm font-bold text-pink-text">
      {children}
    </p>
  );
}
