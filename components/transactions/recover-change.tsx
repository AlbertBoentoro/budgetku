"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/shared/toast-provider";
import { Button } from "@/components/ui/button";

export function RecoverChange({ grouped, recover }: {
  grouped: boolean;
  recover: () => Promise<string | null>;
}) {
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const toast = useToast();
  if (!confirm) return <Button variant="outline" onClick={() => setConfirm(true)}>
    {grouped ? "Pulihkan patungan" : "Urungkan edit"}
  </Button>;
  return <div className="space-y-2">
    <p>{grouped ? "Pulihkan seluruh patungan beserta piutangnya?" : "Kembalikan semua detail ke versi sebelumnya?"} Saldo dan anggaran akan dihitung ulang.</p>
    <div className="flex flex-wrap gap-2">
      <Button disabled={pending} onClick={() => start(async () => {
        try {
          const message = await recover();
          if (message) toast({ tone: "error", message });
          else toast({ tone: "success", message: grouped ? "Patungan dipulihkan." : "Edit diurungkan." });
        } catch {
          toast({ tone: "error", message: "Hasil belum diketahui. Periksa transaksi sebelum mencoba lagi." });
        } finally {
          setConfirm(false);
          router.refresh();
        }
      })}>{pending ? "Memproses…" : "Ya, pulihkan"}</Button>
      <Button disabled={pending} variant="outline" onClick={() => setConfirm(false)}>Batal</Button>
    </div>
  </div>;
}
