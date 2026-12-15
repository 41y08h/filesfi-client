import React, { FC, ReactNode } from "react";
import Head from "next/head";
import Navbar from "./Navbar";
import CobwebBg from "./CobwebBg";
import IncomingCallModal from "./IncomingCallModal";
import { Toaster } from "react-hot-toast";

const Layout: FC<{ children: ReactNode }> = ({ children }) => {
  return (
    <div className="main relative">
      <CobwebBg />
      <Head>
        <title>FilesFi - Share files with ease</title>
      </Head>
      <div className="relative z-10 flex flex-col bg-gray-200 min-h-screen max-w-5xl mx-auto">
        <Navbar />
        {children}
      </div>
      <IncomingCallModal />
      <Toaster position="bottom-center" />
    </div>
  );
};

export default Layout;
