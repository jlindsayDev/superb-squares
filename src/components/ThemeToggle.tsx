import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../lib/theme.ts';

interface ThemeToggleProps {
  variant?: 'default' | 'headerDark';
  className?: string;
}

export function ThemeToggle({ variant = 'default', className = '' }: ThemeToggleProps) {
  const { isDark, toggleTheme } = useTheme();

  const surfaceClasses =
    variant === 'headerDark'
      ? 'border-white/15 bg-white/10 text-white hover:bg-white/20'
      : 'border-hairline bg-surface text-ink-muted hover:text-ink hover:bg-chalk';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      aria-pressed={isDark}
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      className={`inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-lg border transition-colors cursor-pointer shrink-0 ${surfaceClasses} ${className}`}
    >
      {isDark ? (
        <Sun className="w-4 h-4 text-gold-400" aria-hidden="true" />
      ) : (
        <Moon className="w-4 h-4" aria-hidden="true" />
      )}
    </button>
  );
}
