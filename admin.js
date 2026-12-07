"use strict";

const cfg = window.APP_CONFIG;
const $ = (id) => document.getElementById(id);

let idToken = null;
let rows = [];
let isAdmin = false;

// 1. 狀態訊息

function status(message, isError = false) {
  const el = $("adminStatus");
  if (!el) return;

  el.textContent = message;
  el.className = "notice " + (isError ? "err" : "ok");
}

// 2. API 請求

async function api(action, body = {}) {
  if (!idToken) {
    throw new Error("尚未取得 LINE 登入憑證。");
  }

  const headers = {
    "Content-Type": "application/json",
    "Authorization": `Bearer ${idToken}`,
  };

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
    throw new Error(
      data.error || `API 請求失敗（HTTP ${response.status}）`
    );
  }

  return data;
}

// 3. HTML 安全處理

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);
}

// 4. 時間格式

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

// 分鐘轉換為「X 小時 Y 分鐘」
function formatDuration(minutes) {
  const total = Math.max(0, Math.floor(Number(minutes) || 0));
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  if (hours === 0) return `${mins} 分鐘`;
  if (mins === 0) return `${hours} 小時`;
  return `${hours} 小時 ${mins} 分鐘`;
}

// 確保表格有「當日服務時數」欄位
function ensureDurationColumn() {
  const headerRow = document.querySelector(".table-wrap thead tr, table thead tr");
  if (!headerRow) return;

  const headers = [...headerRow.querySelectorAll("th")];

  if (headers.some((th) => th.textContent.trim() === "當日服務時數")) {
    return;
  }

  const distanceHeader = headers.find((th) => th.textContent.includes("距離"));

  const th = document.createElement("th");
  th.textContent = "當日服務時數";

  if (distanceHeader) {
    headerRow.insertBefore(th, distanceHeader);
  } else {
    headerRow.appendChild(th);
  }
}

// 5. 日期格式
function todayTaiwan() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

// 6. 統計及資料顯示

function render(data) {
  rows = Array.isArray(data.records) ? data.records : [];

  const stats = data.stats || {};

  const employeeTotals = Array.isArray(data.employee_totals)
    ? data.employee_totals
    : [];

  const statItems = [
    ["出勤人數", stats.employee_count ?? 0],
    ["已簽到", stats.checked_in ?? 0],
    ["已簽退", stats.checked_out ?? 0],
    ["區間總服務時數", formatDuration(stats.total_minutes ?? 0)],
  ];

  $("stats").innerHTML = statItems.map(([label, value]) => `
    <div class="stat">
      <small>${escapeHtml(label)}</small>
      <strong>${escapeHtml(value)}</strong>
    </div>
  `).join("");

  if (employeeTotals.length) {
    $("stats").insertAdjacentHTML("beforeend", `
      <div class="stat" style="grid-column: 1 / -1; text-align: left;">
        <small>各志工區間累計服務時數</small>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;margin-top:10px;">
          ${employeeTotals.map((item) => `
            <div style="display:flex;justify-content:space-between;gap:12px;padding:8px 10px;background:#f1f5f9;border-radius:8px;">
              <span>${escapeHtml(item.display_name)}</span>
              <strong>${escapeHtml(formatDuration(item.total_minutes))}</strong>
            </div>
          `).join("")}
        </div>
      </div>
    `);
  }

  ensureDurationColumn();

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

        const duration = formatDuration(record.duration_minutes ?? 0);

        const deleteCheckin = record.check_in_id
          ? `<button class="delete-btn"
               data-record-id="${escapeHtml(record.check_in_id)}"
               data-name="${escapeHtml(record.display_name)}"
               data-date="${escapeHtml(record.work_date)}"
               data-kind="簽到">刪除簽到</button>`
          : "";

        const deleteCheckout = record.check_out_id
          ? `<button class="delete-btn"
               data-record-id="${escapeHtml(record.check_out_id)}"
               data-name="${escapeHtml(record.display_name)}"
               data-date="${escapeHtml(record.work_date)}"
               data-kind="簽退">刪除簽退</button>`
          : "";

        return `
          <tr>
            <td>${escapeHtml(record.work_date)}</td>
            <td>${escapeHtml(record.display_name)}</td>
            <td>${fmt(checkIn)}</td>
            <td>${fmt(checkOut)}</td>
            <td>${attendanceStatus}</td>
            <td>${escapeHtml(duration)}</td>
            <td>${escapeHtml(distance)}</td>
            <td class="action-cell">
              ${deleteCheckin}
              ${deleteCheckout}
              ${!deleteCheckin && !deleteCheckout ? "—" : ""}
            </td>
          </tr>
        `;
      }).join("")
    : '<tr><td colspan="8">此日期區間沒有出勤紀錄</td></tr>';

  $("exportBtn").disabled = rows.length === 0;
}

// 7. 日期區間查詢

