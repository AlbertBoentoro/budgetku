"use client";

import { useToast } from "@/components/shared/toast-provider";

import { useTransition } from "react";
import Link from "next/link";

import {
  ignoreImport,
  type ActionResult,
} from "@/app/(app)/settings/gmail/actions";
import { AmountText } from "@/components/finance/amount-text";
import { GrabGmailSummary } from "@/components/finance/grab-gmail-summary";
import { BcaGmailSummary } from "@/components/finance/bca-gmail-summary";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { getTransactionDisplayLabel } from "@/lib/transactions/display-label";
import type { GmailParsedPreview } from "@/lib/gmail/preview";
import { formatGmailDate } from "@/lib/gmail/date-format";

// One row's stored email metadata and safely parsed preview.
export interface GmailDraftView {
  id: string;
  subject: string | null;
  sender: string | null;
  receivedAt: string | null;
  status: "needs_review" | "failed";
  failureReason: string | null;
  preview: GmailParsedPreview | null;
}

interface GmailDraftRowProps {
  draft: GmailDraftView;
  onError: (message: string) => void;
}

// Absolute received date (date only). No time-ago to avoid server/client drift.
function formatReceived(iso: string | null): string {
  return formatGmailDate(iso, { dateStyle: "medium" });
}

function previewIsBcaStructured(preview: GmailParsedPreview | null): boolean {
  return preview?.source === "bca";
}

// Trim a raw "From" header to a readable label. Prefers the display name,
// falls back to the bare address.
function formatSender(sender: string | null): string {
  if (!sender) return "Pengirim tidak diketahui";
  const angle = sender.match(/^\s*"?([^"<]+?)"?\s*</);
  if (angle && angle[1].trim()) return angle[1].trim();
  return sender.trim();
}

function formatDirection(direction: GmailParsedPreview["direction"]): string {
  if (direction === "income") return "Pemasukan";
  if (direction === "expense") return "Pengeluaran";
  return "Jenis belum terbaca";
}

/**
 * One draft row in "Perlu ditinjau". Shows stored email metadata and parser
 * results. A needs_review row offers "Tinjau" and "Abaikan"; a failed row can
 * be ignored and explains which details could not be read.
 */
export function GmailDraftRow({ draft, onError }: GmailDraftRowProps) {
  const [isPending, startTransition] = useTransition();
  const toast = useToast();

  const received = formatReceived(draft.receivedAt);
  const bcaStructured = previewIsBcaStructured(draft.preview);
  const grabStructured = draft.preview?.source === "grab";
  const senderLabel = formatSender(draft.sender);
  const isFailed = draft.status === "failed";
  const preview = draft.preview;
  const merchantLabel = preview
    ? getTransactionDisplayLabel(
        {
          merchant: preview.merchant,
          description: preview.description,
        },
        null,
        "Merchant belum terdeteksi",
      )
    : "";

  function handleIgnore() {
    startTransition(async () => {
      onError("");
      const result: ActionResult = await ignoreImport(draft.id).catch(() => ({ ok: false as const, message: "Hasil tindakan belum dapat dipastikan. Muat ulang sebelum mencoba lagi." }));
      if (!result.ok) { onError(result.message); toast({ tone: "error", message: result.message }); }
      else toast({ tone: "success", message: "Draft Gmail berhasil diabaikan." });
    });
  }

  return (
    <li className="flex flex-col gap-3 px-4 py-3">
      {!bcaStructured && !grabStructured ? <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-container text-on-surface-variant">
          <Icon name={isFailed ? "error" : "mail"} size={20} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="break-words text-body-md text-on-surface">
            {draft.subject?.trim() || "(Tanpa subjek)"}
          </span>
          <span className="break-words text-body-sm text-on-surface-variant">
            {senderLabel}
            {received ? ` \u00b7 ${received}` : ""}
          </span>
        </div>
      </div> : null}

      {preview ? (
        <div className={bcaStructured || grabStructured
          ? "flex min-w-0 flex-col gap-2"
          : "ml-0 flex flex-col gap-2 rounded-lg bg-surface-container-low p-3 sm:ml-[52px]"}>
          {grabStructured ? (
            <GrabGmailSummary preview={preview} receivedAt={draft.receivedAt} />
          ) : bcaStructured ? (
            <BcaGmailSummary preview={preview} receivedAt={draft.receivedAt} />
          ) : (
          <>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-label-xs text-on-surface-variant">Nominal</p>
              {preview.amount !== null ? (
                <AmountText
                  value={preview.amount}
                  tone={
                    preview.direction === "income"
                      ? "income"
                      : preview.direction === "expense"
                        ? "expense"
                        : "default"
                  }
                  size="lg"
                />
              ) : (
                <p className="text-body-md text-on-surface-variant">
                  Nominal belum terbaca
                </p>
              )}
            </div>
            <span className="shrink-0 rounded-full bg-surface-container px-2.5 py-1 text-label-xs text-on-surface-variant">
              {formatDirection(preview.direction)}
            </span>
          </div>
          <div className="min-w-0">
            <p className="text-label-xs text-on-surface-variant">
              Ringkasan transaksi
            </p>
            <p className="break-words text-body-sm text-on-surface">
              {merchantLabel}
            </p>
          </div>
          </>
          )}
          {preview.confidence === "low" ? (
            <p className="text-body-sm text-on-surface-variant">
              Periksa kembali hasil deteksi sebelum menyimpan.
            </p>
          ) : null}
          {isFailed ? (
            <p className="text-body-sm text-on-surface-variant">
              {draft.failureReason ?? "Detail transaksi belum bisa dibaca."}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="ml-0 break-words text-body-sm text-on-surface-variant sm:ml-[52px]">
          Detail transaksi belum dimuat. Tekan Sync sekarang untuk melengkapi
          daftar.
        </p>
      )}

      <div className="flex items-center gap-2 pl-0 sm:pl-[52px]">
        {!isFailed ? (
          <Button asChild size="sm" className="h-11">
            <Link href={`/transactions/gmail/${encodeURIComponent(draft.id)}`}>
              Terima
            </Link>
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-11 text-on-surface-variant"
          onClick={handleIgnore}
          disabled={isPending}
        >
          {isPending ? "Memproses..." : "Abaikan"}
        </Button>
      </div>
    </li>
  );
}