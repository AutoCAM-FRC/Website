"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { demoFetch } from "@/lib/demo/client";
import { useDashboardEvents } from "@/app/dashboard/dashboardTeam";
import {
  DEFAULT_NEST_DEFAULTS,
  type NestDoc,
  type NestEdit,
  type NestSheetDoc,
  type NestSheetEdit,
} from "@/lib/nesting/nestDoc";

/**
 * The nest everyone sees. Edits show at once, save shortly after, and other
 * people's changes arrive by polling. If someone else saved first, their
 * version wins and this browser's edit is dropped with a notice.
 *
 * Off (`live` false, for the ×N demo and made-up epics) it keeps everything in
 * this browser and saves nothing.
 */

const POLL_MS = 2000;
const SAVE_DELAY_MS = 300;

export interface LayoutShare {
  plate_id: number;
  signature: string;
  settled: unknown;
}

/** What the page edits: the saved nest, plus empty sheets only this browser has. */
export interface NestState {
  edit: NestEdit;
  /** Sheets with nothing on them yet: never saved, so no one else sees them. */
  local: NestSheetEdit[];
  /** Set once the sheets were changed here, so a starter sheet isn't added again. */
  touched: boolean;
}

export interface SharedNest extends NestState {
  /** Saved sheets by key: plate, shared layout, lock and jobs. */
  saved: Map<string, NestSheetDoc>;
  /** Copies of each part not on a plate yet, by part id; null until loaded. */
  available: Record<string, number> | null;
  /** A new sheet's size for this material's machines; null until loaded or from an older server. */
  defaultSheet: { length: number; width: number } | null;
  /** The saved nest's revision; changes when anything shown does. */
  rev: string | null;
  /** An edit is waiting to be saved. */
  saving: boolean;
  live: boolean;
  loading: boolean;
  error: string | null;
  /** Something the user should know, such as an edit lost to someone else's. */
  notice: string | null;
  dismissNotice: () => void;
  change: (fn: (state: NestState) => NestState) => void;
  /** Share finished layouts of saved sheets. */
  shareLayouts: (entries: LayoutShare[]) => void;
  /** POST to /api/pc/{id}/nest/{action}; the saved nest it returns is shown. */
  act: (action: "cam" | "unlock" | "finish" | "decide", body: unknown) => Promise<void>;
}

const EMPTY: NestEdit = { version: 0, defaults: DEFAULT_NEST_DEFAULTS, held: {}, group_order: [], sheets: [] };

const editOf = (doc: NestDoc): NestEdit => ({
  version: doc.version,
  defaults: doc.defaults,
  held: doc.held,
  group_order: doc.group_order,
  sheets: doc.sheets.map(({ plate_id, key, length, width, auto, mill_id, edge, spacing, pins }) => ({
    plate_id,
    key,
    length,
    width,
    auto,
    mill_id,
    edge,
    spacing,
    pins,
  })),
});

/**
 * An unsaved edit moved onto a newer saved nest: its version, plate ids for
 * sheets saved meanwhile, and without saved sheets the server no longer has
 * (deleted as cut, or by someone else).
 */
function rebase(edit: NestEdit, doc: NestDoc): NestEdit {
  const ids = new Map(doc.sheets.map((s) => [s.key, s.plate_id]));
  const plates = new Set(doc.sheets.map((s) => s.plate_id));
  return {
    ...edit,
    version: doc.version,
    sheets: edit.sheets
      .filter((s) => !s.plate_id || plates.has(s.plate_id))
      .map((s) => (s.plate_id || !ids.has(s.key) ? s : { ...s, plate_id: ids.get(s.key) })),
  };
}

async function messageOf(res: Response, fallback: string) {
  try {
    const body = (await res.json()) as { message?: string } | { message?: string }[];
    const message = Array.isArray(body) ? body[0]?.message : body.message;
    return message || fallback;
  } catch {
    return fallback;
  }
}

