import Image from "next/image";
import SeoHead from "../components/SeoHead";

export default function About() {
  return (
    <div className="p-4 sm:p-8 pb-16">
      <SeoHead
        title="About FilesFi — Peer-to-Peer WebRTC File Sharing"
        description="Learn how FilesFi transfers files, folders, and instant messages directly between browsers over WebRTC without storing data on any server."
        path="/about"
      />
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
              alt="WebRTC peer-to-peer connection diagram"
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
              be found on GitHub. It&apos;s a web app with separate repositories
              for the{" "}
              <a
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-800 dark:text-blue-400 underline"
                href="https://github.com/41y08h/filesfi-api"
              >
                backend
              </a>{" "}
              and{" "}
              <a
                target="_blank"
                rel="noopener noreferrer"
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
