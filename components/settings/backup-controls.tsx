"use client";
import { useRetryClock } from "@/components/shared/use-retry-clock";
import { useToast } from "@/components/shared/toast-provider";


import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { BACKUP_CREATED_EVENT } from "@/components/settings/backup-events";

// Manual backup controls remain available; the scheduled backup is deliberately
// invisible here but continues through the secured server-only cron endpoint.
export function BackupControls({ hasBackup }: { hasBackup: boolean }) {
  const [pending, setPending] = useState(false);
  const router = useRouter();
  const toast = useToast();
  const retry = useRetryClock();

  async function createBackup() {
    if (!retry.begin()) return;
    setPending(true);
    try {
      const response = await fetch("/api/settings/backup", { method: "POST" });
      const waitMessage = retry.fromResponse(response);
      if (waitMessage) {
        toast({ tone: "error", message: waitMessage });
        return;
      }
      if (!response.ok) {
        toast({ tone: "error", message: "Cadangan gagal dibuat. Coba lagi." });
        return;
      }
      const result: { message: string } = await response.json();
      toast({ tone: "success", message: result.message });
      window.dispatchEvent(new Event(BACKUP_CREATED_EVENT));
      router.refresh();
    } catch {
      toast({ tone: "error", message: "Cadangan gagal dibuat karena koneksi terputus." });
    } finally {
      retry.finish();
      setPending(false);
    }
  }

  return (
    <div aria-label="Cadangan manual"
      className="flex flex-col gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-4">
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="button" onClick={createBackup} disabled={pending || Boolean(retry.label)}
          className="h-11 w-full sm:flex-1">
          <Icon name="backup" size={19} />
          {retry.label || (pending ? "Membuat cadangan..." : "Cadangkan sekarang")}
        </Button>
        {hasBackup ? (
          <Button asChild variant="outline" className="h-11 w-full sm:flex-1">
            <a href="/api/settings/backup">
              <Icon name="download" size={19} />
              Unduh cadangan
            </a>
          </Button>
        ) : null}
      </div>
    </div>
  );
}
