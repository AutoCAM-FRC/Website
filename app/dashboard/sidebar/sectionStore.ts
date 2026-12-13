"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";

/** Remembers which sidebar sections the user opened or closed by hand. */
const STORAGE_KEY = "autocam:sidebar-sections";
const CHANGE_EVENT = "autocam:sidebar-sections";

type SectionState = Record<string, boolean>;

function read(): string {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? "{}";
  } catch {
    return "{}";
  }
}

function parse(raw: string): SectionState {
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === "object" ? (value as SectionState) : {};
  } catch {
    return {};
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useSectionOpen(key: string, inSection: boolean): [boolean, (open: boolean) => void] {
  const raw = useSyncExternalStore(subscribe, read, () => "{}");
  const stored = parse(raw)[key];
  // The hand-set state wins; untouched sections open while you are inside them.
  const open = stored ?? inSection;

  const setOpen = useCallback(
    (next: boolean) => {
      const state = { ...parse(read()), [key]: next };
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        // Private mode: the toggle still works for this page view.
      }
      window.dispatchEvent(new Event(CHANGE_EVENT));
    },
    [key]
  );

  // Arriving in a section from elsewhere opens it, even if it was closed earlier.
  useEffect(() => {
    if (inSection && parse(read())[key] === false) setOpen(true);
  }, [inSection, key, setOpen]);

  return [open, setOpen];
}
