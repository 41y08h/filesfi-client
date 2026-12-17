import Head from "next/head";
import Image from "next/image";

export default function About() {
  return (
    <div className="p-4 sm:p-8 pb-16">
      <Head>
        <title>About the project - FilesFi</title>
      </Head>
      <article className="animate-fade-slide-up flex flex-col max-w-xl mx-auto rounded-2xl bg-white/65 dark:bg-gray-900/60 backdrop-blur-xl border border-white/65 dark:border-white/10 shadow-[0_12px_40px_rgba(0,0,0,0.08)] p-6 sm:p-8">
        <h1 className="text-center font-bold text-2xl">
          About the Project
        </h1>
        <div className="bg-white/80 dark:bg-gray-800/75 border border-white/70 dark:border-gray-700/70 w-full mt-6 flex justify-center p-4 rounded-xl">
          <div className="w-full h-64 relative">
            <Image
              src="/webrtc.gif"
              fill
              className="object-contain"
              alt="web-rtc"
            />
          </div>
        </div>
        <div className="mt-8">
          <div className="text-sm font-light">
            <p className="mt-2">
              This project was made to share files directly from one device to
              another through the use of WebRTC technology. Every online device
              automatically receives a friendly public nickname so you can
              select files or notes first and tap any discovered device to send
              straight over WebRTC without server file storage.
            </p>
            <p className="mt-4">
              This is an OSS (Open Source Software) and its entire codebase can
              be found on Github. It&apos;s a webapp and there&apos;s a separate
              server and repository for{" "}
              <a
                target="_blank"
                rel="noreferrer"
                className="text-blue-800 dark:text-blue-400 underline"
                href="https://github.com/41y08h/filesfi-api"
              >
                backend
              </a>{" "}
              and{" "}
              <a
                target="_blank"
                rel="noreferrer"
                className="text-blue-800 dark:text-blue-400 underline"
                href="https://github.com/41y08h/filesfi-client"
              >
                frontend
              </a>
              .
            </p>
          </div>
        </div>
      </article>
    </div>
  );
}
