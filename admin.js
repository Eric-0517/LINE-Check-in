"use strict";

const cfg = window.APP_CONFIG;
const $ = (id) => document.getElementById(id);

let idToken = null;
let rows = [];
let isAdmin = false;

// CSV 期間累計統計
let employeeTotals = [];
let periodTotalMinutes = 0;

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
  const headerRow = document.querySelector(
    ".table-wrap thead tr, table thead tr"
  );

  if (!headerRow) return;

  const headers = [...headerRow.querySelectorAll("th")];

  if (
    headers.some(
      (th) => th.textContent.trim() === "當日服務時數"
    )
  ) {
    return;
  }

  const distanceHeader = headers.find(
    (th) => th.textContent.includes("距離")
  );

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
  employeeTotals = Array.isArray(data.employee_totals) ? data.employee_totals : [];
  periodTotalMinutes = Math.max(0, Number(stats.total_minutes) || 0);

  const statItems = [
    ["出勤人數", stats.employee_count ?? 0],
    ["已簽到", stats.checked_in ?? 0],
    ["已簽退", stats.checked_out ?? 0],
    ["區間總服務時數", formatDuration(periodTotalMinutes)],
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
        // 新版 API 每日可能有多段 sessions；舊欄位作為相容備援。
        const sessions = Array.isArray(record.sessions) && record.sessions.length
          ? record.sessions
          : (record.check_in || record.check_out)
            ? [{
                check_in: record.check_in || null,
                check_out: record.check_out || null,
                check_in_id: record.check_in_id || null,
                check_out_id: record.check_out_id || null,
                distance_m: record.distance_m ?? null,
                duration_minutes: record.duration_minutes || 0
              }]
            : [];

        const hasOpenSession = sessions.some(session => !session.check_out);
        const attendanceStatus = hasOpenSession
          ? "已簽到（進行中）"
          : sessions.some(session => session.check_out)
            ? "已簽退"
            : "未打卡";

        const checkInLines = sessions.length
          ? sessions.map((session, index) => `
              <div style="margin-bottom:6px;">
                <strong>第 ${index + 1} 段</strong><br>${fmt(session.check_in)}
              </div>
            `).join("")
          : "—";

        const checkOutLines = sessions.length
          ? sessions.map(session => `
              <div style="margin-bottom:6px;">${fmt(session.check_out)}</div>
            `).join("")
          : "—";

        const distanceValues = [...new Set(
          sessions.map(session => session.distance_m)
            .filter(value => value != null)
            .map(value => `${Math.round(Number(value))} m`)
        )];

        const distance = distanceValues.length ? distanceValues.join("<br>") : "—";

        const deleteButtons = sessions.map((session, index) => {
          const checkinButton = session.check_in_id
            ? `<button class="delete-btn"
                 data-record-id="${escapeHtml(session.check_in_id)}"
                 data-name="${escapeHtml(record.display_name)}"
                 data-date="${escapeHtml(record.work_date)}"
                 data-kind="第 ${index + 1} 段簽到">刪除第 ${index + 1} 段簽到</button>`
            : "";

          const checkoutButton = session.check_out_id
            ? `<button class="delete-btn"
                 data-record-id="${escapeHtml(session.check_out_id)}"
                 data-name="${escapeHtml(record.display_name)}"
                 data-date="${escapeHtml(record.work_date)}"
                 data-kind="第 ${index + 1} 段簽退">刪除第 ${index + 1} 段簽退</button>`
            : "";

          return checkinButton + checkoutButton;
        }).join("");

        return `
          <tr>
            <td>${escapeHtml(record.work_date)}</td>
            <td>${escapeHtml(record.display_name)}</td>
            <td>${checkInLines}</td>
            <td>${checkOutLines}</td>
            <td>${attendanceStatus}</td>
            <td>${escapeHtml(formatDuration(record.duration_minutes ?? 0))}</td>
            <td>${distance}</td>
            <td class="action-cell">
              ${deleteButtons || "—"}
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

  const dayCount = Math.floor(
    (end - start) / 86400000
  ) + 1;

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
    employeeTotals = [];
    periodTotalMinutes = 0;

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

async function exportCSV() {
  if (!isAdmin) {
    status("管理員尚未驗證，無法匯出。", true);
    return;
  }

  if (!rows.length) {
    status("目前沒有可匯出的出勤資料。", true);
    return;
  }

  const button = $("exportBtn");

  try {
    button.disabled = true;

    const startDate = $("startDate").value;
    const endDate = $("endDate").value;

    // 每位志工期間累計時數
    const totalsMap = new Map(
      employeeTotals.map(item => [
        item.employee_id,
        Math.max(0, Number(item.total_minutes) || 0)
      ])
    );

    const header = [
      "日期",
      "志工姓名",
      "簽到時間",
      "簽退時間",
      "段次／狀態",
      "當日服務時數",
      "當日服務分鐘",
      "志工期間累計服務時數",
      "志工期間累計服務分鐘",
      "距離(公尺)"
    ];

    // 出勤明細：每一段簽到／簽退各列一筆，當日總時數會在各段重複顯示。
    const data = rows.flatMap(record => {
      const sessions = Array.isArray(record.sessions) && record.sessions.length
        ? record.sessions
        : (record.check_in || record.check_out)
          ? [{
              check_in: record.check_in || null,
              check_out: record.check_out || null,
              distance_m: record.distance_m ?? null,
              duration_minutes: record.duration_minutes || 0
            }]
          : [];

      const dailyMinutes = Math.max(0, Number(record.duration_minutes) || 0);
      const totalMinutes = totalsMap.get(record.employee_id) || 0;

      if (!sessions.length) {
        return [[
          record.work_date, record.display_name, "", "", "未打卡",
          formatDuration(dailyMinutes), dailyMinutes,
          formatDuration(totalMinutes), totalMinutes, ""
        ]];
      }

      return sessions.map((session, index) => {
        const attendanceStatus = session.check_out
          ? "已簽退"
          : "已簽到（尚未簽退）";

        return [
          record.work_date,
          record.display_name,
          session.check_in ? fmt(session.check_in) : "",
          session.check_out ? fmt(session.check_out) : "",
          `第 ${index + 1} 段｜${attendanceStatus}`,
          formatDuration(dailyMinutes),
          dailyMinutes,
          formatDuration(totalMinutes),
          totalMinutes,
          session.distance_m ?? ""
        ];
      });
    });

    // 各志工期間累計統計
    const employeeSummary = [
      [],
      ["各志工期間累計服務時數"],
      ["志工姓名", "期間累計服務時數", "期間累計服務分鐘"]
    ];

    for (const item of employeeTotals) {
      const minutes = Math.max(
        0,
        Number(item.total_minutes) || 0
      );

      employeeSummary.push([
        item.display_name,
        formatDuration(minutes),
        minutes
      ]);
    }

    // 全體志工期間總計
    employeeSummary.push([
      "全體志工期間總計",
      formatDuration(periodTotalMinutes),
      periodTotalMinutes
    ]);

    const csv = [
      [`查詢期間：${startDate} 至 ${endDate}`],
      [],
      header,
      ...data,
      ...employeeSummary
    ].map(row =>
      row.map(csvCell).join(",")
    ).join("\r\n");

    // 檔案名稱
    const filename =
      `上寮社區志工出勤_${startDate}_${endDate}.csv`;

    // ------------------------------------
    // 上傳 CSV 至 Supabase 私有 Storage
    // ------------------------------------

    status("正在上傳 CSV，請稍候…");

    const result = await api("admin_export", {
      csv,
      filename,
    });

    if (!result.success || !result.download_url) {
      throw new Error("無法取得 CSV 下載連結。");
    }

    // ------------------------------------
    // 開啟外部瀏覽器
    // ------------------------------------

    status("CSV 已產生，正在開啟外部瀏覽器…");

    if (typeof liff !== "undefined" && liff.isInClient()) {
      liff.openWindow({
        url: result.download_url,
        external: true,
      });
    } else {
      // 非 LINE 環境使用新分頁
      const newWindow = window.open(
        result.download_url,
        "_blank",
        "noopener,noreferrer"
      );

      if (!newWindow) {
        // 彈出視窗被封鎖時，提供可點擊的下載連結
        const link = document.createElement("a");

        link.href = result.download_url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "點此開啟 CSV 下載";

        link.style.display = "block";
        link.style.marginTop = "10px";

        $("adminStatus").appendChild(link);
      }
    }

    status(
      `CSV 已成功產生，共 ${rows.length} 筆出勤資料。期間總服務時數：${formatDuration(periodTotalMinutes)}。`
    );

  } catch (error) {
    console.error("CSV 匯出錯誤：", error);

    status(
      "CSV 匯出失敗：" + error.message,
      true
    );

  } finally {
    button.disabled = rows.length === 0;
  }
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
      throw new Error(
        "此 LINE 帳號沒有管理員權限，無法進入後台。"
      );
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
    employeeTotals = [];
    periodTotalMinutes = 0;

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
