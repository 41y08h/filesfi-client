import React, { FC } from "react";
import { AlertCircle, Loader2, RefreshCw, Wrench } from "lucide-react";
import { useWebSocket } from "../providers/WebSocketProvider";

const ConnectingScreen: FC = () => {
  const { socketStatus, errorMessage, retryConnection } = useWebSocket();

  const isError = socketStatus === "error";
  const isUnconfigured = socketStatus === "unconfigured";

  return (
    <div className="flex-1 flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-xl border border-[#CFCAC0] dark:border-[#2E2D29] bg-[#F7F5F0] dark:bg-[#20201D] p-7 paper-card text-center">
        {isUnconfigured ? (
          <>
            <div className="mx-auto mb-3.5 flex h-11 w-11 items-center justify-center rounded-lg bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400">
              <Wrench className="h-5 w-5" />
            </div>
            <h1 className="text-lg font-semibold">Server not configured</h1>
            <p className="mt-1.5 text-sm text-[#5C5952] dark:text-[#A5A096]">
              {errorMessage}
            </p>
            <div className="mt-4 rounded-lg border border-[#CFCAC0] dark:border-[#2E2D29] bg-[#EAE7DF] dark:bg-[#161614] p-3 text-left font-mono text-xs">
              NEXT_PUBLIC_API_HOST=http://localhost:5000
            </div>
          </>
        ) : isError ? (
          <>
            <div className="mx-auto mb-3.5 flex h-11 w-11 items-center justify-center rounded-lg bg-rose-100 dark:bg-rose-500/15 text-rose-700 dark:text-rose-400">
              <AlertCircle className="h-5 w-5" />
            </div>
            <h1 className="text-lg font-semibold">Unable to connect</h1>
            <p className="mt-1.5 text-sm text-[#5C5952] dark:text-[#A5A096] break-words">
              {errorMessage || "Could not reach the connection server."}
            </p>
            <button
              type="button"
              onClick={retryConnection}
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#1D1C1A] dark:bg-[#F2EFE9] hover:opacity-90 px-4 py-2 text-sm font-medium text-[#F7F5F0] dark:text-[#1D1C1A] transition"
            >
              <RefreshCw className="h-4 w-4" />
              Try again
            </button>
          </>
        ) : (
          <>
            <Loader2 className="mx-auto mb-3 h-7 w-7 animate-spin text-[#275D48] dark:text-emerald-400" />
            <h1 className="text-base font-semibold">Connecting...</h1>
            <p className="mt-1 text-sm text-[#5C5952] dark:text-[#A5A096]">
              Getting your temporary sharing ID ready
            </p>
          </>
        )}
      </div>
    </div>
  );
};

export default ConnectingScreen;
