import "../styles/globals.css";
import type { AppProps } from "next/app";
import { Inter } from "next/font/google";
import Layout from "../components/Layout";
import { WebSocketProvider } from "../providers/WebSocketProvider";
import { WebRTCProvider } from "../providers/WebRTCProvider";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export default function App({ Component, pageProps }: AppProps) {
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
        <WebSocketProvider>
          <WebRTCProvider>
            <Layout>
              <Component {...pageProps} />
            </Layout>
          </WebRTCProvider>
        </WebSocketProvider>
      </div>
    </>
  );
}
