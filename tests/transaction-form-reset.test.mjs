import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const form = readFileSync(
  new URL("../components/finance/transaction-form.tsx", import.meta.url),
  "utf8",
);

const resetStart = form.indexOf("function resetAfterSuccessfulCreate()");
const submitStart = form.indexOf("function handleSubmit", resetStart);
const submitEnd = form.indexOf("const submitLabel", submitStart);

test("add another or reopening a completed create clears all fields to safe defaults", () => {
  assert.ok(resetStart >= 0 && submitStart > resetStart);
  const reset = form.slice(resetStart, submitStart);
  const expected = [
    'setTransactionType("expense")',
    'setAmountInput("0")',
    'setAccountId(accounts[0]?.id ?? "")',
    'setCategoryId("")',
    'setDestinationAccountId("")',
    'setTransactionAt(jakartaDate(new Date()))',
    'setDescription("")',
    'setMerchant("")',
    'setRecurring(false)',
    'setFrequency("monthly")',
    'setIndefinite(true)',
    'setEndDate("")',
    "recurringRequestId.current = null",
    'setShowCategoryCreator(false)',
    'setNewCategoryName("")',
    'setCategoryCreateError(null)',
    "setFieldErrors({})",
    "setFormError(null)",
  ];
  for (const item of expected) {
    assert.ok(reset.includes(item), `After-success reset missing ${item}`);
  }
});

test("finished save navigates with intact inputs; only add-another resets immediately", () => {
  assert.ok(submitStart > 0 && submitEnd > submitStart);
  const submit = form.slice(submitStart, submitEnd);
  assert.match(submit, /if \(result\.ok\)/);
  assert.match(submit, /if \(addAnother && !onSuccess\)\s*\{\s*resetAfterSuccessfulCreate\(\)/);
  const exit = submit.slice(submit.indexOf("savedForExit.current = true;"), submit.indexOf("if (result.fieldErrors)"));
  assert.doesNotMatch(exit, /resetAfterSuccessfulCreate/);
  assert.match(exit, /toast\(\{ tone: "success", message, afterRoute: "\/transactions" \}\)/);
  assert.match(exit, /router\.replace\("\/transactions"\)/);
  assert.match(submit, /if \(busy \|\| savedForExit\.current\) return/);
  assert.match(form, /useLayoutEffect\(\(\) => \{ resetOnReopen\(\); \}, \[\]\)/);
  assert.match(form, /if \(mode === "create" && !initialValues\) resetAfterSuccessfulCreate\(\)/);
  const failures = submit.slice(submit.indexOf("if (result.fieldErrors)"));
  assert.doesNotMatch(failures, /resetAfterSuccessfulCreate/);
  assert.match(failures, /setFieldErrors\(result.fieldErrors as FieldErrors\)/);
  assert.match(failures, /setFormError\(result.message\)/);
});

test("edit mode continues to initialize from existing transaction values", () => {
  assert.match(form, /initialValues\.amount/);
  assert.match(form, /initialValues\?\.account_id/);
  assert.match(form, /initialValues\?\.category_id/);
  assert.match(form, /initialValues\?\.description/);
  assert.match(form, /initialValues\?\.merchant/);
  assert.match(form, /toDateInputValue\(initialValues\?\.transaction_at\)/);
  assert.match(form, /initialValues\?\.destination_account_id/);
  assert.match(form, /initialValues && isTransactionType\(initialValues\.transaction_type\)/);
});

test("reset retains newly-created categories in options without selecting one", () => {
  const reset = form.slice(resetStart, submitStart);
  // Creating a category persists to Supabase: don't erase the local option,
  // otherwise router cache could temporarily hide the new category.
  assert.doesNotMatch(reset, /setCreatedCategories\(\[\]\)/);
  assert.match(reset, /setCategoryId\(""/);
});
