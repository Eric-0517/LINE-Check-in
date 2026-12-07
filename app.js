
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

// 時數計算工具

// 將分鐘轉換為「X 小時 Y 分」
function formatMinutes(minutes) {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;

  return `${hours} 小時 ${mins} 分`;
}

// 計算單日服務分鐘數
function getWorkMinutes(record) {
  if (!record.check_in || !record.check_out) {
    return 0;
  }

  const start = new Date(record.check_in).getTime();
  const end = new Date(record.check_out).getTime();

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    end <= start
  ) {
    return 0;
  }

  return Math.floor((end - start) / 60000);
}

// HTML 安全處理
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

// 建立累計時數區塊
function createTotalHoursBox() {
  const historyElement = $("history");

  if (!historyElement) {
    console.error('找不到出勤紀錄元素：id="history"');
    return;
  }

  if ($("totalHoursBox")) {
    return;
  }

  const box = document.createElement("div");

  box.id = "totalHoursBox";
  box.className = "total-hours-box";

  box.innerHTML = `
    <div class="total-hours-label">
      我的累積服務時數
    </div>

    <div id="totalHoursValue" class="total-hours-value">
      計算中...
    </div>

    <div class="total-hours-description">
      所有已完成簽到及簽退的服務時數
    </div>
  `;

  historyElement.parentNode.insertBefore(
    box,
    historyElement
  );
}

// 顯示出勤紀錄及累計時數
async function loadHistory() {
  const data = await api("history");

  if (!Array.isArray(data.records)) {
    throw new Error("出勤紀錄資料格式錯誤。");
  }

  createTotalHoursBox();

  // 由舊到新排序，計算每筆紀錄的累積時數
  const sortedRecords = [...data.records].sort((a, b) => {
    return String(a.work_date).localeCompare(
      String(b.work_date)
    );
  });

  let totalMinutes = 0;

  const recordsWithTotal = sortedRecords.map(record => {
    const workMinutes = getWorkMinutes(record);

    totalMinutes += workMinutes;

    return {
      ...record,
      workMinutes,
      cumulativeMinutes: totalMinutes
    };
  });

  // 顯示個人歷史總時數
  const totalElement = $("totalHoursValue");

  if (totalElement) {
    totalElement.textContent = formatMinutes(totalMinutes);
  }

  // 最新紀錄排在最上面
  recordsWithTotal.reverse();

  const historyElement = $("history");

  historyElement.innerHTML = recordsWithTotal.length
    ? recordsWithTotal.map(record => `
        <div class="record record-with-hours">

          <div class="record-date">
            <strong>${escapeHtml(record.work_date)}</strong>

            <span class="record-work-hours">
              ${
                record.check_in && record.check_out
                  ? `當日 ${formatMinutes(record.workMinutes)}`
                  : "尚未完成簽退"
              }
            </span>
          </div>

          <div class="record-time">
            <span>
              簽到 ${
                record.check_in
                  ? new Date(record.check_in).toLocaleTimeString(
                      "zh-TW",
                      { hour12: false }
                    )
                  : "—"
              }
            </span>

            <span>
              簽退 ${
                record.check_out
                  ? new Date(record.check_out).toLocaleTimeString(
                      "zh-TW",
                      { hour12: false }
                    )
                  : "—"
              }
            </span>
          </div>

          <div class="record-cumulative">
            <span>截至當日累積</span>
            <strong>
              ${formatMinutes(record.cumulativeMinutes)}
            </strong>
          </div>

        </div>
      `).join("")
    : "目前沒有出勤紀錄";
}

// 取得 LINE ID Token
function getCurrentIdToken() {
  if (!liffReady || !liff.isLoggedIn()) {
    throw new Error(
      "LINE 尚未登入，請重新開啟打卡頁面。"
    );
  }

  const token = liff.getIDToken();

  if (!token) {
    throw new Error(
      "無法取得 LINE ID Token，請重新登入。"
    );
  }

  return token;
}

// API 呼叫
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

// 簽到／簽退
async function punch(kind) {
  const btn = kind === "checkin"
    ? $("inBtn")
    : $("outBtn");

  if (!btn) return;

  btn.disabled = true;

  show("正在取得 GPS 定位，請稍候…");

  if ($("location")) {
    $("location").textContent = "定位中…";
  }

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

      if ($("location")) {
        $("location").textContent =
          `定位精度約 ${Math.round(accuracy)} 公尺`;
      }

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

        // 更新出勤紀錄及累計時數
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

      if ($("location")) {
        $("location").textContent = msg;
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

    if ($("profile")) {
      $("profile").textContent = user.display_name;
    }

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
