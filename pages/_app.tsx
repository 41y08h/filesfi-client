import "../styles/globals.css";
import { useEffect } from "react";
import type { AppProps } from "next/app";
import { Inter } from "next/font/google";
import Layout from "../components/Layout";
import { ThemeProvider } from "../providers/ThemeProvider";
import { WebSocketProvider } from "../providers/WebSocketProvider";
import { WebRTCProvider } from "../providers/WebRTCProvider";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export default function App({ Component, pageProps }: AppProps) {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  return (
    <>
      <style jsx global>{`
        :root {
          --font-inter: ${inter.style.fontFamily};
        }
        html,
        body {
          font-family: ${inter.style.fontFamily};
        }
      `}</style>
      <div className={`${inter.className} ${inter.variable} font-sans`}>
        <ThemeProvider>
          <WebSocketProvider>
            <WebRTCProvider>
              <Layout>
                <Component {...pageProps} />
              </Layout>
            </WebRTCProvider>
          </WebSocketProvider>
        </ThemeProvider>
      </div>
    </>
  );
}