async function load() {
  if (!isAdmin) return;

  const startDate = $("startDate").value;
  const endDate = $("endDate").value;

  if (!startDate || !endDate) {
    status("請選擇開始日期及結束日期。", true);
    return;
  }

  if (startDate > endDate) {
    status("開始日期不能晚於結束日期。", true);
    return;
  }

  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);

  const dayCount = Math.floor((end - start) / 86400000) + 1;

  if (dayCount > 366) {
    status("單次最多查詢 366 天，請縮小日期區間。", true);
    return;
  }

  $("loadBtn").disabled = true;
  $("exportBtn").disabled = true;

  try {
    status("正在查詢出勤資料…");

    const data = await api("admin_range", {
      start_date: startDate,
      end_date: endDate,
    });

    render(data);

    status(
      `查詢完成：${startDate} 至 ${endDate}，共 ${rows.length} 筆出勤資料。`
    );

  } catch (error) {
    rows = [];

    $("rows").innerHTML =
      `<tr><td colspan="8">${escapeHtml(error.message)}</td></tr>`;

    $("stats").innerHTML = "";
    status(error.message, true);

  } finally {
    $("loadBtn").disabled = false;
  }
}

// 8. 刪除單筆出勤資料

async function deleteRecord(recordId, name, date, kind) {
  if (!isAdmin) return;

  const confirmed = window.confirm(
    `確定要刪除這筆出勤資料嗎？\n\n` +
    `志工：${name}\n` +
    `日期：${date}\n` +
    `紀錄：${kind}\n\n` +
    `刪除後無法復原！`
  );

  if (!confirmed) return;

  try {
    status(`正在刪除 ${name} 的${kind}紀錄…`);

    const buttons = document.querySelectorAll(".delete-btn");

    buttons.forEach(button => {
      button.disabled = true;
    });

    await api("admin_delete", {
      record_id: recordId,
    });

    status(`${name} 的${kind}紀錄已刪除。`);

    // 重新載入目前日期區間
    await load();

  } catch (error) {
    status(error.message, true);

    document.querySelectorAll(".delete-btn").forEach(button => {
      button.disabled = false;
    });
  }
}

// 9. CSV 安全處理

function csvCell(value) {
  let text = String(value ?? "");

  if (/^[\s\u0000-\u001f]*[=+\-@]/.test(text)) {
    text = "'" + text;
  }

  return `"${text.replace(/"/g, '""')}"`;
}

// 10. 匯出 CSV

function exportCSV() {
  if (!isAdmin || rows.length === 0) return;

  const header = [
    "日期",
    "志工姓名",
    "簽到時間",
    "簽退時間",
    "狀態",
    "當日服務時數",
    "當日服務分鐘",
    "距離(公尺)",
  ];

  const data = rows.map((record) => [
    record.work_date,
    record.display_name,
    record.check_in ? fmt(record.check_in) : "",
    record.check_out ? fmt(record.check_out) : "",
    record.check_out
      ? "已簽退"
      : record.check_in
        ? "已簽到"
        : "未打卡",
    formatDuration(record.duration_minutes ?? 0),
    Math.max(0, Number(record.duration_minutes) || 0),
    record.distance_m ?? "",
  ]);

  const csv = [
    header,
    ...data,
  ].map(row =>
    row.map(csvCell).join(",")
  ).join("\r\n");

  const blob = new Blob(
    ["\ufeff" + csv],
    { type: "text/csv;charset=utf-8" }
  );

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download =
    `attendance-${$("startDate").value}-${$("endDate").value}.csv`;

  document.body.appendChild(link);
  link.click();
  link.remove();

  URL.revokeObjectURL(url);
}

// 11. 管理員權限驗證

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
      throw new Error("無法取得志工資料。");
    }

    if (result.employee.role !== "admin") {
      throw new Error("此 LINE 帳號沒有管理員權限，無法進入後台。");
    }

    isAdmin = true;

    status(
      `管理員驗證成功，歡迎 ${result.employee.display_name || "管理員"}。`
    );

    const today = todayTaiwan();

    $("startDate").value = today;
    $("endDate").value = today;

    $("loadBtn").disabled = false;

    await load();

  } catch (error) {
    isAdmin = false;
    rows = [];

    $("loadBtn").disabled = true;
    $("exportBtn").disabled = true;

    $("rows").innerHTML =
      '<tr><td colspan="8">無法載入資料</td></tr>';

    status(error.message || "管理員驗證失敗。", true);
  }
}

// 12. 事件綁定

$("loadBtn").addEventListener("click", load);

$("exportBtn").addEventListener("click", exportCSV);

// 使用事件委派處理動態產生的刪除按鈕
$("rows").addEventListener("click", (event) => {
  const button = event.target.closest(".delete-btn");

  if (!button) return;

  deleteRecord(
    button.dataset.recordId,
    button.dataset.name,
    button.dataset.date,
    button.dataset.kind
  );
});

// 13. 啟動
initializeAdmin();
