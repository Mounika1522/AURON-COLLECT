import { Sun, Moon } from 'lucide-react';
import { beginThemeTransition } from '../services/theme-transition';

export default function ThemeToggle({ darkMode, setDarkMode, bgSurface = '' }) {
  const toggleTheme = () => {
    beginThemeTransition();
    setDarkMode(!darkMode);
  };

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className={`p-2.5 rounded-xl border transition ${bgSurface}`}
      title={darkMode ? "Switch to light mode" : "Switch to dark mode"}
      aria-label="Toggle dark and light theme"
      aria-pressed={darkMode}
      data-theme-toggle
      data-auron-effects
    >
      {darkMode ? (
        <Sun className="theme-toggle-icon w-4 h-4 text-amber-400" aria-hidden="true" />
      ) : (
        <Moon className="theme-toggle-icon w-4 h-4 text-gray-700" aria-hidden="true" />
      )}
    </button>
  );
}