
const cfg = window.APP_CONFIG;
const $ = id => document.getElementById(id);

let user = null;
let liffReady = false;
let locationReady = false;
let punchBusy = false;

// 頁面載入時，立即鎖定簽到及簽退按鈕
function setPunchButtons() {
  const disabled = !locationReady || punchBusy;

  if ($("inBtn")) $("inBtn").disabled = disabled;
  if ($("outBtn")) $("outBtn").disabled = disabled;
}

// 顯示狀態
function show(message, type = "") {
  const status = $("status");

  if (status) {
    status.textContent = message;
    status.className = "notice " + type;
  }
}

// 將分鐘轉成「X 小時 Y 分」
function formatDuration(minutes) {
  const value = Math.max(0, Number(minutes) || 0);
  const hours = Math.floor(value / 60);
  const mins = value % 60;

  if (hours === 0) return `${mins} 分鐘`;
  if (mins === 0) return `${hours} 小時`;

  return `${hours} 小時 ${mins} 分`;
}

// 日期與時間
function tick() {
  const now = new Date();

  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");

  const dateElement = $("date");
  const clockElement = $("clock");

  if (dateElement) {
    dateElement.textContent = `${year}/${month}/${day}`;
  }

  if (clockElement) {
    clockElement.textContent = now.toLocaleTimeString(
      "zh-TW",
      { hour12: false }
    );
  }
}

tick();
setInterval(tick, 1000);

// 頭像載入失敗時使用漸層備用頭貼
function setAvatarFallback() {
  const avatar = $("navbarAvatar");

  if (avatar && avatar.parentElement) {
    avatar.parentElement.classList.add("fallback");
  }
}

// 更新 Navbar LINE 個人資料
async function updateNavbarProfile() {
  const avatar = $("navbarAvatar");
  const greeting = $("navbarGreeting");

  try {
    const profile = await liff.getProfile();

    if (greeting) {
      greeting.textContent =
        `${profile.displayName || "志工"} 你好！`;
    }

    if (avatar) {
      if (profile.pictureUrl) {
        avatar.onerror = () => setAvatarFallback();
        avatar.src = profile.pictureUrl;
      } else {
        setAvatarFallback();
      }
    }

  } catch (error) {
    console.warn("無法取得 LINE 個人資料：", error);

    if (greeting) {
      greeting.textContent = "志工 你好！";
    }

    setAvatarFallback();
  }
}

// 更新 Navbar 定位精度
function updateNavbarDistance(accuracy) {
  const distanceElement = $("navbarDistance");

  if (!distanceElement) return;

  if (
    accuracy == null ||
    !Number.isFinite(Number(accuracy))
  ) {
    distanceElement.textContent = "尚未定位";
    return;
  }

  distanceElement.textContent =
    `${Math.round(Number(accuracy))} 公尺`;
}

// 定位錯誤訊息
function getLocationErrorMessage(error) {
  if (error.code === 1) {
    return "請允許 LINE 使用定位權限後再試一次。";
  }

  if (error.code === 2) {
    return "無法取得定位，請確認手機 GPS 已開啟。";
  }

  if (error.code === 3) {
    return "定位逾時，請到較開闊處重試。";
  }

  return "定位失敗，請確認手機定位功能已開啟。";
}

// 取得 GPS 定位
function getGPSPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("此裝置不支援定位功能。"));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      position => resolve(position),
      error => reject(
        new Error(getLocationErrorMessage(error))
      ),
      {
        enableHighAccuracy: true,
        timeout: 20000,
        maximumAge: 0
      }
    );
  });
}

// 更新定位資訊
function updateLocationDisplay(position) {
  const { accuracy } = position.coords;

  const locationElement = $("location");

  if (locationElement) {
    locationElement.textContent =
      `定位成功，精度約 ${Math.round(accuracy)} 公尺`;
  }

  updateNavbarDistance(accuracy);
}

