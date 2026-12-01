-- Default new preferences to ON. Existing explicit choices are preserved.
-- Apply before deployment; no existing rows are updated.
begin;
alter table public.user_settings alter column daily_reminder_enabled set default true;
commit;
