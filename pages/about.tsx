import Head from "next/head";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, ExternalLink } from "lucide-react";

export default function About() {
  return (
    <div className="flex-1 px-4 py-8 sm:px-6 sm:py-12">
      <Head>
        <title>About - FilesFi</title>
      </Head>

      <article className="mx-auto max-w-xl space-y-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5C5952] dark:text-[#A5A096] hover:text-[#1D1C1A] dark:hover:text-white transition"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to FilesFi
        </Link>

        <h1 className="text-2xl font-semibold tracking-tight">
          About the Project
        </h1>

        <div className="rounded-xl border border-[#CFCAC0] dark:border-[#2E2D29] bg-white p-5 paper-card">
          <div className="relative h-56 w-full">
            <Image
              src="/webrtc.gif"
              fill
              className="object-contain"
              alt="WebRTC peer-to-peer connection diagram"
            />
          </div>
        </div>

        <div className="space-y-3 text-sm leading-relaxed text-[#4E4B45] dark:text-[#C5C0B6]">
          <p>
            FilesFi lets you share files, folders, and quick messages directly
            from one device to another using WebRTC. Each session gets a
            6-digit ID that you can share by code, link, or QR code to connect
            directly without uploading files to a server.
          </p>
          <p>
            This is an open source project with separate repositories for the{" "}
            <a
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[#275D48] dark:text-emerald-400 underline"
              href="https://github.com/41y08h/filesfi-api"
            >
              backend
              <ExternalLink className="h-3 w-3" />
            </a>{" "}
            and{" "}
            <a
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[#275D48] dark:text-emerald-400 underline"
              href="https://github.com/41y08h/filesfi-client"
            >
              frontend
              <ExternalLink className="h-3 w-3" />
            </a>
            .
          </p>
        </div>
      </article>
    </div>
  );
}
