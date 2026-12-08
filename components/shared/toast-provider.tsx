"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, CircleAlert, X } from "lucide-react";

type ToastInput = { tone: "success" | "error"; message: string; afterRoute?: string };
type Toast = ToastInput & { id: number };
type Notify = (input: ToastInput) => void;
const ToastContext = createContext<Notify | null>(null);
const ArrivalContext = createContext<((route: string) => void) | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const nextId = useRef(0);
  const deferred = useRef<{ route: string; toast: Toast; expires: number }[]>([]);
  const dismiss = useCallback((id: number) => setItems(items => items.filter(item => item.id !== id)), []);
  const notify = useCallback<Notify>((input) => {
    if (!input.message.trim()) return;
    const id = ++nextId.current;
    const toast = { tone: input.tone, message: input.message, id };
    if (input.afterRoute) {
      const now = Date.now();
      deferred.current = [...deferred.current.filter(entry => entry.expires > now), { route: input.afterRoute, toast, expires: now + 120000 }];
      return;
    }
    setItems(items => [...items, toast].slice(-5));
  }, []);
  const arrive = useCallback((route: string) => {
    const now = Date.now();
    const waiting = deferred.current.filter(entry => entry.expires > now);
    const ready = waiting.filter(entry => entry.route === route).map(entry => entry.toast);
    deferred.current = waiting.filter(entry => entry.route !== route);
    if (ready.length) setItems(items => [...items, ...ready].slice(-5));
  }, []);
  return (
    <ToastContext.Provider value={notify}>
      <ArrivalContext.Provider value={arrive}>
      {children}
      <div data-toast-viewport data-pull-refresh-exclude className="pointer-events-none fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[100] mx-auto flex max-h-[50dvh] max-w-md flex-col gap-2 overflow-y-auto">
        {items.map(item => <ToastRow key={item.id} item={item} dismiss={dismiss} />)}
      </div>
      </ArrivalContext.Provider>
    </ToastContext.Provider>
  );
}

function ToastRow({ item, dismiss }: { item: Toast; dismiss: (id: number) => void }) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (item.tone === "error" || paused) return;
    const timer = window.setTimeout(() => dismiss(item.id), 5500);
    return () => window.clearTimeout(timer);
  }, [item.id, item.tone, dismiss, paused]);
  const Glyph = item.tone === "success" ? CheckCircle2 : CircleAlert;
  return (
    <div className="pointer-events-auto flex min-w-0 items-center gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-3 text-on-surface shadow-sm"
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)} onBlurCapture={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false);
      }}>
      <Glyph aria-hidden="true" className={item.tone === "success" ? "size-5 shrink-0 text-income" : "size-5 shrink-0 text-expense"} />
      <div role={item.tone === "error" ? "alert" : "status"} className="min-w-0 flex-1 break-words text-body-sm font-medium">
        <span className="sr-only">{item.tone === "success" ? "Berhasil: " : "Gagal: "}</span>{item.message}
      </div>
      <button type="button" aria-label="Tutup notifikasi" className="flex size-11 shrink-0 items-center justify-center rounded-lg text-on-surface-variant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => dismiss(item.id)}><X aria-hidden="true" className="size-5" /></button>
    </div>
  );
}
export function useToast(): Notify {
  const notify = useContext(ToastContext);
  if (!notify) throw new Error("useToast must be inside ToastProvider");
  return notify;
}

/** Mounted inside resolved page content, not its loading fallback. */
export function ToastArrival({ route }: { route: string }) {
  const arrive = useContext(ArrivalContext);
  useEffect(() => { arrive?.(route); }, [arrive, route]);
  return null;
}
