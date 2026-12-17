import React, { FC } from "react";
import Head from "next/head";

const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || "https://filesfi.netlify.app"
).replace(/\/+$/, "");

interface SeoHeadProps {
  title: string;
  description: string;
  path?: string;
  noindex?: boolean;
  jsonLd?: Record<string, unknown>;
}

const SeoHead: FC<SeoHeadProps> = ({
  title,
  description,
  path = "/",
  noindex = false,
  jsonLd,
}) => {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const canonicalUrl = `${SITE_URL}${normalizedPath === "/" ? "/" : normalizedPath}`;
  const coverUrl = `${SITE_URL}/filesfi_cover.jpg`;
  const robotsContent = noindex
    ? "noindex, follow"
    : "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1";

  return (
    <Head>
      <title key="title">{title}</title>
      <meta key="robots" name="robots" content={robotsContent} />
      <meta key="description" name="description" content={description} />
      <meta
        key="keywords"
        name="keywords"
        content="WebRTC file sharing, peer to peer file transfer, P2P file share, send folders browser, local network file sharing, instant notes, FilesFi"
      />
      <meta key="author" name="author" content="FilesFi" />
      <meta key="application-name" name="application-name" content="FilesFi" />
      {!noindex && <link key="canonical" rel="canonical" href={canonicalUrl} />}

      {/* Open Graph */}
      <meta key="og:type" property="og:type" content="website" />
      <meta key="og:site_name" property="og:site_name" content="FilesFi" />
      <meta key="og:locale" property="og:locale" content="en_US" />
      <meta key="og:url" property="og:url" content={canonicalUrl} />
      <meta key="og:title" property="og:title" content={title} />
      <meta
        key="og:description"
        property="og:description"
        content={description}
      />
      <meta key="og:image" property="og:image" content={coverUrl} />
      <meta key="og:image:width" property="og:image:width" content="1920" />
      <meta key="og:image:height" property="og:image:height" content="1080" />
      <meta
        key="og:image:alt"
        property="og:image:alt"
        content="FilesFi — Instant peer-to-peer WebRTC file, folder, and note sharing"
      />

      {/* Twitter / X Card */}
      <meta key="twitter:card" name="twitter:card" content="summary_large_image" />
      <meta key="twitter:url" name="twitter:url" content={canonicalUrl} />
      <meta key="twitter:title" name="twitter:title" content={title} />
      <meta
        key="twitter:description"
        name="twitter:description"
        content={description}
      />
      <meta key="twitter:image" name="twitter:image" content={coverUrl} />
      <meta
        key="twitter:image:alt"
        name="twitter:image:alt"
        content="FilesFi — Instant peer-to-peer WebRTC file, folder, and note sharing"
      />

      {jsonLd && (
        <script
          key="jsonld"
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      )}
    </Head>
  );
};

export default SeoHead;
