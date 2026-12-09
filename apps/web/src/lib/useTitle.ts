import { useEffect } from 'react';

/** Sets the tab title while the calling route is mounted and puts the previous one back on unmount. Pass null to leave it alone. */
export function useTitle(title: string | null | undefined) {
  useEffect(() => {
    if (!title) return;
    const before = document.title;
    document.title = title;
    return () => {
      document.title = before;
    };
  }, [title]);
}
