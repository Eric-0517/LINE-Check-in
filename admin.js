const cfg=window.APP_CONFIG, $=id=>document.getElementById(id);
let idToken=null, rows=[];
function status(t,err=false){$("adminStatus").textContent=t;$("adminStatus").className="notice "+(err?"err":"ok");}
async function api(action,body={}){
 const r=await fetch(`${cfg.SUPABASE_URL}/functions/v1/attendance-api`,{method:"POST",headers:{"Content-Type":"application/json","Authorization":`Bearer ${idToken}`},body:JSON.stringify({action,...body})});
 const d=await r.json().catch(()=>({error:"伺服器錯誤"}));if(!r.ok)throw new Error(d.error||"請求失敗");return d;
}
function render(data){
 rows=data.records;
 $("stats").innerHTML=[["員工數",data.stats.employee_count],["已簽到",data.stats.checked_in],["已簽退",data.stats.checked_out]].map(([a,b])=>`<div class="stat"><small>${a}</small><strong>${b}</strong></div>`).join("");
 $("rows").innerHTML=rows.length?rows.map(r=>`<tr><td>${escapeHtml(r.display_name)}</td><td>${fmt(r.check_in)}</td><td>${fmt(r.check_out)}</td><td>${r.check_out?"已簽退":r.check_in?"已簽到":"未打卡"}</td><td>${r.distance_m==null?"—":Math.round(r.distance_m)+" m"}</td></tr>`).join(""):`<tr><td colspan="5">此日期沒有紀錄</td></tr>`;
 $("exportBtn").disabled=false;
}
function fmt(v){return v?new Date(v).toLocaleTimeString("zh-TW",{hour12:false}):"—";}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
async function load(){try{status("正在查詢…");const d=await api("admin_daily",{date:$("date").value});render(d);status("查詢完成");}catch(e){status(e.message,true);}}
$("loadBtn").addEventListener("click",load);
$("exportBtn").addEventListener("click",()=>{
 const header=["員工","日期","簽到時間","簽退時間","狀態","距離(公尺)"];
 const lines=[header,...rows.map(r=>[r.display_name,r.work_date,r.check_in||"",r.check_out||"",r.check_out?"已簽退":r.check_in?"已簽到":"未打卡",r.distance_m??""])]
 .map(row=>row.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(",")).join("\r\n");
 const blob=new Blob(["\ufeff"+lines],{type:"text/csv;charset=utf-8"});
 const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=`attendance-${$("date").value}.csv`;a.click();URL.revokeObjectURL(a.href);
});
(async()=>{
 try{
  if(!cfg.LIFF_ID||cfg.LIFF_ID.includes("請填"))throw new Error("請先設定 LIFF_ID。");
  await liff.init({liffId:cfg.LIFF_ID});if(!liff.isLoggedIn()){liff.login({redirectUri:location.href});return;}
  idToken=liff.getIDToken();if(!idToken)throw new Error("無法取得 LINE ID Token，請確認 openid scope。");
  const me=await api("me");if(me.employee.role!=="admin")throw new Error("此帳號不是管理者。");
  $("date").value=new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Taipei"});
  $("loadBtn").disabled=false;await load();
 }catch(e){status(e.message,true);}
})();
