import test from "node:test";
import assert from "node:assert/strict";
import { historyIds, catchUp } from "../lib/gmail/push-history.ts";
const entry = n => ({ id: String(n), messagesAdded: [{ message: { id: "mail"+n } }] });
test("history pages deduplicate ids and use only the final historyId", async () => {
  const gmail = {users:{history:{list: async ({pageToken}) => ({data: pageToken ?
    {history:[entry(12),entry(13)],historyId:"20"} :
    {history:[entry(12)],historyId:"18",nextPageToken:"next"}})}}};
  const result = await historyIds(gmail,"10");
  assert.deepEqual([...result.ids],["mail12","mail13"]);
  assert.equal(result.cursor,"20");
  assert.equal(result.more,false);
});
test("a backlog of 63 messages resumes from processed records without skipping", async () => {
  const gmail = {users:{history:{list: async ({startHistoryId,maxResults}) => {
    const start=Number(startHistoryId), count=Math.min(63-start,maxResults);
    return {data:{history:Array.from({length:count},(_,i)=>entry(start+i+1)),
      nextPageToken:start+count<63?"later":null,historyId:"100"}};
  }}}};
  const seen=[];let cursor="0";
  for (let i=0;i<3;i++) {
    const result=await historyIds(gmail,cursor);
    seen.push(...result.ids);cursor=result.cursor;
    assert.equal(result.more,i<2);
  }
  assert.equal(cursor,"100");
  assert.deepEqual(seen,Array.from({length:63},(_,i)=>"mail"+(i+1)));
});
test("expired history recovery overlaps dates, paginates and deduplicates", async () => {
  const gmail={users:{messages:{list:async ({pageToken,q})=>{
    assert.equal(q,"senders after:86400");
    return {data:{messages:pageToken?[{id:"a"},{id:"b"}]:[{id:"a"}],nextPageToken:pageToken?null:"next"}};
  }}}};
  const ids=await catchUp(gmail,{push_last_success_at:"1970-01-03T00:00:00Z"},Date.now(),"senders");
  assert.deepEqual([...ids],["a","b"]);
});
test("no checkpoint when history response is incomplete or provider fails", async () => {
  await assert.rejects(historyIds({users:{history:{list:async()=>({data:{}})}}},"10"),/cursor/);
  await assert.rejects(historyIds({users:{history:{list:async()=>{throw Error("transient")}}}},"10"),/transient/);
});
