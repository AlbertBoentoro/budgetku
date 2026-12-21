import type { gmail_v1 } from "googleapis";
import type { PushConnection } from "./push";
const DAY = 86400000;
const MAX_PAGES = 20;
const MAX_IDS = 500;
export async function historyIds(gmail: gmail_v1.Gmail, startHistoryId: string) {
  const ids = new Set<string>();
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data } = await gmail.users.history.list({ userId: "me", startHistoryId, historyTypes: ["messageAdded"], maxResults: 25, pageToken });
    for (const history of data.history ?? []) for (const item of history.messagesAdded ?? []) {
      if (item.message?.id) ids.add(item.message.id);
    }
    if (ids.size > MAX_IDS) throw new Error("Gmail history backlog exceeds safe batch");
    pageToken = data.nextPageToken ?? undefined;
    if (!pageToken && data.historyId && /^\d+$/.test(data.historyId)) return { ids, cursor: data.historyId, more: false };
    if (!pageToken) throw new Error("Missing Gmail history cursor");
    // Gmail history is chronological. Only advance past complete records.
    const checkpoint = data.history?.at(-1)?.id;
    if ((ids.size >= 25 || page === MAX_PAGES - 1) && checkpoint && /^\d+$/.test(checkpoint)
        && BigInt(checkpoint) > BigInt(startHistoryId)) {
      return { ids, cursor: checkpoint, more: true };
    }
  }
  throw new Error("Gmail history pagination exceeds safe batch");
}

export async function catchUp(gmail: gmail_v1.Gmail, row: PushConnection, startedAt: number, baseQuery: string) {
  // Initial import: use existing manual cursor, otherwise seven days.
  // Expired history: overlap the last successful push sync by one day.
  const previous = Date.parse(row.push_last_success_at ?? row.sync_cursor ?? "");
  const after = Math.floor((Number.isFinite(previous) ? previous - DAY : startedAt - 7 * DAY) / 1000);
  const ids = new Set<string>();
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data } = await gmail.users.messages.list({ userId: "me", q: baseQuery + " after:" + after, maxResults: 100, pageToken });
    for (const message of data.messages ?? []) if (message.id) ids.add(message.id);
    if (ids.size > MAX_IDS) throw new Error("Gmail recovery backlog exceeds safe batch");
    pageToken = data.nextPageToken ?? undefined;
    if (!pageToken) return ids;
  }
  throw new Error("Gmail recovery pagination exceeds safe batch");
}

