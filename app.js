
const cfg = window.APP_CONFIG;
const $ = id => document.getElementById(id);

let user = null;
let liffReady = false;
let locationReady = false;
let punchBusy = false;
let locationBusy = false;

// ==============================
// SweetAlert2 載入與提示控制
// ==============================

let sweetAlertReady = null;

function ensureSweetAlert2() {
  if (window.Swal) return Promise.resolve();
  if (sweetAlertReady) return sweetAlertReady;

  sweetAlertReady = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/sweetalert2@11";

    script.onload = () => {
      if (window.Swal) {
        resolve();
      } else {
        reject(new Error("SweetAlert2 載入失敗。"));
      }
    };

    script.onerror = () => {
      reject(new Error("無法載入 SweetAlert2。"));
    };

    document.head.appendChild(script);
  });

  return sweetAlertReady;
}

// ==============================
// 原本頁面載入提示
// ==============================

function openLoading(message = "資料載入中，請稍候…") {
  const status = $("status");

  if (status) {
    status.textContent = message;
    status.className = "notice";
    status.dataset.loading = "true";
  }
}

function closeLoading() {
  const status = $("status");

  if (status && status.dataset.loading === "true") {
    status.textContent = "";
    status.className = "notice";
    delete status.dataset.loading;
  }
}

// ==============================
// 打卡按鈕控制
// ==============================

function setPunchButtons() {
  const disabled = !locationReady || punchBusy || locationBusy;

  if ($("inBtn")) $("inBtn").disabled = disabled;
  if ($("outBtn")) $("outBtn").disabled = disabled;
}

function show(message, type = "") {
  const statusElement = $("status");

  if (statusElement) {
    delete statusElement.dataset.loading;
  }

  if (!window.Swal) {
    const status = $("status");

    if (status) {
      status.textContent = message;
      status.className = "notice " + type;
    }

    console.log(message);
    return;
  }

  const isError = type === "err";
  const isSuccess = type === "ok";

  window.Swal.fire({
    toast: true,
    position: "top",
    icon: isError ? "error" : isSuccess ? "success" : "info",
    title: message,
    showConfirmButton: false,
    timer: isError ? 4500 : 2600,
    timerProgressBar: true
  });
}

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

  if ($("date")) {
    $("date").textContent = `${year}/${month}/${day}`;
  }

  if ($("clock")) {
    $("clock").textContent = now.toLocaleTimeString(
      "zh-TW",
      { hour12: false }
    );
  }
}

tick();
setInterval(tick, 1000);

// ==============================
// LINE 頭像與個人資料
// ==============================

function setAvatarFallback() {
  const avatar = $("navbarAvatar");

  if (avatar && avatar.parentElement) {
    avatar.parentElement.classList.add("fallback");
  }
}

async function updateNavbarProfile() {
  const avatar = $("navbarAvatar");
  const greeting = $("navbarGreeting");

  try {
    const profile = await liff.getProfile();

    if (greeting) {
      greeting.textContent = `${profile.displayName || "志工"} 你好！`;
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

  if (accuracy == null || !Number.isFinite(Number(accuracy))) {
    distanceElement.textContent = "尚未定位";
    return;
  }

  distanceElement.textContent = `${Math.round(Number(accuracy))} 公尺`;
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

function getGPSPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("此裝置不支援定位功能。"));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      position => resolve(position),
      error => reject(new Error(getLocationErrorMessage(error))),
      {
        enableHighAccuracy: true,
        timeout: 20000,
        maximumAge: 0
      }
    );
  });
}

