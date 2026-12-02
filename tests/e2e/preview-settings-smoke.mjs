import assert from "node:assert/strict";
import {chromium} from "playwright";
const target=process.env.PREVIEW_URL;
const expected="https://budgetku-git-feat-income-date-budget-cycle-albert-0a1d.vercel.app";
assert.equal(target,expected,"Only the exact synthetic staging preview is allowed");
const browser=await chromium.launch({headless:true});
try{
 const context=await browser.newContext({baseURL:target,viewport:{width:390,height:844}});
 // The permission dialog itself is platform-owned. Mock only its result so
 // the smoke test can verify the checkbox calls the API without sending push.
 await context.addInitScript(()=>{
  if("Notification" in window){
   Object.defineProperty(Notification,"permission",{configurable:true,get:()=> "default"});
   Object.defineProperty(Notification,"requestPermission",{configurable:true,value:async()=>{
    window.__budgetkuPermissionRequests=(window.__budgetkuPermissionRequests??0)+1;
    return window.__budgetkuPermissionResult??"granted";
   }});
  }
 });
 const page=await context.newPage();
 const errors=[];
 page.on("pageerror",error=>errors.push(error.message));
 await page.goto("/",{waitUntil:"domcontentloaded"});
 await page.waitForURL(url=>url.pathname==="/dashboard",{timeout:60000});
 await page.getByText("Rekening & Dompet",{exact:true}).waitFor({timeout:30000});
 console.log("PASS: no-cookie guest opens dashboard without manual credentials");
 await page.goto("/settings",{waitUntil:"domcontentloaded"});
 const reminder=page.getByRole("checkbox",{name:"Aktifkan pengingat harian"});
 await reminder.waitFor({timeout:30000});
 const section=page.locator('section[aria-labelledby="settings-reminder"]');
 assert.equal(await section.count(),1);
 assert.equal(await page.getByText("Notifikasi perangkat",{exact:true}).count(),0);
 assert.equal(await page.getByRole("button",{name:"Izinkan notifikasi",exact:true}).count(),0);
 const save=section.getByRole("button",{name:"Simpan pengaturan"});
 assert.equal(await reminder.isChecked(),true);
 await reminder.click();
 assert.equal(await reminder.isChecked(),false);
 await save.click();
 await section.getByText(/Pengaturan tersimpan/).waitFor({timeout:20000});
 await page.reload({waitUntil:"domcontentloaded"});
 await reminder.waitFor();
 assert.equal(await reminder.isChecked(),false);
 await page.evaluate(()=>{window.__budgetkuPermissionResult="denied";});
 await reminder.click();
 await section.getByText(/Izin notifikasi ditolak/).waitFor({timeout:20000});
 assert.equal(await reminder.isChecked(),false);
 assert.equal(await save.isDisabled(),true);
 await page.evaluate(()=>{window.__budgetkuPermissionResult="granted";});
 await reminder.click();
 await page.waitForFunction(()=>window.__budgetkuPermissionRequests===2);
 await page.waitForFunction(()=>document.getElementById("dailyReminderEnabled")?.getAttribute("aria-checked")==="true");
 await save.click();
 await section.getByText(/Pengaturan tersimpan/).waitFor({timeout:20000});
 await page.screenshot({path:"/tmp/budgetku-settings-smoke-reminder.png",fullPage:true});
 console.log("PASS: one reminder section, persisted OFF/ON, permission requested by checkbox (mocked grant)");
 await page.getByRole("link",{name:/Tanggal Gajian/}).click();
 const picker=page.getByRole("group",{name:"Pilih Tanggal"});
 await picker.waitFor({timeout:30000});
 assert.equal(await picker.locator("button[data-day]").count(),31);
 const day1=picker.getByRole("button",{name:"Tanggal 1",exact:true});
 const day6=picker.getByRole("button",{name:"Tanggal 6",exact:true});
 assert.equal(await day1.getAttribute("aria-pressed"),"true");
 assert.equal(await page.getByRole("dialog").count(),0);
 await page.screenshot({path:"/tmp/budgetku-settings-smoke-date.png",fullPage:true});
 const bounds=await picker.boundingBox();
 assert.ok(bounds&&bounds.x>=0&&bounds.x+bounds.width<=391,"Inline date grid fits mobile width");
 await day6.click();
 assert.equal(await day6.getAttribute("aria-pressed"),"true");
 assert.equal(await day1.getAttribute("aria-pressed"),"false");
 assert.equal(await page.getByText(/Periode transisi/i).count(),0);
 await page.getByRole("button",{name:"Simpan pengaturan",exact:true}).click();
 await page.getByText("Anggaran berikutnya:",{exact:false}).waitFor({state:"hidden",timeout:30000});
 await page.waitForFunction(()=>document.querySelector('#income-day button[data-day="6"]')?.getAttribute("aria-pressed")==="true"&&!document.querySelector('#income-day button[data-day="6"]')?.disabled);
 await page.reload({waitUntil:"domcontentloaded"});
 await day6.waitFor({timeout:30000});
 assert.equal(await day6.getAttribute("aria-pressed"),"true");
 await page.setViewportSize({width:1280,height:800});
 assert.equal(await picker.locator("button[data-day]").count(),31);
 await day6.focus();
 await page.keyboard.press("Tab");
 assert.equal(await picker.getByRole("button",{name:"Tanggal 7",exact:true}).evaluate(el=>el===document.activeElement),true);
 await page.goto("/budget",{waitUntil:"domcontentloaded"});
 await page.getByText("Batas Pengeluaran Kategori",{exact:true}).waitFor({timeout:30000});
 assert.equal(await page.getByText("Periode anggaran gagal dimuat.",{exact:false}).count(),0);
 assert.deepEqual(errors,[],"No uncaught client-side errors");
 console.log("PASS: inline date grid, 31 days, save/reload, keyboard navigation, budget page");
}finally{await browser.close();}
