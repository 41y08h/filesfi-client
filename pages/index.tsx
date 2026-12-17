import dynamic from "next/dynamic";
import SeoHead from "../components/SeoHead";

const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || "https://filesfi.netlify.app"
).replace(/\/+$/, "");

const HOME_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "FilesFi",
  url: `${SITE_URL}/`,
  image: `${SITE_URL}/filesfi_cover.jpg`,
  applicationCategory: "UtilitiesApplication",
  operatingSystem: "Any (Web Browser)",
  browserRequirements: "Requires WebRTC and JavaScript",
  description:
    "Share files, folders, and instant messages directly browser-to-browser over WebRTC — no uploads, no accounts, and no central file storage.",
  featureList: [
    "Direct peer-to-peer WebRTC file and folder transfers",
    "Permission-free real-time notes and links",
    "Multi-device selection and parallel sending",
    "Full-screen media and text preview",
    "No accounts or server file storage",
  ],
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD",
  },
};

const Home = dynamic(() => import("../components/Home"), {
  ssr: false,
  loading: () => (
    <section
      aria-label="FilesFi peer-to-peer file sharing"
      className="px-4 py-8 sm:px-8 flex-1 flex flex-col items-center justify-center text-center"
    >
      <div className="max-w-xl rounded-2xl bg-white/60 dark:bg-gray-900/60 backdrop-blur-xl border border-white/65 dark:border-white/10 p-6 sm:p-8 shadow-lg">
        <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-gray-100">
          FilesFi — Share Files, Folders &amp; Notes Directly
        </h1>
        <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
          Send documents, photos, videos, entire folders, and instant messages
          peer-to-peer over WebRTC without accounts or cloud uploads.
        </p>
        <p className="mt-4 text-xs text-gray-500 dark:text-gray-400">
          Loading live device workspace…
        </p>
        <noscript>
          <p className="mt-3 text-xs font-medium text-red-700 dark:text-red-400">
            JavaScript is required to establish peer-to-peer WebRTC connections.
          </p>
        </noscript>
      </div>
    </section>
  ),
});

export default function Index() {
  return (
    <>
      <SeoHead
        title="FilesFi - Share files with ease"
        description="Share files, folders, and instant messages directly browser-to-browser over WebRTC — no uploads, no accounts, and no server storage."
        path="/"
        jsonLd={HOME_JSON_LD}
      />
      <Home />
    </>
  );
}