function updateLocationDisplay(position) {
  const accuracy = position.coords.accuracy;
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

  if (retryBtn) retryBtn.disabled = true;

  openLoading("正在取得 GPS 定位，請稍候…");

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

    show(
      `定位成功！精度約 ${Math.round(position.coords.accuracy)} 公尺，現在可以簽到或簽退。`,
      "ok"
    );

    return true;

  } catch (error) {
    locationReady = false;

    const message = error.message || "定位失敗，請重新嘗試。";

    show(message, "err");

    if (locationElement) {
      locationElement.textContent = message;
    }

    updateNavbarDistance(null);

    return false;

  } finally {
    locationBusy = false;

    setPunchButtons();

    if (retryBtn) retryBtn.disabled = false;

    closeLoading();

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

  // API 最多等待 25 秒，避免無限載入
  const controller = new AbortController();

  const timeoutId = setTimeout(() => {
    controller.abort();
  }, 25000);

  let response;

  try {
    response = await fetch(
      `${cfg.SUPABASE_URL}/functions/v1/attendance-api`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ action, ...body }),
        signal: controller.signal
      }
    );

  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error(
        "伺服器回應逾時（25 秒），請檢查網路後重新整理頁面。"
      );
    }

    throw new Error(
      "連線 Supabase 失敗，請檢查網路或稍後再試。"
    );

  } finally {
    clearTimeout(timeoutId);
  }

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

  const records = Array.isArray(data.records)
    ? data.records
    : [];

  renderTotalHours(data.total_minutes || 0);

  historyElement.innerHTML = records.length
    ? records.map(r => {
        const sessions = Array.isArray(r.sessions) && r.sessions.length
          ? r.sessions
          : (r.check_in || r.check_out)
            ? [{
                check_in: r.check_in || null,
                check_out: r.check_out || null,
                duration_minutes: r.duration_minutes || 0
              }]
            : [];

        const sessionHtml = sessions.length
          ? sessions.map((session, index) => `
              <div class="record-session">
                <strong>第 ${index + 1} 段</strong>

                <span>
                  簽到 ${
                    session.check_in
                      ? new Date(session.check_in).toLocaleTimeString(
                          "zh-TW",
                          { hour12: false }
                        )
                      : "—"
                  }
                </span>

                <span>
                  簽退 ${
                    session.check_out
                      ? new Date(session.check_out).toLocaleTimeString(
                          "zh-TW",
                          { hour12: false }
                        )
                      : "尚未簽退"
                  }
                </span>

                <small>
                  ${
                    session.check_out
                      ? `服務 ${formatDuration(session.duration_minutes)}`
                      : "進行中"
                  }
                </small>
              </div>
            `).join("")
          : '<div class="record-session">尚無打卡明細</div>';

        const hasOpenSession = sessions.some(
          session => !session.check_out
        );

        const dailyMinutes = Number(r.duration_minutes) || 0;

        return `
          <div class="record">
            <div class="record-date">${r.work_date || ""}</div>

            <div class="record-times">
              ${sessionHtml}
            </div>

            <div class="record-hours">
              <strong>
                當日已完成：${formatDuration(dailyMinutes)}
              </strong>

              ${
                hasOpenSession
                  ? '<small>目前有一段服務尚未簽退</small>'
                  : ""
              }

              <small>
                截至當日累積：${formatDuration(r.cumulative_minutes)}
              </small>
            </div>
          </div>
        `;
      }).join("")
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

  const btn = kind === "checkin"
    ? $("inBtn")
    : $("outBtn");

  if (!btn) return;

  punchBusy = true;

  setPunchButtons();

  const locationElement = $("location");

  openLoading(
    kind === "checkin"
      ? "正在處理簽到，請稍候…"
      : "正在處理簽退，請稍候…"
  );

  try {
    openLoading("正在重新取得最新 GPS 定位，請稍候…");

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

    openLoading("定位完成，正在驗證定位範圍…");

    const result = await api("punch", {
      kind,
      latitude,
      longitude,
      accuracy
    });

    openLoading("打卡成功，正在更新出勤紀錄…");

    await loadHistory();

    show(
      `${kind === "checkin" ? "簽到" : "簽退"}成功！` +
      `時間：${new Date(result.record.occurred_at).toLocaleString("zh-TW")}，` +
      `距離約 ${Math.round(result.distance_m)} 公尺。` +
      `${
        result.notification_sent === false
          ? "LINE 通知未送出。"
          : "LINE 通知已送出。"
      }`,
      "ok"
    );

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

    closeLoading();
  }
}

// ==============================
// 初始化 LIFF 與系統
// ==============================

async function init() {
  openLoading("正在初始化系統…");

  // SweetAlert2 不再阻塞系統初始化。
  // CDN 載入失敗時，仍然可以正常使用原本頁面提示。
  ensureSweetAlert2().catch(error => {
    console.warn(
      "SweetAlert2 載入失敗，改用原本提示方式：",
      error
    );
  });

  locationReady = false;
  punchBusy = false;
  locationBusy = false;

  setPunchButtons();

  if ($("locationRetryBtn")) {
    $("locationRetryBtn").disabled = true;
  }

  try {
    if (!cfg || !cfg.LIFF_ID || cfg.LIFF_ID.includes("請填")) {
      throw new Error("請先設定 public/config.js 的 LIFF_ID。");
    }

    if (!cfg.SUPABASE_URL) {
      throw new Error("尚未設定 Supabase URL。");
    }

    openLoading("正在初始化 LINE…");

    await liff.init({
      liffId: cfg.LIFF_ID
    });

    if (!liff.isLoggedIn()) {
      openLoading("正在前往 LINE 登入…");

      liff.login({
        redirectUri: location.href
      });

      return;
    }

    liffReady = true;

    openLoading("正在載入使用者資料…");

    await updateNavbarProfile();

    openLoading("正在驗證 LINE 身分…");

    const me = await api("me");

    user = me.employee;

    if ($("profile") && user) {
      $("profile").textContent = user.display_name;
    }

    openLoading("正在載入出勤紀錄…");

    await loadHistory();

    if ($("refreshBtn")) {
      $("refreshBtn").disabled = false;
    }

    const gpsSuccess = await initializeLocation();

    if (!gpsSuccess) {
      console.warn(
        "GPS 尚未成功，簽到及簽退按鈕保持鎖定。"
      );
    }

    const action = new URLSearchParams(
      location.search
    ).get("action");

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

    show(
      error.message || "系統初始化失敗，請重新整理頁面。",
      "err"
    );

    console.error("系統初始化失敗：", error);

    closeLoading();

    if ($("locationRetryBtn")) {
      $("locationRetryBtn").disabled = false;
    }
  }
}

// ==============================
// 事件綁定
// ==============================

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

if ($("refreshBtn")) {
  $("refreshBtn").addEventListener("click", async () => {
    $("refreshBtn").disabled = true;

    openLoading("正在更新出勤紀錄…");

    try {
      await loadHistory();

      show("出勤紀錄已更新。", "ok");

    } catch (error) {
      show(error.message, "err");

    } finally {
      $("refreshBtn").disabled = false;

      closeLoading();
    }
  });
}

if ($("locationRetryBtn")) {
  $("locationRetryBtn").addEventListener("click", () => {
    if (punchBusy || locationBusy) return;

    initializeLocation();
  });
}

// ==============================
// 啟動系統
// ==============================

init();
