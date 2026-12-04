
"use strict";

const cfg = window.APP_CONFIG;
const $ = (id) => document.getElementById(id);

let idToken = null;
let rows = [];
let isAdmin = false;

// ========================================
// 1. 狀態訊息
// ========================================

function status(message, isError = false) {
  const el = $("adminStatus");

  el.textContent = message;
  el.className = "notice " + (isError ? "err" : "ok");
}

// ========================================
// 2. API 請求
// ========================================

async function api(action, body = {}) {
  if (!idToken) {
    throw new Error("尚未取得 LINE 登入憑證。");
  }

  const headers = {
    "Content-Type": "application/json",
    "Authorization": `Bearer ${idToken}`,
  };

  // Supabase anon key（若 config.js 有設定）
  if (cfg.SUPABASE_ANON_KEY) {
    headers.apikey = cfg.SUPABASE_ANON_KEY;
  }

  const response = await fetch(
    `${cfg.SUPABASE_URL}/functions/v1/attendance-api`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        action,
        ...body,
      }),
    }
  );

  const data = await response.json().catch(() => ({
    error: "伺服器回應格式錯誤。",
  }));

  if (!response.ok) {
    throw new Error(data.error || `API 請求失敗（HTTP ${response.status}）`);
  }

  return data;
}

// ========================================
// 3. HTML 安全處理
// ========================================

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);
}

// ========================================
// 4. 時間格式
// ========================================

function fmt(value) {
  if (!value) return "—";

  return new Date(value).toLocaleTimeString("zh-TW", {
    timeZone: "Asia/Taipei",
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

// ========================================
// 5. 顯示統計及出勤資料
// ========================================

function render(data) {
  rows = Array.isArray(data.records) ? data.records : [];

  const stats = data.stats || {};

  $("stats").innerHTML = [
    ["員工數", stats.employee_count ?? 0],
    ["已簽到", stats.checked_in ?? 0],
    ["已簽退", stats.checked_out ?? 0],
  ].map(([label, value]) => `
    <div class="stat">
      <small>${escapeHtml(label)}</small>
      <strong>${Number(value)}</strong>
    </div>
  `).join("");

  $("rows").innerHTML = rows.length
    ? rows.map((record) => {
        const checkIn = record.check_in;
        const checkOut = record.check_out;

        const attendanceStatus = checkOut
          ? "已簽退"
          : checkIn
            ? "已簽到"
            : "未打卡";

        const distance = record.distance_m == null
          ? "—"
          : `${Math.round(Number(record.distance_m))} m`;

        return `
          <tr>
            <td>${escapeHtml(record.display_name)}</td>
            <td>${fmt(checkIn)}</td>
            <td>${fmt(checkOut)}</td>
            <td>${attendanceStatus}</td>
            <td>${escapeHtml(distance)}</td>
          </tr>
        `;
      }).join("")
    : '<tr><td colspan="5">此日期沒有員工資料</td></tr>';

  $("exportBtn").disabled = rows.length === 0;
}

// ========================================
// 6. 查詢每日出勤
// ========================================

async function load() {
  if (!isAdmin) return;

  const date = $("date").value;

  if (!date) {
    status("請先選擇查詢日期。", true);
    return;
  }

  $("loadBtn").disabled = true;
  $("exportBtn").disabled = true;

  try {
    status("正在查詢出勤資料…");

    const data = await api("admin_daily", {
      date,
    });

    render(data);
    status(`查詢完成，共 ${rows.length} 筆員工資料。`);

  } catch (error) {
    status(error.message, true);
  } finally {
    $("loadBtn").disabled = false;
  }
}

// ========================================
// 7. CSV 安全處理
// ========================================

function csvCell(value) {
  let text = String(value ?? "");

  // 防止試算表將內容當成公式執行
  if (/^[\s\u0000-\u001f]*[=+\-@]/.test(text)) {
    text = "'" + text;
  }

  return `"${text.replace(/"/g, '""')}"`;
}

// ========================================
// 8. 匯出 CSV
// ========================================

function exportCSV() {
  if (!isAdmin || rows.length === 0) return;

  const header = [
    "員工",
    "日期",
    "簽到時間",
    "簽退時間",
    "狀態",
    "距離(公尺)",
  ];

  const data = rows.map((record) => [
    record.display_name,
    record.work_date,
    record.check_in ? fmt(record.check_in) : "",
    record.check_out ? fmt(record.check_out) : "",
    record.check_out
      ? "已簽退"
      : record.check_in
        ? "已簽到"
        : "未打卡",
    record.distance_m ?? "",
  ]);

  const csv = [
    header,
    ...data,
  ].map((row) =>
    row.map(csvCell).join(",")
  ).join("\r\n");

  const blob = new Blob(
    ["\ufeff" + csv],
    { type: "text/csv;charset=utf-8" }
  );

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = `attendance-${$("date").value}.csv`;

  document.body.appendChild(link);
  link.click();
  link.remove();

  URL.revokeObjectURL(url);
}

// ========================================
// 9. 管理員權限驗證
// ========================================

async function initializeAdmin() {
  try {
    if (!cfg) {
      throw new Error("找不到 APP_CONFIG，請檢查 config.js。");
    }

    if (!cfg.SUPABASE_URL) {
      throw new Error("尚未設定 SUPABASE_URL。");
    }

    if (!cfg.LIFF_ID || cfg.LIFF_ID.includes("請填")) {
      throw new Error("請先設定正確的 LIFF_ID。");
    }

    status("正在初始化 LINE LIFF…");

    await liff.init({
      liffId: cfg.LIFF_ID,
    });

    if (!liff.isLoggedIn()) {
      status("尚未登入 LINE，正在前往登入…");

      liff.login({
        redirectUri: location.href,
      });

      return;
    }

    idToken = liff.getIDToken();

    if (!idToken) {
      throw new Error(
        "無法取得 LINE ID Token，請確認 LIFF 已啟用 openid scope。"
      );
    }

    status("正在驗證管理員權限…");

    const result = await api("me");

    if (!result.employee) {
      throw new Error("無法取得員工資料。");
    }

    if (result.employee.role !== "admin") {
      isAdmin = false;
      throw new Error("此 LINE 帳號沒有管理員權限，無法進入後台。");
    }

    // 管理員驗證成功
    isAdmin = true;

    status(
      `管理員驗證成功，歡迎 ${result.employee.display_name || "管理員"}。`
    );

    $("date").value = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Taipei",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

    $("loadBtn").disabled = false;

    // 自動查詢今天的出勤資料
    await load();

  } catch (error) {
    isAdmin = false;

    rows = [];
    $("loadBtn").disabled = true;
    $("exportBtn").disabled = true;

    status(error.message || "管理員驗證失敗。", true);
  }
}

// ========================================
// 10. 事件綁定
// ========================================

$("loadBtn").addEventListener("click", load);

$("exportBtn").addEventListener("click", exportCSV);

// ========================================
// 11. 啟動
// ========================================

initializeAdmin();
