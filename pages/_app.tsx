import "../styles/globals.css";
import type { AppProps } from "next/app";
import { DM_Sans, JetBrains_Mono } from "next/font/google";
import Layout from "../components/Layout";
import { ThemeProvider } from "../providers/ThemeProvider";
import { WebSocketProvider } from "../providers/WebSocketProvider";
import { WebRTCProvider } from "../providers/WebRTCProvider";

const dmSans = DM_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
});

export default function App({ Component, pageProps }: AppProps) {
  return (
    <div className={`${dmSans.variable} ${jetbrainsMono.variable} font-sans`}>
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
  );
}
