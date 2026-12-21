import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const transaction = read("components/finance/transaction-form.tsx");
const account = read("components/finance/account-form.tsx");
const actions = read("app/(app)/accounts/actions.ts");
const page = read("app/(app)/transactions/new/page.tsx");

test("manual Catat accepts inline account creation even with no existing accounts", () => {
  assert.match(page, /<TransactionForm[\s\S]*?allowAccountCreation/);
  assert.doesNotMatch(page, /NoAccountsState|accounts\.length === 0/);
  assert.match(transaction, /allowAccountCreation = false/);
  assert.match(transaction, /openSelectionScreen\("account-source"\)/);
  assert.match(transaction, /openSelectionScreen\("account-destination"\)/);
});

test("inline creation uses the authenticated account action and returns the persisted row", () => {
  const create = actions.slice(actions.indexOf("export async function createAccount"), actions.indexOf("export async function updateAccount"));
  assert.match(create, /user_id: user\.id/);
  assert.match(create, /\.select\("\*"\)\.single\(\)/);
  assert.match(create, /return \{ ok: true, account \}/);
  assert.match(transaction, /<AccountForm mode="create" action=\{createAccount\}/);
});

test("embedded account form returns before routing; cancel only closes the picker", () => {
  assert.match(account, /if \(onCreated && result\.account\) \{\s*onCreated\(result\.account\);\s*return;\s*\}\s*router\.push/);
  assert.match(account, /onClick=\{onCancel\} disabled=\{isPending\}/);
  assert.match(transaction, /onCancel=\{closeSelectionScreen\}/);
  assert.match(transaction, /inert=\{activeScreen !== null\}/);
});

test("new account stays available, is selected on the correct side, and preserves other fields", () => {
  const handler = transaction.slice(transaction.indexOf("function handleCreatedAccount"), transaction.indexOf("function validateClient"));
  assert.match(handler, /setCreatedAccounts/);
  assert.match(handler, /activeScreenRef\.current !== screen \|\| accountCreateAttempt\.current !== attempt/);
  assert.match(handler, /if \(screen === "account-destination"\) \{[\s\S]*?setDestinationAccountId\(account\.id\)/);
  assert.match(handler, /else \{\s*handleAccountChange\(account\.id\)/);
  assert.match(handler, /closeSelectionScreen\(\)/);
  assert.doesNotMatch(handler, /resetAfterSuccessfulCreate|router\.|setAmountInput|setCategoryId|setTransactionAt|setDescription|setMerchant/);
  assert.match(transaction, /pickerAccounts\.filter\(\(a\) => a\.id !== accountId\)/);
  assert.match(transaction, /pickerAccounts\.filter\(\(a\) => a\.id !== destinationAccountId\)/);
});
