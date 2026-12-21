import {registerHooks} from "node:module";
import assert from "node:assert/strict";
import test from "node:test";
const mock = {
  client: 'export const createGmailClient=()=>globalThis.mockMailbox',
  parsers: 'export const resolveParser=()=>({source:"bca",parse:()=>({ok:true,amount:35000})})',
  sync: 'export const extractMessageMeta=m=>m',
  preview: 'export const createGmailPreview=(source, result)=>({source,...result})',
};
const hooks=registerHooks({resolve(s,c,next){
  if(!s.startsWith("@/lib/gmail/"))return next(s,c);
  const name=s.split("/").at(-1);
  const url=mock[name]?"data:text/javascript,"+encodeURIComponent(mock[name]):new URL("../lib/gmail/"+name+".ts",import.meta.url).href;
  return {url,shortCircuit:true};
}});
const {syncPushConnection}=await import("../lib/gmail/push.ts");
hooks.deregister();
for(const key of ["TOPIC","SUBSCRIPTION","AUDIENCE","SERVICE_ACCOUNT"])process.env["GMAIL_PUSH_"+key]="demo";
function setup(){
  const address="demo@example.test";
  const row={id:"demo",user_id:"guest",email_address:address,status:"active",push_history_id:"10",push_watch_expires_at:"2030-01-01"};
  const drafts=new Map();
  const db={from(table){
    assert.ok(["email_imports","email_connections"].includes(table));
    const where={};let update;
    return {select(){return this},eq(k,v){where[k]=v;return this},is(k,v){return this.eq(k,v)},
      update(values){update=values;return this},
      insert(values){if(drafts.has(values.gmail_message_id))return {error:{code:"23505"}};
        drafts.set(values.gmail_message_id,values);return {}},
      maybeSingle(){
        const candidate=table==="email_connections"?row:drafts.get(where.gmail_message_id);
        if(!candidate||!Object.entries(where).every(([k,v])=>candidate[k]===v))return {data:null};
        if(update)Object.assign(row,update);
        return {data:{id:"demo"}};
      }};
  }};
  const users={getProfile:async()=>({data:{emailAddress:address,historyId:"22"}}),
    watch:async()=>({data:{historyId:"22",expiration:"2000000000000"}}),
    history:{list:async()=>({data:{historyId:"22",history:[{messagesAdded:[{message:{id:"a"}},{message:{id:"b"}}]}]}})},
    messages:{list:async()=>({data:{messages:[{id:"a"}]}}),get:async({id})=>({data:{from:"bca@bca.co.id",subject:"Demo",payload:{headers:[{name:"From",value:id==="a"?"bca@bca.co.id":"other@example.test"}]}}})}};
  globalThis.mockMailbox={users};
  return {users,db,row,drafts};
}
test("direct receipts become pending only, repeated delivery does not duplicate",async()=>{
  const {db,row,drafts}=setup();
  await syncPushConnection(db,{...row});await syncPushConnection(db,{...row});
  assert.equal(drafts.size,1);assert.equal(drafts.get("a").status,"pending");assert.equal(row.push_history_id,"22");
});
test("expired Gmail history recovers and renews without skipping the receipt",async()=>{
  const {users,db,row,drafts}=setup();
  users.history.list=async()=>{throw {code:404}};
  await syncPushConnection(db,{...row},true);
  assert.equal(drafts.size,1);assert.equal(row.push_history_id,"22");
});
test("provider failure leaves the cursor unchanged",async()=>{
  const {users,db,row}=setup();
  users.messages.get=async()=>{throw Error("network")};
  await assert.rejects(syncPushConnection(db,{...row}),/network/);
  assert.equal(row.push_history_id,"10");
});
test("mismatched mailbox is rejected before import",async()=>{
  const {users,db,row,drafts}=setup();
  users.getProfile=async()=>({data:{emailAddress:"other@example.test",historyId:"22"}});
  await assert.rejects(syncPushConnection(db,{...row}),/mismatch/);
  assert.equal(drafts.size,0);
});
