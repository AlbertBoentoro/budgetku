import { SplitDatePicker } from "./split-date-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatIdrCurrency as money } from "@/lib/idr-money";
import { formatTransactionAmountInput, parseTransactionAmountInput, transactionAmountInputFromValue } from "@/lib/transaction-amount-input";
import { manualBalance, maxParticipants, splitAmounts, type SplitBill } from "@/lib/transactions/split-bill";

export type SplitDraft = {
  mode: SplitBill["mode"];
  people: { id: string; name: string; raw: string; due?: string; rejected?: boolean }[];
};

export function newParticipant() {
  return { id: crypto.randomUUID(), name: "", raw: "" };
}

export function toBill(draft: SplitDraft): SplitBill {
  return {
    mode: draft.mode,
    people: draft.people.map(({ name, raw, due }) => ({
      due,
      name, amount: parseTransactionAmountInput(raw.replace(/,$/, "")) ?? 0,
    })),
  };
}

export function SplitFields({ draft, change, total, error, busy, minimum, commonDue }: {
  minimum: string;
  commonDue: string;
  draft: SplitDraft;
  change: (draft: SplitDraft) => void;
  total: number;
  error?: string;
  busy: boolean;
}) {
  const { mode, people } = draft;
  const bill = toBill(draft);
  const shares = splitAmounts(total, bill);
  const { personal, limits } = manualBalance(total, bill);
  const manual = mode === "manual";
  const mine = manual && total > 0 && personal >= 0 ? personal : shares?.[0];
  const full = manual && total > 0 && personal <= 0;
  function patch(index: number, field: "name" | "raw" | "due", value: string) {
    const person = people[index];
    let next = { ...person, [field]: value };
    if (field === "raw") {
      const parsed = parseTransactionAmountInput(value.replace(/,$/, "") || "0");
      const previous = bill.people[index].amount;
      // When the total was lowered, still allow edits that reduce the excess.
      if (parsed === null || (parsed > limits[index] && parsed >= previous)) {
        next = { ...person, rejected: true };
      } else {
        next.rejected = false;
      }
    }
    change({ mode, people: people.map((p, i) => i === index ? next : p) });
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
          : "Isi porsi teman saja. Porsi kamu otomatis dari sisa tagihan."}
      </p>
      <div aria-live="polite" className="flex flex-wrap justify-between gap-1 rounded-xl bg-surface-container p-3 font-semibold tabular-nums">
        <span>Peserta 1 (Kamu)</span>
        <span>{mine === undefined ? "—" : money(mine)}</span>
      </div>
      {manual && personal < 0 && <p role="alert" className="text-body-sm text-expense">
        Porsi teman melebihi total sebesar {money(-personal)}. Kurangi nominal atau ubah total patungan.
      </p>}
      {shares?.[0] === 0 && <p role="status" className="text-body-sm text-on-surface-variant">
        Talangan penuh. Seluruh tagihan jadi piutang dan anggaran kamu tetap.
      </p>}
      {people.map((person, i) => (
        <div key={person.id} className="grid min-w-0 gap-2 border-t border-border pt-2">
          <div className="flex items-center justify-between">
            <label htmlFor={person.id}>Peserta {i + 2}</label>
            {people.length > 1 && <Button type="button" variant="ghost" className="h-11 text-expense"
              aria-label={`Hapus peserta ${i + 2}`}
              onClick={() => change({ mode, people: people.filter(p => p.id !== person.id) })}>
              Hapus
            </Button>}
          </div>
          <Input id={person.id} className="h-11 min-w-0" required placeholder="Nama teman"
            maxLength={200} value={person.name} onChange={e => patch(i, "name", e.target.value)} />
          {mode === "manual" ? (
            <>
              <Input className="h-11 min-w-0 tabular-nums" required inputMode="decimal"
                aria-label={`Porsi peserta ${i + 2} (Rp)`} placeholder="Porsi peserta (Rp)"
                aria-describedby={`${person.id}-limit`}
                aria-invalid={person.rejected || bill.people[i].amount > limits[i]}
                value={person.raw}
                onChange={e => patch(i, "raw", formatTransactionAmountInput(e.target.value, person.raw))} />
              <div id={`${person.id}-limit`} className="flex flex-wrap items-center justify-between gap-x-2 text-body-sm">
                {person.rejected ? <span role="alert" className="text-expense">
                  Nominal ditolak. Masukkan hingga {money(limits[i])}.
                </span> : <span className="text-on-surface-variant">
                  {total > 0 ? `Maksimal ${money(limits[i])}` : "Isi total patungan dulu."}
                </span>}
                {person.rejected && bill.people[i].amount > 0 && bill.people[i].amount <= limits[i] &&
                  <Button type="button" variant="link" className="h-11 px-0"
                    onClick={() => patch(i, "raw", person.raw)}>Pakai {money(bill.people[i].amount)}</Button>}
                {limits[i] > 0 && bill.people[i].amount < limits[i] &&
                  <Button type="button" variant="link" className="h-11 px-0"
                    onClick={() => patch(i, "raw", transactionAmountInputFromValue(limits[i]))}>Pakai sisa</Button>}
              </div>
            </>
          ) : <p className="text-body-sm tabular-nums">Piutang {shares ? money(shares[i + 1]) : "—"}</p>}
          {(people.length > 1 || person.due) && <div className="grid gap-1">
            <label className="text-body-sm" htmlFor={person.id+"-due"}>Estimasi peserta {i+2}</label>
            <SplitDatePicker id={person.id+"-due"} value={person.due || commonDue} min={minimum}
              placeholder="Ikuti tanggal bersama" disabled={busy} onDateChange={v=>patch(i,"due",v)} />
            {person.due && <Button type="button" variant="link" className="h-11" onClick={()=>patch(i,"due","")}>Ikuti tanggal bersama</Button>}
          </div>}
        </div>
      ))}
      {people.length < maxParticipants && <Button type="button" className="h-11" variant="outline" disabled={full}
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
