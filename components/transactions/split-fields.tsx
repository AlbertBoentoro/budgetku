import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatIdrCurrency as money } from "@/lib/idr-money";
import { formatTransactionAmountInput, parseTransactionAmountInput } from "@/lib/transaction-amount-input";
import { maxParticipants, splitAmounts, type SplitBill } from "@/lib/transactions/split-bill";

export type SplitDraft = {
  mode: SplitBill["mode"];
  people: { id: string; name: string; raw: string }[];
};

export function newParticipant() {
  return { id: crypto.randomUUID(), name: "", raw: "" };
}

export function toBill(draft: SplitDraft): SplitBill {
  return {
    mode: draft.mode,
    people: draft.people.map(({ name, raw }) => ({
      name, amount: parseTransactionAmountInput(raw) ?? 0,
    })),
  };
}

export function SplitFields({ draft, change, total, error, busy }: {
  draft: SplitDraft;
  change: (draft: SplitDraft) => void;
  total: number;
  error?: string;
  busy: boolean;
}) {
  const { mode, people } = draft;
  const shares = splitAmounts(total, toBill(draft));
  function patch(index: number, field: "name" | "raw", value: string) {
    change({ mode, people: people.map((p, i) => i === index ? { ...p, [field]: value } : p) });
  }
  return (
    <fieldset disabled={busy} className="flex min-w-0 flex-col gap-3 p-4 text-body-md">
      <legend className="sr-only">Pembagian patungan</legend>
      <div className="grid grid-cols-2 gap-2">
        {(["equal", "manual"] as const).map(option => (
          <Button key={option} type="button" className="h-11" aria-pressed={mode === option}
            variant={mode === option ? "default" : "outline"}
            onClick={() => change({ ...draft, mode: option })}>
            {option === "equal" ? "Bagi rata" : "Manual"}
          </Button>
        ))}
      </div>
      <p className="text-body-sm text-on-surface-variant">
        {mode === "equal" ? "Kamu termasuk dalam pembagian. Sisa pembulatan dibagi mulai dari kamu."
          : "Isi porsi tiap teman. Sisanya jadi porsi kamu."}
      </p>
      <div aria-live="polite" className="flex flex-wrap justify-between gap-1 font-semibold tabular-nums">
        <span>Porsi kamu</span><span>{shares ? money(shares[0]) : "—"}</span>
      </div>
      {people.map((person, i) => (
        <div key={person.id} className="grid min-w-0 gap-2 border-t border-border pt-2">
          <div className="flex items-center justify-between">
            <label htmlFor={person.id}>Peserta {i + 1}</label>
            {people.length > 1 && <Button type="button" variant="ghost" className="h-11 text-expense"
              aria-label={`Hapus peserta ${i + 1}`}
              onClick={() => change({ mode, people: people.filter(p => p.id !== person.id) })}>
              Hapus
            </Button>}
          </div>
          <Input id={person.id} className="h-11 min-w-0" required placeholder="Nama peserta"
            maxLength={200} value={person.name} onChange={e => patch(i, "name", e.target.value)} />
          {mode === "manual" ? (
            <Input className="h-11 min-w-0 tabular-nums" required inputMode="decimal"
              aria-label={`Porsi peserta ${i + 1} (Rp)`} placeholder="Porsi peserta (Rp)"
              value={person.raw} onChange={e => patch(i, "raw", formatTransactionAmountInput(e.target.value, person.raw))} />
          ) : <p className="text-body-sm tabular-nums">Piutang {shares ? money(shares[i + 1]) : "—"}</p>}
        </div>
      ))}
      {people.length < maxParticipants && <Button type="button" className="h-11" variant="outline"
        onClick={() => change({ mode, people: [...people, newParticipant()] })}>
        Tambah peserta
      </Button>}
      {error && <p role="alert" className="text-body-sm text-expense">{error}</p>}
      {shares && <p className="text-body-sm text-on-surface-variant [overflow-wrap:anywhere]">
        Total piutang {money(Math.round((total - shares[0]) * 100) / 100)}. Saldo atau sisa limit berkurang {money(total)}.
      </p>}
    </fieldset>
  );
}
