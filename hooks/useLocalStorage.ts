import { useCallback, useSyncExternalStore } from "react";

const LOCAL_STORAGE_EVENT = "filesfi-local-storage";

export function useLocalStorageString(
  key: string,
  defaultValue = ""
): [string, (value: string) => void] {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      const handleStorage = (e: StorageEvent) => {
        if (!e.key || e.key === key) onStoreChange();
      };
      const handleCustom = (e: Event) => {
        const detail = (e as CustomEvent<{ key: string }>).detail;
        if (!detail || detail.key === key) onStoreChange();
      };

      window.addEventListener("storage", handleStorage);
      window.addEventListener(LOCAL_STORAGE_EVENT, handleCustom);
      return () => {
        window.removeEventListener("storage", handleStorage);
        window.removeEventListener(LOCAL_STORAGE_EVENT, handleCustom);
      };
    },
    [key]
  );

  const getSnapshot = useCallback(() => {
    try {
      return window.localStorage.getItem(key) ?? defaultValue;
    } catch {
      return defaultValue;
    }
  }, [key, defaultValue]);

  const getServerSnapshot = useCallback(() => defaultValue, [defaultValue]);

  const value = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const setValue = useCallback(
    (next: string) => {
      try {
        if (next === "") {
          window.localStorage.removeItem(key);
        } else {
          window.localStorage.setItem(key, next);
        }
        window.dispatchEvent(
          new CustomEvent(LOCAL_STORAGE_EVENT, { detail: { key } })
        );
      } catch {
        // Ignore storage quota / privacy mode errors
      }
    },
    [key]
  );

  return [value, setValue];
}

export function useLocalStorageBoolean(
  key: string,
  defaultValue: boolean
): [boolean, (value: boolean) => void] {
  const [raw, setRaw] = useLocalStorageString(
    key,
    defaultValue ? "true" : "false"
  );

  const setBool = useCallback(
    (next: boolean) => {
      setRaw(next ? "true" : "false");
    },
    [setRaw]
  );

  return [raw === "true", setBool];
}
