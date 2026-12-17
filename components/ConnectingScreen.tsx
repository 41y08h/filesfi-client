import React, { FC } from "react";
import { AlertCircle, Loader2, RefreshCw, Wrench } from "lucide-react";
import { useWebSocket } from "../providers/WebSocketProvider";

const ConnectingScreen: FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { socketStatus, errorMessage, retryConnection } = useWebSocket();
  const wrapperClass = compact
    ? "flex justify-center items-center py-6 px-4"
    : "flex-1 flex justify-center items-center p-6";

  if (socketStatus === "unconfigured") {
    return (
      <div className={wrapperClass}>
        <div className="bg-white/70 dark:bg-gray-900/65 backdrop-blur-xl border border-white/65 dark:border-white/10 rounded-xl p-6 max-w-md w-full text-center shadow-lg">
          <Wrench className="text-3xl mx-auto mb-2 text-gray-800 dark:text-gray-200" />
          <p className="font-semibold text-gray-900 dark:text-white">
            Server not configured
          </p>
          <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">
            {errorMessage}
          </p>
          <div className="mt-3 rounded bg-gray-100 dark:bg-gray-950 border border-gray-300 dark:border-gray-700 p-2.5 text-left font-mono text-xs text-gray-800 dark:text-gray-200">
            NEXT_PUBLIC_API_HOST=http://localhost:5000
          </div>
        </div>
      </div>
    );
  }

  if (socketStatus === "error") {
    return (
      <div className={wrapperClass}>
        <div className="bg-white/70 dark:bg-gray-900/65 backdrop-blur-xl border border-white/65 dark:border-white/10 rounded-xl p-6 max-w-md w-full text-center shadow-lg">
          <AlertCircle className="text-3xl mx-auto mb-2 text-red-600 dark:text-red-400" />
          <p className="font-semibold text-gray-900 dark:text-white">
            Unable to connect
          </p>
          <p className="text-sm text-gray-600 dark:text-gray-300 mt-1 break-words">
            {errorMessage || "Could not reach the connection server."}
          </p>
          <button
            type="button"
            onClick={retryConnection}
            className="mt-4 inline-flex items-center gap-2 bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700 text-white px-4 py-2 rounded-lg text-sm font-light transition"
          >
            <RefreshCw className="w-4 h-4" />
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={wrapperClass}>
      <div className="animate-fade-slide-up flex flex-col items-center justify-center text-center text-gray-800 dark:text-gray-200">
        <div className="relative flex h-12 w-12 items-center justify-center mb-2">
          <span
            aria-hidden="true"
            className="animate-ping-soft absolute inset-0 rounded-full border border-blue-600/35 dark:border-blue-400/35"
          />
          <Loader2 className="w-8 h-8 animate-spin text-blue-800 dark:text-blue-400" />
        </div>
        <p>Connecting...</p>
        <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">
          This may take up to 2 minutes if the server is waking up
        </p>
      </div>
    </div>
  );
};

export default ConnectingScreen;
