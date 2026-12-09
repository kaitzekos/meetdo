import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../lib/theme';

export function ThemeToggle() {
  const [theme, toggle] = useTheme();
  const dark = theme === 'dark';
  return (
    <button
      type="button"
      className="btn btn-sm min-h-11 min-w-11"
      onClick={toggle}
      aria-label={dark ? 'Switch to light paper' : 'Switch to dark paper'}
    >
      {dark ? (
        <Sun size={18} strokeWidth={2.25} aria-hidden />
      ) : (
        <Moon size={18} strokeWidth={2.25} aria-hidden />
      )}
    </button>
  );
}
