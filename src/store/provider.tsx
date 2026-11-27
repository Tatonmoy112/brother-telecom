"use client";
import { configureStore, createSlice, PayloadAction } from "@reduxjs/toolkit";
import { Provider, shallowEqual, useDispatch, useSelector } from "react-redux";
import { useEffect, useState, type ReactNode } from "react";
import { Toaster, toast } from "react-hot-toast";
import { validateWorkspace } from "@/domain/validation";
import { clearWorkspace } from "@/domain/workspace";
import { transact, uid } from "@/domain/engine";
import type { Command, DemoState } from "@/domain/types";
import {
  loadWorkspace,
  readWorkspaceSnapshot,
  WORKSPACE_STORAGE,
} from "./workspace";

const STORAGE = WORKSPACE_STORAGE;
interface AppState {
  data: DemoState | null;
  userId: string | null;
  ready: boolean;
  storageError: string;
}
const initialState: AppState = {
  data: null,
  userId: null,
  ready: false,
  storageError: "",
};
const slice = createSlice({
  name: "demo",
  initialState,
  reducers: {
    load: (_state, action: PayloadAction<AppState>) => action.payload,
    replace: (state, action: PayloadAction<DemoState>) => {
      state.data = action.payload;
    },
    login: (state, action: PayloadAction<string | null>) => {
      state.userId = action.payload;
    },
  },
});
function makeStore() {
  return configureStore({ reducer: slice.reducer });
}
export const useApp = () =>
  useSelector(
    (s: AppState) => ({
      data: s.data,
      userId: s.userId,
      ready: s.ready,
      storageError: s.storageError,
    }),
    shallowEqual,
  );
export function DemoProvider({ children }: { children: ReactNode }) {
  const [store] = useState(makeStore);
  useEffect(() => {
    const workspace = loadWorkspace({
      getItem: (key) => window.localStorage.getItem(key),
      setItem: (key, value) => window.localStorage.setItem(key, value),
    });
    store.dispatch(slice.actions.load({ ...workspace, ready: true }));
  }, [store]);
  return (
    <Provider store={store}>
      {children}
      <Toaster
        position="top-right"
        toastOptions={{
          duration: 4000,
          style: { fontSize: "13px", borderRadius: "12px" },
        }}
      />
    </Provider>
  );
}
export function useDemo() {
  const app = useApp();
  const dispatch = useDispatch();
  const s = app.data!;
  const user = s?.users.find((u) => u.id === app.userId && u.active);
  function persist(
    data: DemoState,
    userId: string | null,
    expectedRaw: string | null,
  ) {
    if (localStorage.getItem(STORAGE) !== expectedRaw)
      throw new Error(
        "Workspace changed. Review the latest records and try again.",
      );
    try {
      localStorage.setItem(STORAGE, JSON.stringify({ data, userId }));
    } catch {
      throw new Error(
        "Browser storage is full or unavailable. No changes were committed. Export your reports, then free browser storage or reset the workspace.",
      );
    }
  }
  function prepare(command: Command, key: string) {
    try {
      const raw = localStorage.getItem(STORAGE);
      const latest = raw ? readWorkspaceSnapshot(raw).data : s;
      const result = transact(latest, app.userId ?? "", command, key);
      validateWorkspace(result.state);
      if (localStorage.getItem(STORAGE) !== raw)
        throw new Error(
          "Workspace changed. Review the latest records and try again.",
        );
      return {
        ...result,
        raw,
        command: structuredClone(command),
        userId: app.userId,
      };
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Unable to prepare preview.",
      );
      return null;
    }
  }
  function run(
    command: Command,
    key = uid("REQ"),
    expectedRaw?: string | null,
  ) {
    try {
      // Read the latest persisted snapshot to catch a stale device selection in another tab.
      const raw = localStorage.getItem(STORAGE);
      if (expectedRaw !== undefined && raw !== expectedRaw)
        throw new Error(
          "Workspace changed. Open a refreshed invoice preview before confirming.",
        );
      const latest = raw ? readWorkspaceSnapshot(raw).data : s;
      const result = transact(latest, app.userId ?? "", command, key);
      validateWorkspace(result.state);
      if (localStorage.getItem(STORAGE) !== raw)
        throw new Error(
          "Workspace changed. Review the latest records and try again.",
        );
      persist(result.state, app.userId, raw);
      dispatch(slice.actions.replace(result.state));
      toast.success("Saved successfully");
      return result.reference;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to save.");
      return null;
    }
  }
  function login(id: string | null) {
    try {
      const raw = localStorage.getItem(STORAGE);
      const latest = raw ? readWorkspaceSnapshot(raw).data : s;
      if (id && !latest.users.some((u) => u.id === id && u.active))
        throw new Error("This account is no longer active.");
      persist(latest, id, raw);
      dispatch(slice.actions.replace(latest));
      dispatch(slice.actions.login(id));
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  }
  function reset() {
    try {
      const raw = localStorage.getItem(STORAGE);
      const latest = raw ? readWorkspaceSnapshot(raw).data : s;
      const actor = latest.users.find((u) => u.id === app.userId && u.active);
      if (actor?.role !== "Owner")
        throw new Error("Only the Owner can reset the workspace.");
      const data = clearWorkspace(latest);
      validateWorkspace(data);
      persist(data, app.userId, raw);
      dispatch(slice.actions.replace(data));
      toast.success("Workspace cleared. Settings and accounts retained.");
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  }
  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key === STORAGE && event.newValue) {
        try {
          const value = readWorkspaceSnapshot(event.newValue);
          dispatch(slice.actions.replace(value.data));
        } catch {
          /* retain current valid snapshot */
        }
      }
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [dispatch]);
  return { ...app, s, user, run, prepare, login, reset };
}