export function useSharedNest(categoryId: number, live: boolean): SharedNest {
  const [doc, setDoc] = useState<NestDoc | null>(null);
  const [pending, setPending] = useState<NestEdit | null>(null);
  const [local, setLocal] = useState<{ sheets: NestSheetEdit[]; touched: boolean }>({ sheets: [], touched: false });
  const localRef = useRef(local);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // The latest values, for the save and poll loops.
  const docRef = useRef<NestDoc | null>(null);
  const pendingRef = useRef<NestEdit | null>(null);
  const saving = useRef(false);
  const timer = useRef<number | null>(null);
  const shared = useRef(new Map<number, string>());
  const base = useRef(`/api/pc/${categoryId}/nest`);

  // The dashboard sidebar counts each material's parts; a sheet deleted as cut can delete some, so reload it then.
  const { notifyCategoriesChanged } = useDashboardEvents();
  const notifyRef = useRef(notifyCategoriesChanged);
  useEffect(() => {
    notifyRef.current = notifyCategoriesChanged;
  }, [notifyCategoriesChanged]);

  const adopt = useCallback((next: NestDoc) => {
    const before = docRef.current?.sheets.length;
    docRef.current = next;
    setDoc(next);
    if (before !== undefined && before !== next.sheets.length) notifyRef.current();
    if (pendingRef.current) {
      pendingRef.current = rebase(pendingRef.current, next);
      setPending(pendingRef.current);
    }
  }, []);

  const save = useCallback(async () => {
    timer.current = null;
    const sent = pendingRef.current;
    if (!sent || saving.current) return;
    saving.current = true;
    try {
      const res = await demoFetch(base.current, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(sent),
      });
      if (res.status === 409) {
        const body = (await res.json()) as { message?: string; nest?: NestDoc };
        pendingRef.current = null;
        setPending(null);
        if (body.nest) adopt(body.nest);
        setNotice(body.message ?? "Someone else just changed this nest.");
      } else if (!res.ok) {
        // Refused: show the saved nest again, with why.
        if (pendingRef.current === sent) {
          pendingRef.current = null;
          setPending(null);
        }
        setNotice(await messageOf(res, `Couldn’t save the nest (${res.status}).`));
      } else {
        const next = (await res.json()) as NestDoc;
        if (pendingRef.current === sent) {
          pendingRef.current = null;
          setPending(null);
        }
        adopt(next);
      }
    } catch {
      setNotice("Couldn’t reach the server to save the nest.");
    } finally {
      saving.current = false;
      // Edits made while this save was out go in the next one.
      if (pendingRef.current && pendingRef.current !== sent && timer.current === null)
        timer.current = window.setTimeout(() => void saveRef.current(), SAVE_DELAY_MS);
    }
  }, [adopt]);
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  }, [save]);

  const change = useCallback(
    (fn: (state: NestState) => NestState) => {
      const from = pendingRef.current ?? (docRef.current ? editOf(docRef.current) : EMPTY);
      const next = fn({ edit: from, local: localRef.current.sheets, touched: localRef.current.touched });
      if (next.local !== localRef.current.sheets || next.touched !== localRef.current.touched) {
        localRef.current = { sheets: next.local, touched: next.touched };
        setLocal(localRef.current);
      }
      if (next.edit === from) return;
      pendingRef.current = next.edit;
      setPending(next.edit);
      if (!live) return;
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(save, SAVE_DELAY_MS);
    },
    [live, save]
  );

  // Load, then keep up with everyone else's changes.
  useEffect(() => {
    if (!live) return;
    let stopped = false;
    const poll = async () => {
      if (stopped || saving.current || document.visibilityState !== "visible") return;
      const rev = docRef.current?.rev;
      try {
        const res = await demoFetch(rev ? `${base.current}?rev=${encodeURIComponent(rev)}` : base.current);
        if (stopped || res.status === 204) return;
        if (!res.ok) {
          if (!docRef.current) setError(await messageOf(res, `Couldn’t load the nest (${res.status}).`));
          return;
        }
        adopt((await res.json()) as NestDoc);
        setError(null);
      } catch {
        if (!docRef.current) setError("Couldn’t reach the server.");
      }
    };
    void poll();
    const interval = window.setInterval(poll, POLL_MS);
    const onVisible = () => void poll();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [live, adopt]);

  // Don't drop an edit made just before leaving.
  useEffect(() => {
    const flush = () => {
      if (!live || !pendingRef.current) return;
      void fetch(base.current, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(pendingRef.current),
        keepalive: true,
      });
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [live]);

  const shareLayouts = useCallback(
    (entries: LayoutShare[]) => {
      if (!live) return;
      const fresh = entries.filter((e) => shared.current.get(e.plate_id) !== e.signature);
      if (!fresh.length) return;
      for (const e of fresh) shared.current.set(e.plate_id, e.signature);
      void demoFetch(`${base.current}/layouts`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ entries: fresh }),
      }).catch(() => {
        for (const e of fresh) shared.current.delete(e.plate_id);
      });
    },
    [live]
  );

  const act = useCallback(
    async (action: "cam" | "unlock" | "finish" | "decide", body: unknown) => {
      const res = await demoFetch(`${base.current}/${action}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await messageOf(res, `The server refused (${res.status}).`));
      adopt((await res.json()) as NestDoc);
    },
    [adopt]
  );

  const edit = pending ?? (doc ? editOf(doc) : EMPTY);
  const saved = new Map((doc?.sheets ?? []).map((s) => [s.key, s]));
  return {
    edit,
    local: local.sheets,
    touched: local.touched,
    saved,
    available: doc?.available ?? null,
    defaultSheet: doc?.default_sheet ?? null,
    rev: doc?.rev ?? null,
    saving: pending !== null,
    live,
    loading: live && !doc && !error,
    error,
    notice,
    dismissNotice: () => setNotice(null),
    change,
    shareLayouts,
    act,
  };
}
