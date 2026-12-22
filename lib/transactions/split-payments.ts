export function paymentProgress(amount: number, payments: readonly {amount:number;transaction_at:string}[]) {
  const paid = payments.reduce((sum, row) => sum + Math.round(Number(row.amount)*100), 0);
  const remaining = Math.round(amount*100) - paid;
  if (remaining < 0) throw Error("Jumlah pelunasan melebihi piutang.");
  return {
    paid: paid/100, remaining: remaining/100, settled: remaining===0,
    paymentDate: payments.map(row=>row.transaction_at.slice(0,10)).sort().at(-1) ?? null,
  };
}
