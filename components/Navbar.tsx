import React, { FC } from "react";
import Link from "next/link";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "../providers/ThemeProvider";

const Navbar: FC = () => {
  const { theme, toggleTheme } = useTheme();

  return (
    <nav className="w-full max-w-5xl h-16 px-5 py-4 md:px-8 font-light bg-gray-900 dark:bg-gray-950 text-white border-b border-transparent dark:border-gray-800">
      <ul className="flex items-center justify-between h-full">
        <li>
          <Link href="/" className="flex items-center">
            <svg
              viewBox="0 0 24 24"
              fill="currentColor"
              className="text-white w-5 h-5"
              aria-hidden="true"
            >
              <path d="M21.5 2h-19A1.5 1.5 0 0 0 1 3.5v17A1.5 1.5 0 0 0 2.5 22h19a1.5 1.5 0 0 0 1.5-1.5v-17A1.5 1.5 0 0 0 21.5 2zM8 7a1 1 0 1 1 0 2 1 1 0 0 1 0-2zm8 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2zm-3.85 11.45c-3.1 0-5.4-1.5-5.5-1.58a.75.75 0 1 1 .9-1.2c.02.01 2.08 1.28 4.6 1.28 2.55 0 4.58-1.27 4.6-1.28a.75.75 0 0 1 .9 1.2c-.1.08-2.4 1.58-5.5 1.58z" />
            </svg>
            <span className="ml-2 text-lg">FilesFi</span>
          </Link>
        </li>
        <li className="flex items-center gap-4">
          <Link href="/about" className="hover:text-gray-300 transition">
            About
          </Link>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            title={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-200 transition"
          >
            {theme === "dark" ? (
              <Sun className="w-4 h-4" />
            ) : (
              <Moon className="w-4 h-4" />
            )}
          </button>
        </li>
      </ul>
    </nav>
  );
};

export default Navbar;
