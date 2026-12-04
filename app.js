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

// ==============================
// 日期與時間
// ==============================
function tick() {
  const now = new Date();

  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");

  const dateElement = document.getElementById("date");
  const clockElement = document.getElementById("clock");

  if (dateElement) {
    dateElement.textContent = `${year}/${month}/${day}`;
  } else {
    console.error("找不到日期元素：請確認 HTML 有 id=\"date\"");
  }

  if (clockElement) {
    clockElement.textContent = now.toLocaleTimeString(
      "zh-TW",
      { hour12: false }
    );
  } else {
    console.error("找不到時間元素：請確認 HTML 有 id=\"clock\"");
  }
}

// 立即顯示日期與時間
tick();

// 每秒更新
setInterval(tick, 1000);

// ==============================
// 取得 LINE ID Token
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

  const response = await fetch(
    `${cfg.SUPABASE_URL}/functions/v1/attendance-api`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${idToken}`
      },
      body: JSON.stringify({
        action,
        ...body
      })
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
// 載入出勤紀錄
// ==============================
async function loadHistory() {
  const data = await api("history");

  $("history").innerHTML = data.records.length
    ? data.records.map(r => `
        <div class="record">
          <span>${r.work_date}</span>
          <span>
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
          </span>
        </div>
      `).join("")
    : "目前沒有出勤紀錄";
}

// ==============================
// 簽到／簽退
// ==============================
async function punch(kind) {
  const btn = kind === "checkin"
    ? $("inBtn")
    : $("outBtn");

  btn.disabled = true;

  show("正在取得 GPS 定位，請稍候…");
  $("location").textContent = "定位中…";

  if (!navigator.geolocation) {
    show("此裝置不支援定位功能。", "err");
    btn.disabled = false;
    return;
  }

  navigator.geolocation.getCurrentPosition(
    async pos => {
      const {
        latitude,
        longitude,
        accuracy
      } = pos.coords;

      $("location").textContent =
        `定位精度約 ${Math.round(accuracy)} 公尺`;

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
      $("location").textContent = msg;
      btn.disabled = false;
    },

    {
      enableHighAccuracy: true,
      timeout: 20000,
      maximumAge: 0
    }
  );
}

// ==============================
// 初始化 LIFF
// ==============================
async function init() {
  try {
    if (
      !cfg ||
      !cfg.LIFF_ID ||
      cfg.LIFF_ID.includes("請填")
    ) {
      throw new Error(
        "請先設定 public/config.js 的 LIFF_ID。"
      );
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

    // 取得個人資料
    const me = await api("me");

    user = me.employee;

    $("profile").textContent = user.display_name;

    $("inBtn").disabled = false;
    $("outBtn").disabled = false;
    $("refreshBtn").disabled = false;

    await loadHistory();

    const action = new URLSearchParams(
      location.search
    ).get("action");

    if (action === "checkin") {
      punch("checkin");
    }

    if (action === "checkout") {
      punch("checkout");
    }

    if (action === "history") {
      $("history").scrollIntoView({
        behavior: "smooth"
      });
    }

  } catch (e) {
    show(e.message, "err");
    console.error("系統初始化失敗：", e);
  }
}

// ==============================
// 按鈕事件
// ==============================
$("inBtn").addEventListener("click", () => {
  punch("checkin");
});

$("outBtn").addEventListener("click", () => {
  punch("checkout");
});

$("refreshBtn").addEventListener("click", () => {
  loadHistory().catch(e => show(e.message, "err"));
});

// 啟動
init();
