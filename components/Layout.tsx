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
    <div className="main relative min-h-screen flex flex-col overflow-x-clip text-gray-900 dark:text-gray-100 transition-colors duration-200">
      <CobwebBg />
      <Head>
        <title>FilesFi - Share files with ease</title>
      </Head>
      <Navbar />
      <div className="relative z-10 flex-1 flex flex-col w-full max-w-[1440px] mx-auto">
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
