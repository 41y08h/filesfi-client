import { useEffect, useRef } from "react";
import socket from "../RTCs/socket";

export default function useEventSubscription<T extends unknown[] = unknown[]>(
  event: string,
  listener: (...args: T) => unknown
): void {
  const listenerRef = useRef(listener);

  useEffect(() => {
    listenerRef.current = listener;
  });

  useEffect(() => {
    const handler = (...args: T) => {
      listenerRef.current(...args);
    };

    socket.on(event, handler);
    return () => {
      socket.off(event, handler);
    };
  }, [event]);
}
