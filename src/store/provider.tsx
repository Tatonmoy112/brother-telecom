"use client";
import { configureStore, createSlice, PayloadAction } from "@reduxjs/toolkit";
import { Provider, shallowEqual, useDispatch, useSelector } from "react-redux";
import { useEffect, useState, type ReactNode } from "react";
import { Toaster, toast } from "react-hot-toast";
import { migrateCustomers } from "@/domain/customers";
import { validateWorkspace } from "@/domain/seed-expansion";
import { createSeed } from "@/domain/seed";
import { transact, uid } from "@/domain/engine";
import type { Command, DemoState } from "@/domain/types";
import { loadWorkspace, WORKSPACE_STORAGE } from "./workspace";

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
  function persist(data: DemoState, userId = app.userId) {
    try {
      localStorage.setItem(STORAGE, JSON.stringify({ data, userId }));
    } catch {
      throw new Error(
        "Browser storage is full or unavailable. No changes were committed. Export your reports, then free browser storage or reset the workspace.",
      );
    }
  }
  function run(command: Command, key = uid("REQ")) {
    try {
      // Read the latest persisted snapshot to catch a stale device selection in another tab.
      const raw = localStorage.getItem(STORAGE);
      const latest = raw ? (JSON.parse(raw).data as DemoState) : s;
      const result = transact(
        migrateCustomers(latest),
        app.userId ?? "",
        command,
        key,
      );
      validateWorkspace(result.state);
      if (localStorage.getItem(STORAGE) !== raw)
        throw new Error(
          "Workspace changed. Review the latest records and try again.",
        );
      persist(result.state);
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
      persist(s, id);
      dispatch(slice.actions.login(id));
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  function reset() {
    try {
      const data = createSeed();
      persist(data, "owner");
      dispatch(slice.actions.replace(data));
      dispatch(slice.actions.login("owner"));
      toast.success("Workspace restored to its starting records");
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
          const value = JSON.parse(event.newValue);
          if (value.data.version === 1) {
            const next = migrateCustomers(value.data);
            validateWorkspace(next);
            dispatch(slice.actions.replace(next));
          }
        } catch {
          /* retain current valid snapshot */
        }
      }
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [dispatch]);
  return { ...app, s, user, run, login, reset };
}
