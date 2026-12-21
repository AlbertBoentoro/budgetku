"use client";
import { useRetryClock } from "@/components/shared/use-retry-clock";
import { useToast } from "@/components/shared/toast-provider";


import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { simulateGmailLimit, syncGmail } from "@/app/(app)/settings/gmail/actions";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { formatGmailDate } from "@/lib/gmail/date-format";

interface GmailSyncBarProps {
  demo?: boolean;
  emailAddress: string | null;
  connected: boolean;
  lastSyncedAt: string | null;
}

/**
 * Same authenticated server action as Settings > Gmail. This is a manual
 * Gmail-to-draft sync; it NEVER approves an email or changes account balances.
 */
export function GmailSyncBar({
  demo = false,
  emailAddress,
  connected,
  lastSyncedAt,
}: GmailSyncBarProps) {
  const router = useRouter();
  const toast = useToast();
  const retry = useRetryClock();
  const [isSyncing, startSync] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // Refresh the visible draft list, not Gmail itself. The backend receives push.
  useEffect(() => {
    if (!connected) return;
    const refresh = () => { if (document.visibilityState === "visible") router.refresh(); };
    const interval = window.setInterval(refresh, 20000);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(interval); document.removeEventListener("visibilitychange", refresh); };
  }, [connected, router]);

  function handleSync() {
    if (isSyncing || !retry.begin()) return;
    setError(null);
    startSync(async () => {
      try {
        const result = demo ? await simulateGmailLimit() : await syncGmail();
        if (!result.ok) {
          if (result.retryAfter) {
            toast({ tone: "error", message: retry.wait(result.retryAfter) });
            return;
          }
          setError(result.message);
          toast({ tone: "error", message: result.message });
          return;
        }
        if (demo) {
          toast({ tone: "success", message: "Simulasi berhasil. Gmail tidak diakses." });
          return;
        }
        toast({ tone: "success", message: "Sinkronisasi selesai. Periksa draft Gmail sebelum mencatat." });
        router.refresh();
      } catch {
        setError("Gagal menyinkronkan Gmail. Periksa koneksi lalu coba lagi.");
        toast({ tone: "error", message: "Sinkronisasi Gmail gagal." });
      } finally {
        retry.finish();
      }
    });
  }

  const lastSyncLabel = formatGmailDate(lastSyncedAt, {
    dateStyle: "medium",
    timeStyle: "short",
  });

  return (
    <section
      aria-label="Sinkronisasi Gmail"
      className="flex flex-col gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-container text-on-surface-variant">
            <Icon name="mail" size={20} />
          </span>
          <div className="min-w-0">
            <h2 className="text-body-md font-semibold text-on-surface">Impor dari Gmail</h2>
            <p className="break-words text-body-sm text-on-surface-variant">
              {connected
                ? `${emailAddress || "Gmail terhubung"} · Terakhir sync: ${lastSyncLabel || "Belum pernah"}`
                : demo ? "Demo tanpa email. Coba 7 kali dalam 1 menit." : "Gmail belum terhubung atau perlu dihubungkan ulang."}
            </p>
          </div>
        </div>
        {demo && (
          <Link className="text-body-sm underline" href="/settings/gmail">Pengaturan Gmail</Link>
        )}
        {connected || demo ? (
          <Button
            type="button"
            onClick={handleSync}
            disabled={isSyncing || Boolean(retry.label)}
            className="h-11"
            aria-label={retry.label || (demo ? "Simulasi sync" : "Sinkronkan email Gmail sekarang")}
          >
            <Icon name="sync" size={18} aria-hidden />
            {retry.label || (demo && !isSyncing ? "Simulasi sync" : isSyncing ? "Menyinkronkan..." : "Sync sekarang")}
          </Button>
        ) : (
          <Button asChild variant="outline" className="h-11">
            <Link href="/settings/gmail">Hubungkan Gmail</Link>
          </Button>
        )}
      </div>
      {error ? (
        <p role="alert" className="text-body-sm text-expense">{error}</p>
      ) : null}
    </section>
  );
}
