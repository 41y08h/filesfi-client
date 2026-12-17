import Link from "next/link";
import SeoHead from "../components/SeoHead";

export default function Custom404() {
  return (
    <div className="flex-1 flex items-center justify-center p-6">
      <SeoHead
        title="Page Not Found — FilesFi"
        description="The requested page could not be found on FilesFi."
        path="/404"
        noindex
      />
      <div className="animate-fade-slide-up max-w-md w-full rounded-2xl bg-white/75 dark:bg-gray-900/75 backdrop-blur-md border border-white/65 dark:border-white/10 p-6 sm:p-8 text-center shadow-xl">
        <p className="text-xs font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-400">
          404
        </p>
        <h1 className="mt-1 text-xl font-bold text-gray-900 dark:text-gray-100">
          Page not found
        </h1>
        <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
          Return to the workspace to share files and notes with nearby devices.
        </p>
        <Link
          href="/"
          className="pressable mt-5 inline-flex items-center justify-center rounded-lg bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700 text-white px-4 py-2 text-sm font-medium"
        >
          Back to FilesFi
        </Link>
      </div>
    </div>
  );
}
