import React, { FC, ReactNode } from "react";
import Head from "next/head";
import Navbar from "./Navbar";
import IncomingCallModal from "./IncomingCallModal";
import { Toaster } from "react-hot-toast";

const Layout: FC<{ children: ReactNode }> = ({ children }) => {
  return (
    <div className="min-h-screen flex flex-col bg-[#E4E1D9] dark:bg-[#171715] text-[#1D1C1A] dark:text-[#F2EFE9] transition-colors duration-200">
      <Head>
        <title>FilesFi - Share files with ease</title>
      </Head>

      <Navbar />

      <main className="flex-1 flex flex-col w-full max-w-4xl mx-auto">
        {children}
      </main>

      <IncomingCallModal />

      <Toaster
        position="bottom-center"
        toastOptions={{
          style: {
            borderRadius: "10px",
            background: "#1D1C1A",
            color: "#F5F2EB",
            border: "1px solid #34332E",
            boxShadow: "0 8px 20px rgba(0, 0, 0, 0.2)",
            fontSize: "13px",
          },
        }}
      />
    </div>
  );
};

export default Layout;
