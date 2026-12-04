const cfg = window.APP_CONFIG;
const $ = id => document.getElementById(id);
let idToken = null, user = null;

function show(message, type="") {
  $("status").textContent = message;
  $("status").className = "notice " + type;
}
function api(action, body={}) {
  return fetch(`${cfg.SUPABASE_URL}/functions/v1/attendance-api`, {
    method:"POST",
    headers:{"Content-Type":"application/json","Authorization":`Bearer ${idToken}`},
    body:JSON.stringify({action,...body})
  }).then(async r => {
    const data = await r.json().catch(()=>({error:"伺服器回應格式錯誤"}));
    if(!r.ok) throw new Error(data.error || "請求失敗");
    return data;
  });
}
function tick(){ $("clock").textContent = new Date().toLocaleTimeString("zh-TW",{hour12:false}); }
setInterval(tick,1000); tick();

async function loadHistory(){
  const data = await api("history");
  $("history").innerHTML = data.records.length ? data.records.map(r => `
    <div class="record"><span>${r.work_date}</span><span>簽到 ${r.check_in ? new Date(r.check_in).toLocaleTimeString("zh-TW",{hour12:false}) : "—"}<br>簽退 ${r.check_out ? new Date(r.check_out).toLocaleTimeString("zh-TW",{hour12:false}) : "—"}</span></div>
  `).join("") : "目前沒有出勤紀錄";
}
async function punch(kind){
  const btn = kind==="checkin" ? $("inBtn") : $("outBtn");
  btn.disabled = true;
  show("正在取得 GPS 定位，請稍候…");
  $("location").textContent = "定位中…";
  if(!navigator.geolocation){ show("此裝置不支援定位功能。","err"); btn.disabled=false; return; }
  navigator.geolocation.getCurrentPosition(async pos=>{
    const {latitude,longitude,accuracy}=pos.coords;
    $("location").textContent = `定位精度約 ${Math.round(accuracy)} 公尺`;
    try{
      show("定位完成，正在驗證公司範圍…");
      const result=await api("punch",{kind,latitude,longitude,accuracy});
      show(`${kind==="checkin"?"簽到":"簽退"}成功！時間：${new Date(result.record.occurred_at).toLocaleString("zh-TW")}，距離公司約 ${Math.round(result.distance_m)} 公尺。LINE 通知已提交。`,"ok");
      await loadHistory();
    }catch(e){show(e.message,"err");}
    finally{btn.disabled=false;}
  },err=>{
    const msg = err.code===1 ? "請允許 LINE 使用定位權限後再試一次。" : err.code===3 ? "定位逾時，請到較開闊處重試。" : "無法取得定位，請確認 GPS 已開啟。";
    show(msg,"err"); $("location").textContent=msg; btn.disabled=false;
  },{enableHighAccuracy:true,timeout:20000,maximumAge:0});
}
async function init(){
  try{
    if(!cfg.LIFF_ID || cfg.LIFF_ID.includes("請填")) throw new Error("請先設定 public/config.js 的 LIFF_ID。");
    await liff.init({liffId:cfg.LIFF_ID});
    if(!liff.isLoggedIn()){liff.login({redirectUri:location.href});return;}
    idToken=liff.getIDToken();
    if(!idToken) throw new Error("無法取得 LINE ID Token，請確認 LIFF 已勾選 openid scope。");
    const me=await api("me");
    user=me.employee;
    $("profile").textContent=user.display_name;
    $("inBtn").disabled=false;$("outBtn").disabled=false;$("refreshBtn").disabled=false;
    await loadHistory();
    const action=new URLSearchParams(location.search).get("action");
    if(action==="checkin") punch("checkin");
    if(action==="checkout") punch("checkout");
    if(action==="history") $("history").scrollIntoView({behavior:"smooth"});
  }catch(e){show(e.message,"err");}
}
$("inBtn").addEventListener("click",()=>punch("checkin"));
$("outBtn").addEventListener("click",()=>punch("checkout"));
$("refreshBtn").addEventListener("click",()=>loadHistory().catch(e=>show(e.message,"err")));
init();
