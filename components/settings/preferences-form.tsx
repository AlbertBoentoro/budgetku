"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { useToast } from "@/components/shared/toast-provider";
import {readDeviceReminder,requestDeviceReminder} from "@/components/settings/push-setup";

import {
  saveSettings,
  type SettingsActionState,
} from "@/app/(app)/settings/actions";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";

const INITIAL_STATE: SettingsActionState = { ok: false, message: "" };

export function PreferencesForm({
  dailyReminderEnabled,
  reminderConfigured,
  stagingPreferenceTest = false,
}: {
  dailyReminderEnabled: boolean;
  reminderConfigured: boolean;
  stagingPreferenceTest?: boolean;
}) {
  const [state, action, pending] = useActionState(saveSettings, INITIAL_STATE);
  const toast = useToast();
  const lastState = useRef(state);
  useEffect(() => {
    if (lastState.current === state) return;
    lastState.current = state;
    if (state.message) toast({ tone: state.ok ? "success" : "error", message: state.message });
  }, [state, toast]);
  const [reminderEnabled, setReminderEnabled] = useState(dailyReminderEnabled);
  const [deviceEnabled,setDeviceEnabled]=useState(false);
  const [devicePending,setDevicePending]=useState(false);
  const [checking,setChecking]=useState(reminderConfigured);
  const [deviceMessage,setDeviceMessage]=useState("");
  const savedReminderEnabled = state.savedReminderEnabled ?? dailyReminderEnabled;
  useEffect(()=>{
    if(!reminderConfigured)return;
    let cancelled=false;
    void readDeviceReminder().then(enabled=>{if(!cancelled)setDeviceEnabled(enabled);}).catch(()=>{if(!cancelled)setDeviceMessage("Status notifikasi gagal diperiksa.");}).finally(()=>{if(!cancelled)setChecking(false);});
    return ()=>{cancelled=true;};
  },[reminderConfigured]);
  async function enableDevice(){
    if(devicePending||pending||checking)return;
    setDevicePending(true);setDeviceMessage("");
    try {
      const result=await requestDeviceReminder(reminderConfigured);
      setDeviceEnabled(result.enabled);
      setDeviceMessage(result.message);
      const accepted=result.enabled||(stagingPreferenceTest&&result.permissionGranted);
      if(accepted)setReminderEnabled(true);
      toast({tone:accepted?"success":"error",message:result.message});
    } catch {
      const message="Izin notifikasi gagal diperiksa. Coba lagi.";
      setDeviceMessage(message);
      toast({tone:"error",message});
    } finally { setDevicePending(false); }
  }
  function changeReminder(checked:boolean){
    if(!checked){setReminderEnabled(false);setDeviceMessage("");return;}
    if(deviceEnabled){setReminderEnabled(true);return;}
    void enableDevice();
  }
  const hasChanges = reminderEnabled !== savedReminderEnabled;
  const saveDisabled = pending || !hasChanges || devicePending || checking || (reminderEnabled && reminderConfigured && !deviceEnabled);

  return (
    <form
      action={action}
      onSubmit={(event) => {
        // Radix also listens to native form resets, even when controlled.
        // Dispatch the server action explicitly to avoid React resetting the form.
        event.preventDefault();
        if (saveDisabled) return;
        const data = new FormData(event.currentTarget);
        startTransition(() => action(data));
      }}
      className="flex flex-col gap-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-4"
    >
      <input type="hidden" name="dailyReminderEnabled" value={reminderEnabled ? "on" : "off"} />
      <div className="flex items-start gap-3">
        <Checkbox
          id="dailyReminderEnabled"
          checked={reminderEnabled}
          onCheckedChange={(checked) => changeReminder(checked === true)}
          disabled={pending || devicePending || checking || (!reminderConfigured && !reminderEnabled && !savedReminderEnabled && !stagingPreferenceTest)}
          className="size-11 rounded-md"
          aria-label="Aktifkan pengingat harian"
        />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <label
            htmlFor="dailyReminderEnabled"
            className="text-body-md font-medium text-on-surface"
          >
            Pengingat harian
          </label>
          <p className="text-body-sm text-on-surface-variant">
            Ingatkan untuk mencatat transaksi setiap hari.
          </p>
          <p className="text-body-sm text-on-surface-variant">
            Setiap hari sekitar pukul 20.00 WIB.
          </p>
          {reminderEnabled&&<p className="text-body-sm text-on-surface-variant">
            {checking?"Memeriksa izin perangkat...":deviceEnabled?"Notifikasi aktif di perangkat ini.":"Notifikasi belum aktif di perangkat ini. Hapus centang lalu centang kembali untuk meminta izin."}
          </p>}
          {!reminderConfigured ? (
            <p className="text-body-sm text-on-surface-variant">
              {stagingPreferenceTest
                ? "Mode testing: pengaturan dapat disimpan, tetapi notifikasi belum dikirim."
                : "Menunggu konfigurasi Web Push di server."}
            </p>
          ) : null}
          {deviceMessage&&<p role="status" aria-live="polite" className="text-body-sm text-on-surface-variant">{deviceMessage}</p>}
          {!reminderEnabled&&savedReminderEnabled&&<p className="text-body-sm text-on-surface-variant">Simpan untuk menghentikan pengingat di semua perangkat.</p>}
        </div>
      </div>

      {state.message && (!state.ok || !hasChanges) ? (
        <p
          role={state.ok ? "status" : "alert"}
          className={
            state.ok
              ? "text-body-sm text-primary"
              : "text-body-sm text-expense"
          }
        >
          {state.message}
        </p>
      ) : null}

      <Button
        type="submit"
        disabled={saveDisabled}
        className="h-11 w-full sm:w-auto sm:self-end disabled:bg-surface-container-high disabled:text-on-surface-variant disabled:opacity-100 disabled:shadow-none"
      >
        {pending ? "Menyimpan..." : "Simpan pengaturan"}
      </Button>
    </form>
  );
}
