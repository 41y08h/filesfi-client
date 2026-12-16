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
        <div className="bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-700 rounded-lg p-6 max-w-md w-full text-center shadow-sm">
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
        <div className="bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-700 rounded-lg p-6 max-w-md w-full text-center shadow-sm">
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
      <div className="flex flex-col items-center justify-center text-center text-gray-800 dark:text-gray-200">
        <Loader2 className="w-8 h-8 mb-2 animate-spin" />
        <p>Connecting...</p>
        <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">
          This may take up to 2 minutes if the server is waking up
        </p>
      </div>
    </div>
  );
};

export default ConnectingScreen;
