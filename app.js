
const cfg = window.APP_CONFIG;
const $ = id => document.getElementById(id);

let user = null;
let liffReady = false;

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
  } else {
    console.error('找不到日期元素：請確認 HTML 有 id="date"');
  }

  if (clockElement) {
    clockElement.textContent = now.toLocaleTimeString(
      "zh-TW",
      { hour12: false }
    );
  } else {
    console.error('找不到時間元素：請確認 HTML 有 id="clock"');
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

    // LINE 顯示名稱與你好！保持同一行
    if (greeting) {
      greeting.textContent =
        `${profile.displayName || "志工"} 你好！`;
    }

    // LINE 個人頭像
    if (avatar) {
      if (profile.pictureUrl) {
        avatar.onerror = setAvatarFallback;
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

  if (accuracy == null || !Number.isFinite(Number(accuracy))) {
    distanceElement.textContent = "尚未定位";
    return;
  }

  distanceElement.textContent =
    `${Math.round(Number(accuracy))} 公尺`;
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
  const btn = kind === "checkin" ? $("inBtn") : $("outBtn");
  if (!btn) return;

  btn.disabled = true;
  show("正在取得 GPS 定位，請稍候…");

  const locationElement = $("location");

  if (locationElement) {
    locationElement.textContent = "定位中…";
  }

  if (!navigator.geolocation) {
    show("此裝置不支援定位功能。", "err");
    btn.disabled = false;
    return;
  }

  navigator.geolocation.getCurrentPosition(
    async pos => {
      const { latitude, longitude, accuracy } = pos.coords;

      // 更新原本定位資訊
      if (locationElement) {
        locationElement.textContent =
          `定位精度約 ${Math.round(accuracy)} 公尺`;
      }

      // 同步更新 Navbar 右側定位膠囊
      updateNavbarDistance(accuracy);

      try {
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

      } catch (e) {
        show(e.message, "err");

      } finally {
        btn.disabled = false;
      }
    },

    err => {
      const msg =
        err.code === 1
          ? "請允許 LINE 使用定位權限後再試一次。"
          : err.code === 3
            ? "定位逾時，請到較開闊處重試。"
            : "無法取得定位，請確認 GPS 已開啟。";

      show(msg, "err");

      if (locationElement) {
        locationElement.textContent = msg;
      }

      // 定位失敗時保留原本膠囊文字
      const navbarDistance = $("navbarDistance");

      if (navbarDistance) {
        navbarDistance.textContent = "定位失敗";
      }

      btn.disabled = false;
    },

    {
      enableHighAccuracy: true,
      timeout: 20000,
      maximumAge: 0
    }
  );
}

// 初始化 LIFF
async function init() {
  try {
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

    const me = await api("me");
    user = me.employee;

    // 保留原本 profile 區塊（若 HTML 有此元素）
    if ($("profile")) {
      $("profile").textContent = user.display_name;
    }

    if ($("inBtn")) $("inBtn").disabled = false;
    if ($("outBtn")) $("outBtn").disabled = false;
    if ($("refreshBtn")) $("refreshBtn").disabled = false;

    await loadHistory();

    const action = new URLSearchParams(location.search).get("action");

    if (action === "checkin") punch("checkin");
    if (action === "checkout") punch("checkout");

    if (action === "history" && $("history")) {
      $("history").scrollIntoView({
        behavior: "smooth"
      });
    }

  } catch (e) {
    show(e.message, "err");
    console.error("系統初始化失敗：", e);
  }
}

// 按鈕事件
if ($("inBtn")) {
  $("inBtn").addEventListener("click", () => punch("checkin"));
}

if ($("outBtn")) {
  $("outBtn").addEventListener("click", () => punch("checkout"));
}

if ($("refreshBtn")) {
  $("refreshBtn").addEventListener("click", () => {
    loadHistory().catch(e => show(e.message, "err"));
  });
}

init();
