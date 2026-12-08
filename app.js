const cfg = window.APP_CONFIG;
const $ = id => document.getElementById(id);

let user = null;
let liffReady = false;
let locationReady = false;
let punchBusy = false;
let locationBusy = false;

// ==============================
// Loading 動畫控制
// ==============================

function showPageLoading(message = "資料載入中，請稍候…") {
  if (window.showPageLoading) {
    window.showPageLoading(message);
    return;
  }

  const loading = $("pageLoading");
  const text = $("loadingText");

  if (text) text.textContent = message;
  if (loading) loading.classList.remove("hide");
}

function hidePageLoading() {
  if (window.hidePageLoading) {
    window.hidePageLoading();
    return;
  }

  const loading = $("pageLoading");
  if (loading) loading.classList.add("hide");
}

// ==============================
// 打卡按鈕控制
// ==============================

function setPunchButtons() {
  const disabled = !locationReady || punchBusy || locationBusy;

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

// ==============================
// 日期與時間
// ==============================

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

// ==============================
// LINE 頭像
// ==============================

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

// ==============================
// Navbar 定位資訊
// ==============================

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

// ==============================
// GPS 定位
// ==============================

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

// ==============================
// 初次定位／重新定位
// ==============================

async function initializeLocation() {
  if (locationBusy || punchBusy) return false;

  locationReady = false;
  locationBusy = true;

  setPunchButtons();

  const retryBtn = $("locationRetryBtn");

  if (retryBtn) {
    retryBtn.disabled = true;
  }

  showPageLoading("正在取得 GPS 定位，請稍候…");
  show("正在取得 GPS 定位，請稍候…");

  const locationElement = $("location");

  if (locationElement) {
    locationElement.textContent = "正在取得定位…";
  }

  updateNavbarDistance(null);

  let success = false;

  try {
    const position = await getGPSPosition();

    updateLocationDisplay(position);

    locationReady = true;
    success = true;

    setPunchButtons();

    show(
      `定位成功！精度約 ${Math.round(position.coords.accuracy)} 公尺，現在可以簽到或簽退。`,
      "ok"
    );

    return true;

  } catch (error) {
    locationReady = false;

    const message =
      error.message || "定位失敗，請重新嘗試。";

    show(message, "err");

    if (locationElement) {
      locationElement.textContent = message;
    }

    updateNavbarDistance(null);

    return false;

  } finally {
    locationBusy = false;

    setPunchButtons();

    // 定位完成後才允許使用者重新定位
    if (retryBtn) {
      retryBtn.disabled = false;
    }

    // 無論成功或失敗，都關閉載入動畫
    hidePageLoading();

    if (!success) {
      console.warn("GPS 定位未完成，打卡按鈕維持鎖定。");
    }
  }
}

// ==============================
// LINE ID Token
// ==============================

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

// ==============================
// API 呼叫
// ==============================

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

// ==============================
// 累積時數摘要
// ==============================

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

// ==============================
// 載入出勤紀錄
// ==============================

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

// ==============================
// 簽到／簽退
// ==============================

async function punch(kind) {
  if (!locationReady || punchBusy || locationBusy) {
    show("請先完成 GPS 定位，才能進行簽到或簽退。", "err");
    return;
  }

  const btn = kind === "checkin" ? $("inBtn") : $("outBtn");
  if (!btn) return;

  punchBusy = true;
  setPunchButtons();

  const locationElement = $("location");

  showPageLoading(
    kind === "checkin"
      ? "正在處理簽到，請稍候…"
      : "正在處理簽退，請稍候…"
  );

  try {
    show("正在重新取得最新 GPS 定位，請稍候…");

    if (locationElement) {
      locationElement.textContent = "正在重新定位…";
    }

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

    showPageLoading("正在更新出勤紀錄…");
    await loadHistory();

  } catch (error) {
    show(error.message || "打卡失敗，請稍後再試。", "err");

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
    hidePageLoading();
  }
}

// ==============================
// 初始化 LIFF 與系統
// ==============================

async function init() {
  // 頁面開始初始化，維持全畫面載入動畫
  showPageLoading("正在初始化系統…");

  locationReady = false;
  punchBusy = false;
  locationBusy = false;

  setPunchButtons();

  if ($("locationRetryBtn")) {
    $("locationRetryBtn").disabled = true;
  }

  try {
    // 檢查設定
    if (!cfg || !cfg.LIFF_ID || cfg.LIFF_ID.includes("請填")) {
      throw new Error("請先設定 public/config.js 的 LIFF_ID。");
    }

    // 1. 初始化 LIFF
    showPageLoading("正在初始化 LINE…");

    await liff.init({
      liffId: cfg.LIFF_ID
    });

    // 2. 檢查登入
    if (!liff.isLoggedIn()) {
      showPageLoading("正在前往 LINE 登入…");

      liff.login({
        redirectUri: location.href
      });

      return;
    }

    liffReady = true;

    // 3. 取得 LINE 個人資料
    showPageLoading("正在載入使用者資料…");

    await updateNavbarProfile();

    // 4. 驗證 LINE 使用者
    showPageLoading("正在驗證 LINE 身分…");

    const me = await api("me");
    user = me.employee;

    if ($("profile") && user) {
      $("profile").textContent = user.display_name;
    }

    // 5. 載入歷史紀錄
    showPageLoading("正在載入出勤紀錄…");

    await loadHistory();

    // 開放歷史紀錄重新整理
    if ($("refreshBtn")) {
      $("refreshBtn").disabled = false;
    }

    // 6. 最後才開始 GPS 定位
    // initializeLocation 會在定位完成後自行關閉 Loading
    showPageLoading("正在取得 GPS 定位…");

    const gpsSuccess = await initializeLocation();

    if (!gpsSuccess) {
      console.warn("GPS 尚未成功，簽到及簽退按鈕保持鎖定。");
    }

    // 7. 處理 LINE 圖文選單帶入的操作
    const action = new URLSearchParams(location.search).get("action");

    if (action === "checkin" && locationReady) {
      await punch("checkin");
    }

    if (action === "checkout" && locationReady) {
      await punch("checkout");
    }

    if (action === "history" && $("history")) {
      $("history").scrollIntoView({
        behavior: "smooth"
      });
    }

  } catch (error) {
    locationReady = false;
    setPunchButtons();

    show(error.message || "系統初始化失敗，請重新整理頁面。", "err");

    console.error("系統初始化失敗：", error);

    hidePageLoading();

    if ($("locationRetryBtn")) {
      $("locationRetryBtn").disabled = false;
    }
  }
}

// ==============================
// 事件綁定
// ==============================

// 簽到
if ($("inBtn")) {
  $("inBtn").disabled = true;

  $("inBtn").addEventListener("click", () => {
    punch("checkin");
  });
}

// 簽退
if ($("outBtn")) {
  $("outBtn").disabled = true;

  $("outBtn").addEventListener("click", () => {
    punch("checkout");
  });
}

// 歷史紀錄重新整理
if ($("refreshBtn")) {
  $("refreshBtn").addEventListener("click", async () => {
    if ($("refreshBtn")) {
      $("refreshBtn").disabled = true;
    }

    showPageLoading("正在更新出勤紀錄…");

    try {
      await loadHistory();
    } catch (error) {
      show(error.message, "err");
    } finally {
      if ($("refreshBtn")) {
        $("refreshBtn").disabled = false;
      }

      hidePageLoading();
    }
  });
}

// 手動重新定位
if ($("locationRetryBtn")) {
  $("locationRetryBtn").addEventListener("click", () => {
    if (punchBusy || locationBusy) return;
    initializeLocation();
  });
}

// 啟動系統
init();
