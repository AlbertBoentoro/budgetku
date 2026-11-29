import { redirect } from "next/navigation";
import { Suspense } from "react";
type SearchParams=Record<string,string|string[]|undefined>;
export default function LegacyNewCyclePage({searchParams}:{searchParams:Promise<SearchParams>}) {
  return <Suspense fallback={null}><Forward searchParams={searchParams}/></Suspense>;
}
async function Forward({searchParams}:{searchParams:Promise<SearchParams>}) {
  const raw=(await searchParams).month;
  const month=Array.isArray(raw)?raw[0]:raw;
  return redirect("/budget/items/new"+(month?"?month="+encodeURIComponent(month):""));
}
