import React, { FC, ReactNode } from "react";
import Head from "next/head";
import Navbar from "./Navbar";
import CobwebBg from "./CobwebBg";
import IncomingCallModal from "./IncomingCallModal";
import { Toaster } from "react-hot-toast";
import { useTheme } from "../providers/ThemeProvider";

const Layout: FC<{ children: ReactNode }> = ({ children }) => {
  const { theme } = useTheme();

  return (
    <div className="main relative">
      <CobwebBg />
      <Head>
        <title>FilesFi - Share files with ease</title>
      </Head>
      <div className="relative z-10 flex flex-col bg-gray-200 dark:bg-gray-900 text-gray-900 dark:text-gray-100 min-h-screen max-w-5xl mx-auto shadow-md dark:border-x dark:border-gray-800 transition-colors duration-200">
        <Navbar />
        {children}
      </div>
      <IncomingCallModal />
      <Toaster
        position="bottom-center"
        toastOptions={{
          style:
            theme === "dark"
              ? {
                  background: "#1f2937",
                  color: "#f9fafb",
                  border: "1px solid #374151",
                }
              : undefined,
        }}
      />
    </div>
  );
};

export default Layout;
