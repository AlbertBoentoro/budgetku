import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isValidTransactionDate } from "../lib/transaction-date-navigation.ts";
import { jakartaDate } from "../lib/transactions/debt-lifecycle.ts";
const read = path => readFileSync(new URL("../"+path,import.meta.url),"utf8");
test("date is required and must be a real calendar date",()=>{
 for(const value of ["","2026-02-30","2026-13-01","invalid"]) assert.equal(isValidTransactionDate(value),false);
 for(const value of ["2026-12-13","2024-02-29"]) assert.equal(isValidTransactionDate(value),true);
 const form=read("components/finance/transaction-form.tsx");
 assert.match(form,/if \(!value\) return ""/);
 assert.match(form,/if \(!isValidTransactionDate\(transactionAt\)\)/);
 assert.match(form,/errors\.transaction_at =/);
 assert.match(form,/setTransactionAt\(jakartaDate\(new Date\(\)\)\)/);
 assert.match(form,/id=\{dateId\}[\s\S]*?required/);
});
test("transfer destination uses same scrollable account chips, never the source account",()=>{
 const form=read("components/finance/transaction-form.tsx");
 const destination=form.slice(form.indexOf('label="Rekening tujuan"'),form.indexOf('label="Kategori"'));
 assert.match(destination,/role="group"/);
 assert.match(destination,/destinationOptions\.map/);
 assert.match(destination,/aria-pressed=\{selected\}/);
 assert.match(destination,/rounded-full border/);
 assert.doesNotMatch(destination,/<TransactionSelect|<option/);
 assert.match(form,/pickerAccounts\.filter\(\(a\) => a\.id !== accountId\)/);
 assert.match(form,/if \(nextAccountId === destinationAccountId\) \{\s*setDestinationAccountId\(""\)/);
});
test("debt settlement and reschedule both require an explicit date",()=>{
 const form=read("components/transactions/debt-actions.tsx");
 assert.match(form,/\[date,setDate\]=useState\(""\)/);
 assert.match(form,/setDecision\(next\);setDate\(""\)/);
 assert.match(form,/type="date" required/);
 assert.match(form,/disabled=\{pending\|\|!date/);
});


test("transfer account choices are mutually exclusive in both directions",()=>{
 const form=read("components/finance/transaction-form.tsx");
 assert.match(form,/isTransfer \? pickerAccounts\.filter\(\(a\) => a\.id !== destinationAccountId\) : pickerAccounts/);
 assert.match(form,/sourceOptions\.map\(\(account\)/);
 assert.match(form,/pickerAccounts\.filter\(\(a\) => a\.id !== accountId\)/);
 assert.match(form,/\[pickerAccounts, isTransfer, destinationAccountId\]/);
});


test("manual transaction and estimated dates remain independently required with actual native submit values",()=>{
 const form=read("components/finance/transaction-form.tsx");
 const field=read("components/transactions/transaction-date-field.tsx");
 assert.match(form,/name="transaction_at"/);
 assert.match(form,/name="debt_due_date"/);
 assert.match(form,/data\.get\("transaction_at"\)/);
 assert.match(form,/data\.get\("debt_due_date"\)/);
 assert.match(form,/validateClient\(actualDate, actualDueDate\)/);
 assert.match(form,/!isValidTransactionDate\(debtDueDate\)/);
 assert.match(form,/placeholder="Pilih tanggal"/);
 assert.match(form,/placeholder="Pilih tanggal estimasi"/);
 assert.match(field,/type="date"/);
 assert.match(field,/onInput=\{sync\}/);
 assert.match(field,/onChange=\{sync\}/);
 assert.match(field,/h-11 w-full min-w-0 max-w-full/);
 assert.match(field,/absolute inset-0/);
 assert.match(field,/\{valid \? formatter\.format/);
});


test("transaction date restores the centered borderless navigator while estimated dates keep the boxed field",()=>{
 const form=read("components/finance/transaction-form.tsx");
 const field=read("components/transactions/transaction-date-field.tsx");
 const transaction=form.match(/<TransactionDateField\s+id=\{dateId\}[\s\S]*?\/>/)?.[0] ?? "";
 const estimated=form.match(/<TransactionDateField\s+id=\{debtDueId\}[\s\S]*?\/>/)?.[0] ?? "";
 assert.match(transaction,/variant="navigator"/);
 assert.match(transaction,/name="transaction_at"/);
 assert.match(transaction,/required/);
 assert.match(transaction,/placeholder="Pilih tanggal"/);
 assert.match(estimated,/name="debt_due_date"/);
 assert.doesNotMatch(estimated,/variant="navigator"/);
 assert.match(field,/variant = "field"/);
 assert.match(field,/variant === "navigator" && "h-10 rounded-none border-0 px-1 text-body-md font-semibold shadow-none/);
 assert.match(field,/variant === "navigator" && "text-center"/);
 assert.match(field,/variant === "field" && <Icon name="calendar_month"/);
 assert.match(form,/validateClient\(actualDate, actualDueDate\)/);
});

test("transaction date label has no asterisk but the picker remains required",()=>{
 const form=read("components/finance/transaction-form.tsx");
 assert.doesNotMatch(form,/Tanggal transaksi \*/);
 assert.match(form,/<TransactionDateField\s+id=\{dateId\}[\s\S]*?required/);
 assert.match(form,/if \(!isValidTransactionDate\(transactionAt\)\)/);
});


test("new manual transactions default to today's Jakarta date without changing draft or estimated dates",()=>{
 const form=read("components/finance/transaction-form.tsx");
 const page=read("app/(app)/transactions/new/page.tsx");
 assert.equal(jakartaDate(new Date("2026-12-13T16:59:59Z")),"2026-12-13");
 assert.equal(jakartaDate(new Date("2026-12-13T17:00:00Z")),"2026-12-14");
 assert.match(page,/defaultTransactionDate=\{jakartaDate\(new Date\(\)\)\}/);
 assert.match(form,/mode === "create" && !initialValues\s*\? toDateInputValue\(defaultTransactionDate\)\s*:\s*toDateInputValue\(initialValues\?\.transaction_at\)/);
 assert.match(form,/\[debtDueDate,setDebtDueDate\] = useState\(groupEdit\?\.due \?\? ""\)/);
 assert.match(form,/setDebtDueDate\(""\)/);
 assert.match(form,/if \(mode === "create" && !initialValues && !transactionAt\)/);
});
test("borderless date navigator does not display a rectangular focus ring on tap",()=>{
 const field=read("components/transactions/transaction-date-field.tsx");
 assert.match(field,/variant === "field" && "focus-within:ring-1 focus-within:ring-ring"/);
 const navigator=field.match(/variant === "navigator" && "(h-10[^"]+)"/)?.[1]??"";
 assert.match(navigator,/border-0/);
 assert.doesNotMatch(navigator,/ring-1|ring-2|outline-1|outline-2/);
 assert.match(navigator,/has-\[:focus-visible\]:underline/);
 assert.match(field,/opacity-0 border-0 bg-transparent/);
 assert.match(field,/focus-visible:outline-none focus-visible:ring-0/);
 assert.match(field,/WebkitTapHighlightColor: "transparent"/);
});
