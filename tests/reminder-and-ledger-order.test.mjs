import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { compareLedgerRows } from "../lib/transactions/ledger-order.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const tx = (id, day, created_at) => ({ id, transaction_at: day, created_at });
const adjustment = (id, timestamp) => ({ id, transaction_at: timestamp });

test("a later manual transaction appears above an earlier balance adjustment", () => {
  const rows = [
    tx("before", "2026-11-25", "2026-11-25T01:00:00Z"),
    tx("after", "2026-11-25", "2026-11-25T09:00:00Z"),
    adjustment("adjustment", "2026-11-25T05:00:00Z"),
  ];
  assert.deepEqual(rows.sort(compareLedgerRows).map(r => r.id), ["after", "adjustment", "before"]);
});

test("transaction date still wins across different days even for backdated entries", () => {
  const rows = [
    tx("backdated", "2026-11-24", "2026-11-26T07:00:00Z"),
    adjustment("adjustment", "2026-11-25T05:00:00Z"),
    tx("next-day", "2026-11-26", "2026-11-26T01:00:00Z"),
  ];
  assert.deepEqual(rows.sort(compareLedgerRows).map(r => r.id), ["next-day", "adjustment", "backdated"]);
});

test("equal recording times have a deterministic order", () => {
  const rows = [tx("a", "2026-11-25", "2026-11-25T05:00:00Z"), adjustment("b", "2026-11-25T05:00:00Z")];
  assert.deepEqual(rows.sort(compareLedgerRows).map(r => r.id), ["b", "a"]);
});

test("ledger uses the tested comparator", () => {
  assert.match(read("app/(app)/transactions/page.tsx"), /\.sort\(compareLedgerRows\)/);
});

test("reminder form retains controlled state and submits explicit on or off", () => {
  const form = read("components/settings/preferences-form.tsx");
  assert.match(form, /useState\(dailyReminderEnabled\)/);
  assert.match(form, /checked=\{reminderEnabled\}/);
  assert.match(form, /onCheckedChange=/);
  assert.match(form, /name="dailyReminderEnabled" value=\{reminderEnabled \? "on" : "off"\}/);
  assert.doesNotMatch(form, /defaultChecked=/);
  assert.match(form, /event\.preventDefault\(\)/);
  assert.match(form, /startTransition\(\(\) => action\(data\)\)/);
  const action = read("app/(app)/settings/actions.ts");
  assert.match(action, /reminderValue !== "on" && reminderValue !== "off"/);
  assert.match(action, /\.select\("daily_reminder_enabled"\)\.single\(\)/);
  assert.match(action, /saved\?\.daily_reminder_enabled !== reminderEnabled/);
});


test("only the dedicated staging preview can save a reminder without push configuration", () => {
  const page = read("app/(app)/settings/page.tsx");
  const action = read("app/(app)/settings/actions.ts");
  const form = read("components/settings/preferences-form.tsx");
  const gate = /process\.env\.VERCEL_ENV === "preview" && isStagingEmailLoginAllowed\(\)/;
  assert.match(page, gate);
  assert.match(action, gate);
  assert.match(action, /if \(reminderEnabled && !reminderConfigured && !stagingPreferenceTest\)/);
  assert.match(form, /!reminderConfigured && !reminderEnabled && !savedReminderEnabled && !stagingPreferenceTest/);
  assert.match(action, /pengiriman notifikasi belum aktif/);
  assert.match(form, /notifikasi belum dikirim/);
});


test("save is enabled only for unsaved reminder changes and pending submissions cannot repeat", () => {
  const form = read("components/settings/preferences-form.tsx");
  const action = read("app/(app)/settings/actions.ts");
  assert.match(form, /state\.savedReminderEnabled \?\? dailyReminderEnabled/);
  assert.match(form, /hasChanges = reminderEnabled !== savedReminderEnabled/);
  assert.match(form, /saveDisabled = pending \|\| !hasChanges \|\| devicePending \|\| checking/);
  assert.match(form, /disabled=\{saveDisabled\}/);
  assert.match(form, /if \(saveDisabled\) return;/);
  assert.match(form, /disabled:bg-surface-container-high/);
  assert.match(action, /savedReminderEnabled: saved\.daily_reminder_enabled/);
});

test("daily reminders default to on only for missing preferences", () => {
  assert.match(read("app/(app)/settings/page.tsx"), /settings\?\.daily_reminder_enabled \?\? true/);
  const sql = read("docs/sql/2026-12-default-daily-reminder.sql");
  assert.match(sql, /alter column daily_reminder_enabled set default true/i);
  assert.doesNotMatch(sql, /update\s+public\.user_settings/i);
  const push = read("app/api/settings/push/route.ts");
  assert.match(push, /user_id: user\.id, daily_reminder_enabled: true/);
  assert.match(push, /onConflict: "user_id", ignoreDuplicates: true/);
  assert.match(push, /Notification|notifikasi/i);
  const device = read("components/settings/push-setup.tsx");
  assert.match(device, /Notification\.requestPermission\(\)/);
});

test("one reminder card requests device permission from checkbox and supports default-on activation",()=>{
  const page=read("app/(app)/settings/page.tsx");
  const form=read("components/settings/preferences-form.tsx");
  const push=read("components/settings/push-setup.tsx");
  assert.match(page,/id="settings-reminder"/);
  assert.doesNotMatch(page,/<PushSetup|settings-notifications|>\s*Preferensi\s*</);
  assert.match(form,/onCheckedChange=\{\(checked\) => changeReminder\(checked === true\)\}/);
  assert.match(form,/void enableDevice\(\)/);
  assert.match(form,/await requestDeviceReminder\(reminderConfigured\)/);
  assert.match(form,/result\.enabled\|\|\(stagingPreferenceTest&&result\.permissionGranted\)/);
  assert.match(form,/reminderEnabled && reminderConfigured && !deviceEnabled/);
  assert.doesNotMatch(form,/Izinkan notifikasi|onClick=.*enableDevice/);
  assert.match(form,/Hapus centang lalu centang kembali/);
  assert.match(push,/await Notification\.requestPermission\(\)/);
  assert.match(push,/if\(permission!=="granted"\)return/);
  assert.match(push,/method:"POST"/);
  assert.doesNotMatch(push,/useEffect/);
});
test("income date uses a native modal bottom sheet with all 31 days and explicit save",()=>{
 const source=read("components/settings/income-date-form.tsx");
 assert.match(source,/dialog\.showModal\(\)/);
 assert.match(source,/aria-haspopup="dialog"/);
 assert.match(source,/<dialog[\s\S]*?rounded-t-3xl/);
 assert.match(source,/grid-cols-7/);
 assert.match(source,/Array\.from\(\{length:31\}/);
 assert.match(source,/aria-pressed=\{value===day\}/);
 assert.match(source,/onClose=\{\(\)=>pickerRef\.current\?\.focus\(\)\}/);
 assert.match(source,/saveIncomeDay\(day,next\.effective_month\)/);
 assert.doesNotMatch(source,/<select/);
});
