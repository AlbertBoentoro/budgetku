import { LoginForm } from "@/components/login-form";
import { AuthPage } from "@/components/auth/auth-page";
import { isStagingEmailLoginAllowed, isStagingAutoLoginAllowed, isPreviewMisconfigured } from "@/lib/auth/staging-email-login";
import { TestingGuestEntry } from "@/components/auth/testing-guest-entry";

export default function Page() {
  return (
    <AuthPage>
      {isPreviewMisconfigured() ? <div role="alert" className="rounded-xl bg-white p-5 text-slate-900">Konfigurasi testing belum lengkap. Hubungi pengelola Budgetku.</div>
        : isStagingAutoLoginAllowed() ? <TestingGuestEntry />
        : <LoginForm testingEnabled={isStagingEmailLoginAllowed()} />}
    </AuthPage>
  );
}
