import Head from "next/head";
import Image from "next/image";

export default function About() {
  return (
    <div className="p-8 pb-16">
      <Head>
        <title>About the project - FilesFi</title>
      </Head>
      <article className="flex flex-col max-w-xl mx-auto">
        <h1 className="text-center font-bold text-2xl mt-4">
          About the Project
        </h1>
        <div className="bg-white dark:bg-gray-800 dark:border dark:border-gray-700 w-full mt-8 flex justify-center p-4 rounded-lg">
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
              another through the use of WebRTC technology. It generates a
              6-digit unique ID for every connected device. The user can share
              the ID, invite link, or QR code with another user to connect with
              them. Once the connection is established, users can exchange
              files, folders, and quick messages directly without server file
              storage.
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
