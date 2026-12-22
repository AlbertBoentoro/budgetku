/**
 * Smart Restore (selective, non-destructive) planner.
 * Only *missing* manual transactions with surviving references are eligible.
 * Never interpret a missing row as "accidentally deleted"; the user decides.
 */
const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isUUID = (v) => typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);


// Smart Restore must accept the same two sen digits as transaction forms.
const isRestoreAmount = (value) => {
  const amount = Number(value);
  const cents = amount * 100;
  return Number.isFinite(amount) && amount > 0 && amount <= 1000000000000 &&
    (Number.isSafeInteger(amount) ||
      (Number.isSafeInteger(Math.round(cents)) &&
        Math.abs(cents - Math.round(cents)) < 0.000001));
};

export function createSmartRestorePlan({ incoming, current, userId }) {
  if (!isUUID(userId) || !isRecord(incoming?.data) || !isRecord(current?.data)) {
    throw new Error("Invalid backup or current ledger");
  }
  if (incoming.format !== "budgetku-backup" || incoming.version !== 1) {
    throw new Error("Unsupported backup format");
  }
  const required = ["transactions", "accounts", "categories"];
  for (const key of required) {
    if (!Array.isArray(incoming.data[key]) || !Array.isArray(current.data[key])) {
      throw new Error("Missing backup/current data: " + key);
    }
  }

  const currentTransactions = new Map();
  for (const row of current.data.transactions) {
    if (!isRecord(row) || !isUUID(row.id) || row.user_id !== userId ||
        currentTransactions.has(row.id)) {
      throw new Error("Invalid current transaction ownership or duplicate");
    }
    currentTransactions.set(row.id, row);
  }
  const accounts = new Map();
  for (const row of current.data.accounts) {
    if (!isRecord(row) || !isUUID(row.id) || row.user_id !== userId ||
        accounts.has(row.id)) throw new Error("Invalid current account data");
    accounts.set(row.id, row);
  }
  const categories = new Map();
  for (const row of current.data.categories) {
    if (!isRecord(row) || !isUUID(row.id) || categories.has(row.id) ||
        (row.user_id !== userId && !(row.user_id === null && row.is_system === true))) {
      throw new Error("Invalid current category data");
    }
    categories.set(row.id, row);
  }

  const isDebtOpen = row => ["debt","receivable"].includes(row.transaction_type);
  const isDebtPayment = row => ["debt_payment","receivable_payment"].includes(row.transaction_type);
  const savedPayments = new Map(incoming.data.transactions.filter(row=>row?.debt_origin_id).map(row=>[row.debt_origin_id,row]));
  const livePayments = new Map(current.data.transactions.filter(row=>row?.debt_origin_id).map(row=>[row.debt_origin_id,row]));
  const seen = new Set();
  const candidates = [];
  let alreadyPresent = 0;
  if (incoming.data.transactions.length > 20000) throw new Error("Backup has too many transactions");
  for (const row of incoming.data.transactions) {
    if (!isRecord(row) || !isUUID(row.id) || row.user_id !== userId || seen.has(row.id)) {
      throw new Error("Invalid backup transaction ownership or duplicate");
    }
    seen.add(row.id);
    if (currentTransactions.has(row.id)) {
      alreadyPresent++;
      continue;
    }
    const source = accounts.get(row.account_id);
    const destination = row.destination_account_id
      ? accounts.get(row.destination_account_id) : null;
    const category = row.category_id ? categories.get(row.category_id) : null;
    let reason = null;
    if (row.split_id) {
      reason = "Transaksi patungan tidak bisa dipulihkan satu per satu.";
    } else if (row.source !== "manual" || row.source_reference != null) {
      reason = "Jenis transaksi ini belum didukung untuk pemulihan satuan.";
    } else if (row.currency !== "IDR" || !isRestoreAmount(row.amount) ||
      typeof row.transaction_at !== "string" || !Number.isFinite(Date.parse(row.transaction_at))) {
      reason = "Nilai atau tanggal transaksi tidak valid.";
    } else if (!source || source.is_archived || source.currency !== "IDR") {
      reason = "Rekening sumber sudah tidak tersedia.";
    } else if (row.transaction_type === "transfer") {
      if (!destination || destination.is_archived || destination.currency !== "IDR" ||
          row.destination_account_id === row.account_id || row.category_id) {
        reason = "Rekening tujuan transfer tidak tersedia.";
      }
    } else if (isDebtOpen(row)) {
      if (row.category_id || row.destination_account_id || row.debt_origin_id || typeof row.debt_due_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.debt_due_date) || row.debt_due_date < row.transaction_at.slice(0,10) || !row.merchant?.trim()) {
        reason = "Data utang/piutang tidak valid.";
      } else if (savedPayments.has(row.id) && !currentTransactions.has(savedPayments.get(row.id).id)) {
        reason = "Utang/piutang yang sudah lunas harus dipulihkan bersama pelunasannya; pemulihan pasangan belum tersedia.";
      }
    } else if (isDebtPayment(row)) {
      const origin=currentTransactions.get(row.debt_origin_id);
      if (!origin || !isDebtOpen(origin) || row.transaction_type!==origin.transaction_type+"_payment" || Number(row.amount)!==Number(origin.amount) || row.transaction_at.slice(0,10)<origin.transaction_at.slice(0,10) || row.category_id || row.destination_account_id || row.debt_due_date || livePayments.has(row.debt_origin_id)) {
        reason = "Transaksi asal tidak tersedia, tidak cocok, atau sudah dilunasi.";
      }
    } else if (!["income", "expense"].includes(row.transaction_type)) {
      reason = "Jenis transaksi tidak dikenali.";
    } else if (row.destination_account_id || !category || category.is_archived ||
      category.category_type !== row.transaction_type) {
      reason = "Kategori transaksi sudah tidak tersedia atau tidak cocok.";
    }
    candidates.push({
      id: row.id,
      amount: Number(row.amount),
      transactionType: row.transaction_type,
      transactionAt: row.transaction_at,
      merchant: typeof row.merchant === "string" ? row.merchant : null,
      description: typeof row.description === "string" ? row.description : null,
      accountId: row.account_id,
      accountName: source?.name ?? "Rekening tidak tersedia",
      destinationAccountId: row.destination_account_id ?? null,
      destinationAccountName: destination?.name ?? null,
      categoryName: category?.name ?? null,
      eligible: reason === null,
      reason,
    });
  }
  if (candidates.length > 500) throw new Error("Too many missing transactions to preview at once");
  return {
    candidates,
    alreadyPresent,
    eligibleCount: candidates.filter((row) => row.eligible).length,
    blockedCount: candidates.filter((row) => !row.eligible).length,
    defaultSelectedIds: [],
  };
}

