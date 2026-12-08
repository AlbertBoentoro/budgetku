import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { AppFrame } from "@/components/layout/app-frame";
import { loadDebtOverview } from "@/lib/transactions/debt-data";
import { DebtDueReminder } from "@/components/transactions/debt-actions";

// Mirrors the deleted app/protected/page.tsx pattern: the dynamic auth call
// (reads cookies) must run inside a <Suspense> boundary, otherwise the PPR
// step of `next build` fails because of cacheComponents in next.config.ts.
async function AuthGuard({ children }: { children: React.ReactNode }) {
  await connection();

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();

  if (!data?.claims) {
    redirect("/auth/login");
  }

  const uid = data.claims.sub;
  const overview = typeof uid==="string" ? await loadDebtOverview(supabase,uid).catch(()=>null) : null;
  return <>{children}{overview && <DebtDueReminder overview={overview}/>}</>;
}

export default function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense>
      <AppFrame>
        <Suspense>
          <AuthGuard>{children}</AuthGuard>
        </Suspense>
      </AppFrame>
    </Suspense>
  );
}