// 初次定位／重新定位
async function initializeLocation() {
  locationReady = false;
  setPunchButtons();

  show("正在取得 GPS 定位，請稍候…");

  const locationElement = $("location");

  if (locationElement) {
    locationElement.textContent = "正在取得定位…";
  }

  updateNavbarDistance(null);

  try {
    const position = await getGPSPosition();

    updateLocationDisplay(position);

    locationReady = true;
    setPunchButtons();

    show(
      `定位成功！精度約 ${Math.round(position.coords.accuracy)} 公尺，現在可以簽到或簽退。`,
      "ok"
    );

    return true;

  } catch (error) {
    locationReady = false;
    setPunchButtons();

    const message = error.message || "定位失敗，請重新嘗試。";

    show(message, "err");

    if (locationElement) {
      locationElement.textContent = message;
    }

    updateNavbarDistance(null);

    return false;
  }
}

// 取得 LINE ID Token
function getCurrentIdToken() {
  if (!liffReady || !liff.isLoggedIn()) {
    throw new Error("LINE 尚未登入，請重新開啟打卡頁面。");
  }

  const token = liff.getIDToken();

  if (!token) {
    throw new Error("無法取得 LINE ID Token，請重新登入。");
  }

  return token;
}

// API 呼叫
async function api(action, body = {}) {
  const idToken = getCurrentIdToken();

  const headers = {
    "Content-Type": "application/json",
    "Authorization": `Bearer ${idToken}`
  };

  if (cfg.SUPABASE_ANON_KEY) {
    headers.apikey = cfg.SUPABASE_ANON_KEY;
  }

  const response = await fetch(
    `${cfg.SUPABASE_URL}/functions/v1/attendance-api`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({ action, ...body })
    }
  );

  const data = await response.json().catch(() => ({
    error: "伺服器回應格式錯誤"
  }));

  if (!response.ok) {
    const errorMessage = data.error || "請求失敗";

    if (
      errorMessage.toLowerCase().includes("idtoken expired") ||
      errorMessage.toLowerCase().includes("token expired")
    ) {
      throw new Error(
        "LINE 登入憑證已過期，請關閉打卡頁面，重新從 LINE 圖文選單開啟。"
      );
    }

    throw new Error(errorMessage);
  }

  return data;
}

// 累積時數摘要
function renderTotalHours(totalMinutes) {
  const historyElement = $("history");
  if (!historyElement) return;

  let summary = $("totalHoursSummary");

  if (!summary) {
    summary = document.createElement("div");
    summary.id = "totalHoursSummary";
    summary.className = "record total-hours-summary";

    historyElement.parentNode.insertBefore(
      summary,
      historyElement
    );
  }

  summary.innerHTML = `
    <div>
      <strong>我的累積服務時數</strong>
      <div class="hours-total">${formatDuration(totalMinutes)}</div>
    </div>
  `;
}

// 載入出勤紀錄與累積時數
async function loadHistory() {
  const historyElement = $("history");

  if (!historyElement) {
    throw new Error('找不到出勤紀錄區塊（id="history"）。');
  }

  const data = await api("history");
  const records = Array.isArray(data.records) ? data.records : [];

  renderTotalHours(data.total_minutes || 0);

  historyElement.innerHTML = records.length
    ? records.map(r => `
        <div class="record">
          <div class="record-date">${r.work_date || ""}</div>
          <div class="record-times">
            簽到 ${
              r.check_in
                ? new Date(r.check_in).toLocaleTimeString("zh-TW", {
                    hour12: false
                  })
                : "—"
            }
            <br>
            簽退 ${
              r.check_out
                ? new Date(r.check_out).toLocaleTimeString("zh-TW", {
                    hour12: false
                  })
                : "—"
            }
          </div>
          <div class="record-hours">
            <strong>當日：${r.check_in && r.check_out
              ? formatDuration(r.duration_minutes)
              : "尚未完成"}</strong>
            <small>截至當日累積：${formatDuration(r.cumulative_minutes)}</small>
          </div>
        </div>
      `).join("")
    : '<div class="record">目前沒有出勤紀錄</div>';
}

