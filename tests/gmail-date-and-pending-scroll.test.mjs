import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("iOS native date inputs cannot exceed the shared form or their field rows", () => {
  const form = read("components/finance/transaction-form.tsx");
  const row = read("components/transactions/transaction-field-row.tsx");

  assert.match(form, /<form[\s\S]*onSubmit=\{handleSubmit\}[\s\S]*className="flex w-full min-w-0 max-w-full/);
  assert.match(row, /"flex min-w-0 max-w-full flex-col gap-2 p-lg"/);
  assert.match(form, /min-w-0 max-w-full flex-col divide-y divide-border/);

  const dateField = read("components/transactions/transaction-date-field.tsx");
  for (const id of ["dateId", "debtDueId"]) {
    const start = form.indexOf(`id={${id}}`);
    assert.ok(start >= 0, `Date control ${id} must exist`);
    assert.match(form.slice(form.lastIndexOf("<", start), form.indexOf("/>", start)), /<TransactionDateField\b/);
  }
  // The date wrapper AND native input are bounded independently; iOS can
  // otherwise impose its own intrinsic input width on the surrounding card.
  assert.match(dateField, /relative box-border flex h-11 w-full min-w-0 max-w-full[^"]*overflow-hidden/);
  const nativeInput = dateField.match(/<input\b[\s\S]*?\/>/)?.[0];
  assert.ok(nativeInput, "Native date control must remain available");
  assert.match(nativeInput, /type="date"/);
  assert.match(nativeInput, /w-full min-w-0 max-w-full/);
  assert.match(nativeInput, /boxSizing: "border-box"/);
  const endStart = form.indexOf("id={endDateId}");
  assert.ok(endStart >= 0, "Recurring end date must remain available");
  const endTag = form.slice(endStart, form.indexOf("/>", endStart));
  assert.match(endTag, /type="date"/);
  assert.match(endTag, /w-full min-w-0 max-w-/);
});

test("Transaksi shows about three Gmail draft rows, scrolls the rest and keeps a visible full-list link", () => {
  const queue = read("components/transactions/gmail-pending-queue.tsx");
  const page = read("app/(app)/transactions/page.tsx");
  const inbox = read("app/(app)/transactions/gmail/page.tsx");

  assert.match(queue, /const hasScroll = showAllLink && total > 3/);
  assert.match(queue, /hasScroll &&\s*"max-h-\[24rem\] min-w-0 overflow-y-auto overscroll-contain/);
  assert.match(queue, /hasScroll && "min-h-32"/);
  assert.match(queue, /tabIndex=\{hasScroll \? 0 : undefined\}/);
  assert.match(queue, /data-pull-refresh-exclude=\{hasScroll \? true : undefined\}/);
  assert.match(queue, /Geser daftar untuk melihat/);
  const scrollHint = queue.match(/<p id="gmail-queue-scroll-hint"[\s\S]*?<\/p>/)?.[0];
  assert.ok(scrollHint, "Petunjuk swipe daftar Gmail harus tetap tampil");
  assert.doesNotMatch(scrollHint, /<Icon\b/, "Petunjuk swipe tidak boleh memiliki ikon dropdown di kiri");

  assert.match(queue, /Lihat semua \{total\} draft Gmail/);
  assert.ok(queue.indexOf("Lihat semua {total} draft Gmail") > queue.indexOf("</ul>"),
    "Full-list action must remain visible below the inner scroll viewport");
  assert.match(queue, /"arrow_forward"/);

  assert.match(page, /\.from\("email_imports"\)/);
  assert.match(page, /\.eq\("user_id", user\.id\)/);
  assert.match(page, /\.eq\("status", "pending"\)/);
  assert.match(page, /\.limit\(100\)/);
  assert.match(inbox, /\.limit\(100\)/);
  assert.match(inbox, /showAllLink=\{false\}/);
  assert.doesNotMatch(queue, /\.insert\(\)|importDraft\(/);
});

test("nested Gmail scrolling does not fire pull-to-refresh for the whole page", () => {
  const frame = read("components/layout/app-frame.tsx");
  const queue = read("components/transactions/gmail-pending-queue.tsx");
  assert.match(frame, /\[data-pull-refresh-exclude\]/);
  assert.match(queue, /data-pull-refresh-exclude/);
  assert.match(queue, /overscroll-contain/);
});

test("Gmail review retains the full Catat form, safe approval and responsive controls", () => {
  const review = read("components/finance/gmail-import-review.tsx");
  const actions = read("app/(app)/settings/gmail/actions.ts");
  assert.match(review, /<TransactionForm/);
  assert.match(review, /allowRecurring=\{false\}/);
  assert.match(review, /submitText="Terima dan catat transaksi"/);
  assert.match(actions, /\.rpc\("accept_gmail_import_atomic"/);
  const rpc = read("docs/sql/2026-12-gmail-import-atomic.sql");
  assert.match(rpc, /draft\.status IS DISTINCT FROM 'pending'/);
  assert.match(rpc, /WHERE id=p_import_id AND user_id=u FOR UPDATE/);
  assert.match(actions, /isValidTransactionIdrAmount\(input\.amount\)/);
});