export function selectedRestoreImpact(candidates, ids) {
  if (!Array.isArray(ids) || ids.length > 50 || new Set(ids).size !== ids.length) {
    throw new Error("Invalid selection");
  }
  const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  const accounts = new Map();
  for (const id of ids) {
    const row = byId.get(id);
    if (!row?.eligible) throw new Error("Selected transaction cannot be restored");
    const amount = row.amount;
    const change = (accountId, name, delta) => {
      const previous = accounts.get(accountId) ?? { accountId, name, delta: 0 };
      previous.delta = Math.round((previous.delta + delta) * 100) / 100;
      // At most 50 selected rows, each bounded above. Preserve exact sen
      // totals and reject any numerically unsafe accumulation.
      if (!Number.isFinite(previous.delta) ||
          !Number.isSafeInteger(Math.round(previous.delta * 100))) {
        throw new Error("Invalid total");
      }
      accounts.set(accountId, previous);
    };
    if (["income","debt","receivable_payment"].includes(row.transactionType)) change(row.accountId, row.accountName, amount);
    else if (["expense","receivable","debt_payment"].includes(row.transactionType)) change(row.accountId, row.accountName, -amount);
    else if (row.transactionType === "transfer") {
      change(row.accountId, row.accountName, -amount);
      change(row.destinationAccountId, row.destinationAccountName, amount);
    }
  }
  return { count: ids.length, accountChanges: [...accounts.values()] };
}