// 簽到／簽退
async function punch(kind) {
  // 尚未定位或正在打卡時，不允許執行
  if (!locationReady || punchBusy) {
    show("請先完成 GPS 定位，才能進行簽到或簽退。", "err");
    return;
  }

  const btn = kind === "checkin" ? $("inBtn") : $("outBtn");
  if (!btn) return;

  punchBusy = true;
  setPunchButtons();

  const locationElement = $("location");

  try {
    show("正在重新取得最新 GPS 定位，請稍候…");

    if (locationElement) {
      locationElement.textContent = "正在重新定位…";
    }

    // 打卡時重新取得最新位置，不使用初次定位的舊座標
    const position = await getGPSPosition();

    const {
      latitude,
      longitude,
      accuracy
    } = position.coords;

    updateLocationDisplay(position);

    show("定位完成，正在驗證定位範圍…");

    const result = await api("punch", {
      kind,
      latitude,
      longitude,
      accuracy
    });

    show(
      `${kind === "checkin" ? "簽到" : "簽退"}成功！` +
      `時間：${new Date(result.record.occurred_at).toLocaleString("zh-TW")}，` +
      `距離約 ${Math.round(result.distance_m)} 公尺。` +
      `${result.notification_sent === false
        ? "LINE 通知未送出。"
        : "LINE 通知已送出。"}`,
      "ok"
    );

    await loadHistory();

  } catch (error) {
    show(error.message || "打卡失敗，請稍後再試。", "err");

    // 如果是定位錯誤，重新鎖定按鈕
    if (
      error.message &&
      (
        error.message.includes("定位") ||
        error.message.includes("GPS") ||
        error.message.includes("裝置不支援")
      )
    ) {
      locationReady = false;

      if (locationElement) {
        locationElement.textContent = error.message;
      }

      updateNavbarDistance(null);
    }

  } finally {
    punchBusy = false;
    setPunchButtons();
  }
}

// 初始化 LIFF
async function init() {
  try {
    // 預設鎖定打卡按鈕
    locationReady = false;
    punchBusy = false;
    setPunchButtons();

    if (!cfg || !cfg.LIFF_ID || cfg.LIFF_ID.includes("請填")) {
      throw new Error("請先設定 public/config.js 的 LIFF_ID。");
    }

    await liff.init({
      liffId: cfg.LIFF_ID
    });

    if (!liff.isLoggedIn()) {
      liff.login({
        redirectUri: location.href
      });
      return;
    }

    liffReady = true;

    // 更新 Navbar LINE 頭像及名稱
    await updateNavbarProfile();

    // 驗證 LINE 使用者
    const me = await api("me");
    user = me.employee;

    if ($("profile")) {
      $("profile").textContent = user.display_name;
    }

    // 開放歷史紀錄重新整理
    if ($("refreshBtn")) {
      $("refreshBtn").disabled = false;
    }

    // 載入歷史紀錄
    await loadHistory();

    // 自動取得 GPS，成功後才開放打卡按鈕
    await initializeLocation();

    // 處理 LINE 圖文選單帶入的操作
    const action = new URLSearchParams(location.search).get("action");

    if (action === "checkin" && locationReady) {
      punch("checkin");
    }

    if (action === "checkout" && locationReady) {
      punch("checkout");
    }

    if (action === "history" && $("history")) {
      $("history").scrollIntoView({
        behavior: "smooth"
      });
    }

  } catch (error) {
    locationReady = false;
    setPunchButtons();

    show(error.message, "err");
    console.error("系統初始化失敗：", error);
  }
}

// 簽到／簽退按鈕事件
if ($("inBtn")) {
  $("inBtn").disabled = true;

  $("inBtn").addEventListener("click", () => {
    punch("checkin");
  });
}

if ($("outBtn")) {
  $("outBtn").disabled = true;

  $("outBtn").addEventListener("click", () => {
    punch("checkout");
  });
}

// 歷史紀錄重新整理
if ($("refreshBtn")) {
  $("refreshBtn").addEventListener("click", () => {
    loadHistory().catch(error => {
      show(error.message, "err");
    });
  });
}

// 手動重新定位按鈕（HTML 有此 ID 時才會啟用）
if ($("locationRetryBtn")) {
  $("locationRetryBtn").addEventListener("click", () => {
    if (punchBusy) return;
    initializeLocation();
  });
}

// 啟動系統
init();
