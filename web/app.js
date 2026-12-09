(() => {
  "use strict";

  const FONT_SANS = "'Be Vietnam Pro', -apple-system, sans-serif";
  const FONT_MONO = "'JetBrains Mono', monospace";

  function getPalette() {
    const dark = document.documentElement.dataset.theme === "dark";
    return dark
      ? {
          text: "#F8FAFC",
          sub: "#CBD5E1",
          muted: "#94A3B8",
          grid: "rgba(148, 163, 184, 0.14)",
          axis: "#394764",
          brand: "#F43F5E",
          teal: "#14B8A6",
          amber: "#F59E0B",
          slate: "#94A3B8",
          red: "#FB7185",
          tooltipBg: "#090B10",
        }
      : {
          text: "#111827",
          sub: "#374151",
          muted: "#6B7280",
          grid: "#E5E7EB",
          axis: "#D1D5DB",
          brand: "#9F1239",
          teal: "#0F766E",
          amber: "#B45309",
          slate: "#64748B",
          red: "#B91C1C",
          tooltipBg: "#141619",
        };
  }
  let PALETTE = getPalette();
  let IS_FIRST_PREDICT = true;

  const TAB_HEADINGS = {
    "tab-live": "Chấm Điểm Xác Suất Mua Hàng Thời Gian Thực & Kịch Bản AEON Eshop",
    "tab-batch": "Chấm Điểm Hàng Loạt Tệp CSV & Trích Xuất Danh Sách Tầng Ấm",
    "tab-roi": "Mô Phỏng Lợi Nhuận, Chống Tự Đốt Biên Lợi Nhuận & Điểm Hòa Vốn",
    "tab-evidence": "Đối Sánh Thực Nghiệm 6 Mô Hình Học Máy & Giải Thích Hộp Trắng",
  };

  const FEATURE_KEYS = [
    "Administrative", "Administrative_Duration",
    "Informational", "Informational_Duration",
    "ProductRelated", "ProductRelated_Duration",
    "BounceRates", "ExitRates", "PageValues", "SpecialDay",
    "Month", "VisitorType", "Weekend",
    "TrafficType", "OperatingSystems", "Browser", "Region",
  ];

  let OVERVIEW = null;
  let BATCH_DATA = [];
  let BATCH_FILTER = "ALL";
  let EV_CURVE_MODE = "pr";
  let EV_ABL_MODE = "imb";
  let EV_PERM_MODE = "full";

  const CHARTS = {};

  function getChart(domId) {
    const el = document.getElementById(domId);
    if (!el || typeof echarts === "undefined") return null;
    if (!CHARTS[domId]) {
      CHARTS[domId] = echarts.init(el, null, { renderer: "canvas" });
    }
    return CHARTS[domId];
  }

  function fmtUsd(v) {
    const sign = v >= 0 ? "+" : "-";
    return `${sign}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`;
  }

  function resizeAllCharts() {
    Object.values(CHARTS).forEach((ch) => ch && ch.resize());
  }

  // =========================================================================
  // NAVIGATION
  // =========================================================================
  let ACTIVE_TAB_ID = "tab-live";
  let ROI_INITIALIZED = false;
  let EVIDENCE_INITIALIZED = false;

  function switchTab(tabId) {
    if (tabId === ACTIVE_TAB_ID) return;
    ACTIVE_TAB_ID = tabId;

    document.querySelectorAll(".nav-btn").forEach((b) =>
      b.classList.toggle("active", b.dataset.tab === tabId)
    );
    document.querySelectorAll(".tab-pane").forEach((p) => {
      const isTarget = p.id === tabId;
      p.classList.toggle("active", isTarget);
    });

    const headingEl = document.getElementById("topHeading");
    if (headingEl) {
      headingEl.textContent = TAB_HEADINGS[tabId] || TAB_HEADINGS["tab-live"];
      headingEl.classList.remove("heading-swap");
      void headingEl.offsetWidth;
      headingEl.classList.add("heading-swap");
    }

    window.scrollTo({ top: 0, behavior: "smooth" });

    requestAnimationFrame(() => {
      if (tabId === "tab-batch" && BATCH_DATA.length === 0) executeBatchRequest("sample_test");
      if (tabId === "tab-roi" && !ROI_INITIALIZED) {
        ROI_INITIALIZED = true;
        triggerRoiSimulation();
      }
      if (tabId === "tab-evidence" && !EVIDENCE_INITIALIZED) {
        EVIDENCE_INITIALIZED = true;
        renderEvidenceTab();
      }
      requestAnimationFrame(() => resizeAllCharts());
    });
  }

  // =========================================================================
  // TAB 01: LIVE SCORING & AEON ESHOP PoC
  // =========================================================================
  function renderPresets() {
    const mount = document.getElementById("presetContainer");
    if (!OVERVIEW || !OVERVIEW.presets) return;
    mount.innerHTML = OVERVIEW.presets
      .map(
        (p, idx) => `
      <button class="preset-card ${idx === 0 ? "active" : ""}" data-idx="${idx}" type="button">
        <div class="pc-tag">${p.tag.replace("Kịch bản PoC ", "Kịch bản ")}</div>
        <div class="pc-title">${p.title}</div>
      </button>`
      )
      .join("");

    mount.querySelectorAll(".preset-card").forEach((btn) => {
      btn.addEventListener("click", () => {
        mount.querySelectorAll(".preset-card").forEach((x) => x.classList.remove("active"));
        btn.classList.add("active");
        const p = OVERVIEW.presets[Number(btn.dataset.idx)];
        fillSessionForm(p.session, p.cart_vnd);
        runSinglePredict();
      });
    });
  }

  function fillSessionForm(sess, cartVnd) {
    FEATURE_KEYS.forEach((k) => {
      const el = document.getElementById(`f_${k}`);
      if (el && sess[k] !== undefined) {
        el.value = String(sess[k]);
      }
    });
    if (cartVnd !== undefined) {
      document.getElementById("f_cart_vnd").value = String(cartVnd);
    }
  }

  function readSessionForm() {
    const session = {};
    FEATURE_KEYS.forEach((k) => {
      const el = document.getElementById(`f_${k}`);
      if (!el) return;
      if (k === "Month" || k === "VisitorType") {
        session[k] = el.value;
      } else {
        session[k] = Number(el.value);
      }
    });
    const cart_vnd = Number(document.getElementById("f_cart_vnd").value || 0);
    return { session, cart_vnd };
  }

  async function runSinglePredict() {
    const payload = readSessionForm();
    const res = await fetch("/api/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();

    document.getElementById("outLatencyPill").textContent = `${data.latency_ms.toFixed(0)} ms`;
    document.getElementById("outStageName").textContent = data.stage_label;
    document.getElementById("outProbFull").textContent = `${data.prob_full_pct.toFixed(2)}%`;
    document.getElementById("outProbEarly").textContent = `${data.prob_early_pct.toFixed(2)}%`;
    document.getElementById("outProbLr").textContent = `${data.prob_lr_pct.toFixed(2)}%`;

    const badge = document.getElementById("outTierBadge");
    badge.textContent = data.tier_label;
    badge.className =
      "badge " +
      (data.tier_key === "HOT"
        ? "badge-hot"
        : data.tier_key === "WARM"
        ? "badge-warm"
        : "badge-cold");

    const box = document.getElementById("outDecisionBox");
    box.className = `decision-callout ${data.tier_key}`;
    document.getElementById("outHeadline").textContent = data.headline;
    document.getElementById("outCostVnd").textContent =
      data.promo_cost_vnd > 0
        ? `Voucher: ${data.promo_cost_vnd.toLocaleString("vi-VN")}đ`
        : "Voucher: 0đ";
    document.getElementById("outActionText").textContent = data.action_aeon;

    renderLiveGauge(data.prob_active_pct);
    renderLiveContributions(data.top_contributions || []);

    if (window.KineticMotion) {
      window.KineticMotion.rollNumber(document.getElementById("outProbFull"), data.prob_full_pct, { decimals: 2, suffix: "%" });
      window.KineticMotion.rollNumber(document.getElementById("outProbEarly"), data.prob_early_pct, { decimals: 2, suffix: "%" });
      window.KineticMotion.rollNumber(document.getElementById("outProbLr"), data.prob_lr_pct, { decimals: 2, suffix: "%" });

      if (IS_FIRST_PREDICT) {
        IS_FIRST_PREDICT = false;
      } else {
        const scoreBox = document.querySelector(".score-summary-box");
        window.KineticMotion.triggerPulse(scoreBox, data.tier_key);
        const rect = scoreBox ? scoreBox.getBoundingClientRect() : null;
        const cx = rect ? rect.left + rect.width * 0.5 : window.innerWidth * 0.7;
        const cy = rect ? rect.top + rect.height * 0.45 : 260;

        if (data.tier_key === "WARM") {
          window.KineticMotion.showToast(
            "WARM",
            "MỤC TIÊU TỐI ƯU ROI • TẦNG ẤM",
            "PHÁT HIỆN KHÁCH LƯỠNG LỰ — KÍCH HOẠT VOUCHER FREESHIP",
            `Xác suất ${data.prob_active_pct.toFixed(2)}% • ${data.promo_cost_vnd > 0 ? "Voucher " + data.promo_cost_vnd.toLocaleString("vi-VN") + "đ" : "Nhắc Freeship + Live Chat"}`
          );
          window.KineticMotion.fireSubtleBurst(cx, cy, "WARM", 22);
        } else if (data.tier_key === "HOT") {
          window.KineticMotion.showToast(
            "HOT",
            "CHỐNG TỰ ĐỐT BIÊN LỢI NHUẬN • TẦNG NÓNG",
            "KHÓA GIẢM GIÁ SÂU — BẬT THANH TOÁN 1 CHẠM",
            `Xác suất ${data.prob_active_pct.toFixed(2)}% • Tiết kiệm 0đ Voucher, giữ trọn biên lãi gộp`
          );
          window.KineticMotion.fireSubtleBurst(cx, cy, "HOT", 18);
        }
      }
    }
  }

  function renderLiveGauge(probPct) {
    const ch = getChart("chartLiveGauge");
    if (!ch) return;
    ch.setOption({
      series: [
        {
          type: "gauge",
          startAngle: 200,
          endAngle: -20,
          min: 0,
          max: 100,
          splitNumber: 4,
          radius: "98%",
          center: ["50%", "68%"],
          axisLine: {
            lineStyle: {
              width: 15,
              color: [
                [0.35, "#CBD5E1"],
                [0.65, "#D97706"],
                [1.0, "#0F766E"],
              ],
            },
          },
          pointer: {
            length: "54%",
            width: 5,
            offsetCenter: [0, "-12%"],
            itemStyle: { color: PALETTE.text },
          },
          axisTick: { show: false },
          splitLine: { distance: -15, length: 15, lineStyle: { color: "#FFFFFF", width: 2.5 } },
          axisLabel: {
            color: PALETTE.muted,
            distance: -24,
            fontSize: 10,
            fontFamily: FONT_MONO,
            formatter: (v) => (v === 0 || v === 50 || v === 100 ? `${v}%` : ""),
          },
          title: { show: false },
          detail: {
            valueAnimation: true,
            formatter: "{value}%",
            color: PALETTE.text,
            fontFamily: FONT_MONO,
            fontSize: 27,
            fontWeight: 700,
            offsetCenter: [0, "22%"],
          },
          data: [{ value: Number(probPct.toFixed(2)) }],
        },
      ],
    });
  }

  function renderLiveContributions(items) {
    const ch = getChart("chartLiveContrib");
    if (!ch) return;
    const rows = items.slice(0, 6).reverse();
    const vals = rows.map((d) => d.log_odds);
    const minV = Math.min(0, ...vals);
    const maxV = Math.max(0, ...vals);
    const span = Math.max(0.4, maxV - minV);

    ch.setOption(
      {
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          backgroundColor: PALETTE.tooltipBg,
          textStyle: { color: "#F9FAFB", fontFamily: FONT_MONO, fontSize: 11.5 },
          formatter: (ps) => {
            const r = rows[ps[0].dataIndex];
            return `<strong>${r.feature}</strong><br/>β = ${r.beta >= 0 ? "+" : ""}${r.beta}<br/>Log-Odds: <strong>${r.log_odds >= 0 ? "+" : ""}${r.log_odds}</strong>`;
          },
        },
        grid: { left: 148, right: 48, top: 6, bottom: 20 },
        xAxis: {
          type: "value",
          min: Number((minV - span * 0.24).toFixed(2)),
          max: Number((maxV + span * 0.26).toFixed(2)),
          splitLine: { lineStyle: { color: PALETTE.grid, type: "dashed" } },
          axisLabel: { color: PALETTE.muted, fontFamily: FONT_MONO, fontSize: 10 },
        },
        yAxis: {
          type: "category",
          data: rows.map((r) => (r.feature.length > 20 ? r.feature.slice(0, 19) + "…" : r.feature)),
          axisTick: { show: false },
          axisLine: { lineStyle: { color: PALETTE.axis } },
          axisLabel: { color: PALETTE.sub, fontFamily: FONT_MONO, fontSize: 11 },
        },
        series: [
          {
            type: "bar",
            barMaxWidth: 14,
            data: rows.map((r) => ({
              value: r.log_odds,
              itemStyle: {
                color: r.log_odds >= 0 ? PALETTE.teal : PALETTE.red,
                borderRadius: r.log_odds >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4],
              },
              label: {
                show: true,
                position: r.log_odds >= 0 ? "right" : "left",
                color: PALETTE.text,
                fontFamily: FONT_MONO,
                fontSize: 10.5,
                formatter: () => `${r.log_odds >= 0 ? "+" : ""}${r.log_odds.toFixed(2)}`,
              },
            })),
          },
        ],
      },
      true
    );
  }

  function renderAeonReferenceTable() {
    const rows = (OVERVIEW && OVERVIEW.tables && OVERVIEW.tables.aeon_poc) || [];
    const mount = document.getElementById("tblAeonPocMount");
    if (!rows.length) return;
    mount.innerHTML = `<table class="data-tbl">
      <thead>
        <tr>
          <th>Kịch Bản Mô Phỏng (AEON Eshop PoC)</th>
          <th>Tầng Suy Luận</th>
          <th class="num">Xác Suất Active</th>
          <th class="num">Full-Model</th>
          <th>Phân Tầng</th>
          <th class="num">Voucher</th>
          <th>Hành Động Khuyến Nghị</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map((r) => {
            const tier = String(r["Phân tầng Khách hàng"] || "");
            const cls = tier.includes("Nóng")
              ? "badge-hot"
              : tier.includes("Ấm")
              ? "badge-warm"
              : "badge-cold";
            return `<tr>
              <td class="strong">${r["Kịch bản Mô phỏng Chuyển giao (AEON Eshop PoC)"]}</td>
              <td class="mono">${r["Tầng Suy luận Thời gian thực"]}</td>
              <td class="num strong">${Number(r["Xác suất Mua Active (%)"]).toFixed(2)}%</td>
              <td class="num">${Number(r["Tham chiếu Full-Model gán PV=0/thực (%)"]).toFixed(2)}%</td>
              <td><span class="badge ${cls}">${tier}</span></td>
              <td class="num strong">${r["Chi phí Voucher Trực tiếp (VNĐ)"]}</td>
              <td>${r["Kịch bản Can thiệp Gợi ý (AEON Eshop PoC)"]}</td>
            </tr>`;
          })
          .join("")}
      </tbody>
    </table>`;
  }

  // =========================================================================
  // TAB 02: BATCH SCORING
  // =========================================================================
  async function executeBatchRequest(mode, csvText = null) {
    const res = await fetch("/api/batch-score", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode, csv_text: csvText }),
    });
    const data = await res.json();
    BATCH_DATA = data.rows || [];
    const s = data.summary;

    document.getElementById("bkTotal").textContent = s.total_rows.toLocaleString("en-US");
    document.getElementById("bkStageSplit").textContent = `S1: ${s.early_stage_rows.toLocaleString("en-US")} | S2: ${s.full_stage_rows.toLocaleString("en-US")}`;
    document.getElementById("bkLatency").textContent = `Hoàn tất trong ${s.elapsed_ms} ms`;

    document.getElementById("bkHot").textContent = s.hot_count.toLocaleString("en-US");
    document.getElementById("bkHotPct").textContent = `${s.hot_pct.toFixed(1)}% Traffic`;
    document.getElementById("bkHotNote").textContent = s.has_actual && s.hot_cr_pct !== null
      ? `Đơn thực: ${s.hot_actual_orders} • CR ${s.hot_cr_pct.toFixed(1)}% • 0đ Voucher`
      : "Thanh toán 1 chạm • 0đ Voucher";

    document.getElementById("bkWarm").textContent = s.warm_count.toLocaleString("en-US");
    document.getElementById("bkWarmPct").textContent = `${s.warm_pct.toFixed(1)}% Traffic`;
    document.getElementById("bkBudget").textContent = s.has_actual && s.warm_cr_pct !== null
      ? `Đơn thực: ${s.warm_actual_orders} (CR ${s.warm_cr_pct.toFixed(1)}%) • $${s.est_promo_budget_usd.toLocaleString("en-US")}`
      : `Ngân sách dự kiến: $${s.est_promo_budget_usd.toLocaleString("en-US")}`;

    document.getElementById("bkCold").textContent = s.cold_count.toLocaleString("en-US");
    document.getElementById("bkColdPct").textContent = `${s.cold_pct.toFixed(1)}% Traffic`;
    document.getElementById("bkColdNote").textContent = s.has_actual && s.cold_cr_pct !== null
      ? `Đơn thực: ${s.cold_actual_orders} • CR chỉ ${s.cold_cr_pct.toFixed(2)}%`
      : "Ngừng quảng cáo trả phí";

    document.getElementById("bkAvgProb").textContent = `${s.avg_prob_pct.toFixed(2)}%`;
    const s1Pct = s.total_rows ? (s.early_stage_rows / s.total_rows * 100).toFixed(1) : "0.0";
    const s2Pct = s.total_rows ? (s.full_stage_rows / s.total_rows * 100).toFixed(1) : "0.0";
    document.getElementById("bkStageRatio").textContent = `Stage 1 (PV=0): ${s1Pct}% • Stage 2 (PV>0): ${s2Pct}%`;

    if (s.has_actual && s.hot_actual_orders !== null) {
      const cap = s.hot_actual_orders + s.warm_actual_orders;
      const totOrd = cap + s.cold_actual_orders;
      const capPct = totOrd > 0 ? (cap / totOrd * 100).toFixed(1) : "0.0";
      document.getElementById("bkCapturedOrders").textContent = `${cap} / ${totOrd}`;
      document.getElementById("bkCapturedNote").textContent = `Bắt trúng ${capPct}% tổng đơn thực tế`;
    } else {
      document.getElementById("bkCapturedOrders").textContent = "N/A";
      document.getElementById("bkCapturedNote").textContent = "Tệp CSV tải lên không có cột Revenue";
    }

    document.getElementById("bkAeonVnd").textContent = `${Number(s.est_aeon_voucher_vnd || 0).toLocaleString("vi-VN")}đ`;
    document.getElementById("bkAeonNote").textContent = `${s.warm_new_visitors || 0} khách mới Tầng Ấm × 30,000đ`;
    document.getElementById("bkSavedTraffic").textContent = `${s.cold_pct.toFixed(1)}%`;

    document.getElementById("btnExportBatch").disabled = BATCH_DATA.length === 0;

    renderBatchTable();
  }

  function renderBatchTable() {
    const mount = document.getElementById("tblBatchMount");
    const filtered = BATCH_DATA.filter((r) =>
      BATCH_FILTER === "ALL" ? true : r.tier_key === BATCH_FILTER
    );
    const shown = filtered.slice(0, 250);
    if (!shown.length) {
      mount.innerHTML = `<div style="padding:28px;text-align:center;color:var(--text-muted)">Không có dòng dữ liệu nào khớp bộ lọc hiện tại.</div>`;
      return;
    }

    mount.innerHTML = `<table class="data-tbl">
      <thead>
        <tr>
          <th class="num">#</th>
          <th>Nhánh</th>
          <th class="num">Product</th>
          <th class="num">Prod_Dur (s)</th>
          <th class="num">ExitRates</th>
          <th class="num">PageValues</th>
          <th>Month</th>
          <th>Visitor</th>
          <th class="num">Xác Suất Active</th>
          <th>Phân Tầng</th>
          <th>Nhãn Thực</th>
          <th>Kịch Bản Đề Xuất</th>
        </tr>
      </thead>
      <tbody>
        ${shown
          .map((r) => {
            const cls =
              r.tier_key === "HOT"
                ? "badge-hot"
                : r.tier_key === "WARM"
                ? "badge-warm"
                : "badge-cold";
            const barCol =
              r.tier_key === "HOT"
                ? PALETTE.teal
                : r.tier_key === "WARM"
                ? PALETTE.amber
                : PALETTE.slate;
            const actRev =
              r.actual_revenue === null
                ? "-"
                : r.actual_revenue === 1
                ? `<span class="badge badge-hot">1 • Mua</span>`
                : `<span class="badge badge-cold">0 • Không</span>`;
            return `<tr>
              <td class="num">${r.idx}</td>
              <td class="mono">${r.stage}</td>
              <td class="num">${r.ProductRelated}</td>
              <td class="num">${r.ProductRelated_Duration.toFixed(0)}</td>
              <td class="num">${r.ExitRates.toFixed(4)}</td>
              <td class="num strong">${r.PageValues.toFixed(1)}</td>
              <td class="mono">${r.Month}</td>
              <td>${r.VisitorType === "New_Visitor" ? "New" : r.VisitorType === "Returning_Visitor" ? "Returning" : "Other"}</td>
              <td class="num strong">
                <span class="prob-inline">
                  <span>${r.prob_pct.toFixed(2)}%</span>
                  <span class="prob-bar-bg"><span class="prob-bar-fill" style="width:${Math.min(100, r.prob_pct)}%;background:${barCol}"></span></span>
                </span>
              </td>
              <td><span class="badge ${cls}">${r.tier_label}</span></td>
              <td>${actRev}</td>
              <td>${r.action}</td>
            </tr>`;
          })
          .join("")}
      </tbody>
    </table>`;
  }

  function exportFilteredBatchCsv() {
    const filtered = BATCH_DATA.filter((r) =>
      BATCH_FILTER === "ALL" ? true : r.tier_key === BATCH_FILTER
    );
    if (!filtered.length) return;
    const hdr = [
      "Index", "Inference_Stage", "ProductRelated", "ProductRelated_Duration",
      "BounceRates", "ExitRates", "PageValues", "Month", "VisitorType", "Weekend",
      "Predicted_Prob_Pct", "Tier", "Actual_Revenue", "Recommended_Action",
    ];
    const lines = [hdr.join(",")];
    filtered.forEach((r) => {
      lines.push(
        [
          r.idx,
          `"${r.stage}"`,
          r.ProductRelated,
          r.ProductRelated_Duration,
          r.BounceRates,
          r.ExitRates,
          r.PageValues,
          r.Month,
          r.VisitorType,
          r.Weekend,
          r.prob_pct.toFixed(2),
          `"${r.tier_label}"`,
          r.actual_revenue ?? "",
          `"${r.action}"`,
        ].join(",")
      );
    });
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `SmartConvert_Batch_${BATCH_FILTER}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // =========================================================================
  // TAB 03: ROI SIMULATION & BREAK-EVEN
  // =========================================================================
  async function triggerRoiSimulation() {
    const aov = Number(document.getElementById("slAov").value);
    const margin = Number(document.getElementById("slMargin").value) / 100;
    const promo = Number(document.getElementById("slPromo").value);
    const upWarm = Number(document.getElementById("slUpliftWarm").value) / 100;
    const thBin = Number(document.getElementById("slThetaBin").value);
    const thHot = Number(document.getElementById("slThHot").value);

    document.getElementById("valAov").textContent = `$${aov}`;
    document.getElementById("valMargin").textContent = `${Math.round(margin * 100)}%`;
    document.getElementById("valPromo").textContent = `$${promo.toFixed(2)}`;
    document.getElementById("valUpliftWarm").textContent = `${Math.round(upWarm * 100)}%`;
    document.getElementById("valThetaBin").textContent = thBin.toFixed(2);
    document.getElementById("valThHot").textContent = thHot.toFixed(2);

    const res = await fetch("/api/simulate-roi", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        aov_usd: aov,
        gross_margin: margin,
        promo_cost_usd: promo,
        uplift_warm_promo: upWarm,
        uniform_uplift: 0.30,
        theta_binary: thBin,
        tier_warm_th: 0.35,
        tier_hot_th: thHot,
      }),
    });
    const d = await res.json();

    document.getElementById("rkMass").textContent = fmtUsd(d.kpis.mass_net);
    document.getElementById("rkMassNote").textContent = `ROI ${d.kpis.mass_roi >= 0 ? "+" : ""}${d.kpis.mass_roi}% (2,441 phiên)`;

    document.getElementById("rkNaive").textContent = fmtUsd(d.kpis.naive_ac_net);
    document.getElementById("rkNaiveNote").textContent = `ROI ${d.kpis.naive_ac_roi >= 0 ? "+" : ""}${d.kpis.naive_ac_roi}% (Bảng 5.1: ${fmtUsd(d.kpis.uniform_binary_net)})`;

    document.getElementById("rkSmart").textContent = fmtUsd(d.kpis.smart_3tier_net);
    const multTxt = d.kpis.smart_vs_naive_multiple ? `Gấp ${d.kpis.smart_vs_naive_multiple}x Naive • ` : "";
    document.getElementById("rkSmartNote").textContent = `${multTxt}Tiết kiệm ${d.kpis.budget_saved_pct}% vốn`;

    document.getElementById("rkBreakeven").textContent = `${d.breakeven.alpha_warm_only_pct.toFixed(2)}%`;
    document.getElementById("rkBreakevenNote").textContent = `Tối thiểu +${d.breakeven.min_incremental_orders} đơn (ΔCR +${d.breakeven.min_abs_cr_lift_pct}%)`;

    // Chart 3A: Uniform Profit Curve
    const ch1 = getChart("chartRoiCurve");
    if (ch1) {
      ch1.setOption(
        {
          tooltip: {
            trigger: "axis",
            backgroundColor: PALETTE.tooltipBg,
            textStyle: { color: "#F9FAFB", fontFamily: FONT_MONO, fontSize: 11.5 },
          },
          legend: { top: 0, right: 4, textStyle: { color: PALETTE.sub, fontSize: 11.5 } },
          grid: { left: 62, right: 18, top: 34, bottom: 40 },
          xAxis: {
            type: "value",
            min: 0.1,
            max: 0.9,
            name: "Ngưỡng kích hoạt θ",
            nameLocation: "middle",
            nameGap: 25,
            nameTextStyle: { color: PALETTE.sub, fontSize: 11.5 },
            splitLine: { lineStyle: { color: PALETTE.grid, type: "dashed" } },
            axisLabel: { color: PALETTE.muted, fontFamily: FONT_MONO, fontSize: 11 },
          },
          yAxis: {
            type: "value",
            splitLine: { lineStyle: { color: PALETTE.grid, type: "dashed" } },
            axisLabel: { color: PALETTE.muted, fontFamily: FONT_MONO, fontSize: 11, formatter: "${value}" },
          },
          series: [
            {
              name: "Mô hình Random Forest tối ưu ($)",
              type: "line",
              smooth: 0.2,
              showSymbol: false,
              data: d.curves.uniform_champion,
              lineStyle: { width: 2.8, color: PALETTE.teal },
              itemStyle: { color: PALETTE.teal },
              markLine: {
                symbol: "none",
                data: [
                  {
                    xAxis: d.curves.theta_selected,
                    lineStyle: { color: PALETTE.brand, width: 1.8, type: "dashed" },
                    label: {
                      formatter: `θ=${d.curves.theta_selected.toFixed(2)}`,
                      color: PALETTE.brand,
                      fontFamily: FONT_MONO,
                    },
                  },
                ],
              },
            },
            {
              name: "Logistic Reg ($)",
              type: "line",
              smooth: 0.2,
              showSymbol: false,
              data: d.curves.uniform_logistic,
              lineStyle: { width: 2, type: "dashed", color: PALETTE.slate },
              itemStyle: { color: PALETTE.slate },
            },
          ],
        },
        true
      );
    }

    // Chart 3B: 5x5 Sensitivity Matrix
    const ch2 = getChart("chartRoiSensitivity");
    if (ch2) {
      const vals = d.sensitivity.cells.map((c) => c[2]);
      const vMin = Math.min(-500, ...vals);
      const vMax = Math.max(1500, ...vals);
      ch2.setOption(
        {
          tooltip: {
            position: "top",
            backgroundColor: PALETTE.tooltipBg,
            textStyle: { color: "#F9FAFB", fontFamily: FONT_MONO, fontSize: 11.5 },
            formatter: (p) =>
              `${d.sensitivity.aov_labels[p.value[1]]} × Voucher ${d.sensitivity.cost_labels[p.value[0]]}<br/>Lợi nhuận ròng: <strong>${fmtUsd(p.value[2])}</strong>`,
          },
          grid: { left: 76, right: 16, top: 10, bottom: 40 },
          xAxis: {
            type: "category",
            data: d.sensitivity.cost_labels,
            name: "Chi phí ưu đãi / phiên Tầng Ấm",
            nameLocation: "middle",
            nameGap: 25,
            nameTextStyle: { color: PALETTE.sub, fontSize: 11.5 },
            axisLabel: { color: PALETTE.sub, fontFamily: FONT_MONO, fontSize: 11 },
          },
          yAxis: {
            type: "category",
            data: d.sensitivity.aov_labels,
            inverse: true,
            axisLabel: { color: PALETTE.sub, fontFamily: FONT_MONO, fontSize: 11 },
          },
          visualMap: {
            show: false,
            min: vMin,
            max: vMax,
            inRange: { color: ["#FECACA", "#FEF3C7", "#CCFBF1", "#0F766E"] },
          },
          series: [
            {
              type: "heatmap",
              data: d.sensitivity.cells.map((c) => ({
                value: c,
                label: { color: "#000000" },
              })),
              itemStyle: { borderColor: "#FFFFFF", borderWidth: 3, borderRadius: 4 },
              label: {
                show: true,
                color: "#000000",
                fontFamily: FONT_MONO,
                fontSize: 11.5,
                fontWeight: 700,
                formatter: (p) => `${p.value[2] >= 0 ? "+" : "-"}$${Math.round(Math.abs(p.value[2]))}`,
              },
            },
          ],
        },
        true
      );
    }

    // Tier Table
    document.getElementById("tblRoiTiersMount").innerHTML = `<table class="data-tbl">
      <thead>
        <tr>
          <th>Phân Tầng Khách Hàng</th>
          <th class="num">Số Phiên</th>
          <th class="num">% Traffic</th>
          <th class="num">Đơn Thực</th>
          <th class="num">CR Thực Tế</th>
          <th class="num">Xác Suất TB</th>
          <th class="num">Chi Phí ($)</th>
          <th>Hành Động Tiếp Thị Tự Động</th>
        </tr>
      </thead>
      <tbody>
        ${d.tiers
          .map((t) => {
            const cls =
              t.key === "HOT" ? "badge-hot" : t.key === "WARM" ? "badge-warm" : "badge-cold";
            return `<tr>
              <td><span class="badge ${cls}">${t.label}</span></td>
              <td class="num strong">${t.sessions.toLocaleString("en-US")}</td>
              <td class="num">${t.traffic_pct.toFixed(2)}%</td>
              <td class="num">${t.orders}</td>
              <td class="num strong">${t.cr_pct.toFixed(2)}%</td>
              <td class="num">${t.avg_prob_pct.toFixed(2)}%</td>
              <td class="num strong">$${t.cost_usd.toFixed(1)}</td>
              <td>${t.action}</td>
            </tr>`;
          })
          .join("")}
      </tbody>
    </table>`;
  }

  // =========================================================================
  // TAB 04: MODEL BENCHMARK, ABLATION & XAI
  // =========================================================================
  function renderEvidenceTab() {
    if (!OVERVIEW) return;
    renderEvCurves();
    renderEvAblation();
    renderBench6Table();
    renderPvAblationTable();
    renderEvPermChart();
    renderOddsTable();
  }

  function renderEvCurves() {
    const ch = getChart("chartEvCurves");
    if (!ch || !OVERVIEW) return;
    const c = OVERVIEW.curves;

    if (EV_CURVE_MODE === "cal") {
      ch.setOption(
        {
          tooltip: { trigger: "axis", backgroundColor: PALETTE.tooltipBg, textStyle: { color: "#F9FAFB", fontFamily: FONT_MONO, fontSize: 11.5 } },
          legend: { top: 0, right: 4, textStyle: { color: PALETTE.sub, fontSize: 11.5 } },
          grid: { left: 54, right: 18, top: 34, bottom: 40 },
          xAxis: { type: "value", min: 0, max: 1, name: "Xác suất dự báo trung bình", nameLocation: "middle", nameGap: 25, splitLine: { lineStyle: { color: PALETTE.grid, type: "dashed" } }, axisLabel: { fontFamily: FONT_MONO, color: PALETTE.muted } },
          yAxis: { type: "value", min: 0, max: 1, name: "Tỷ lệ mua thực tế", splitLine: { lineStyle: { color: PALETTE.grid, type: "dashed" } }, axisLabel: { fontFamily: FONT_MONO, color: PALETTE.muted } },
          series: [
            { name: "Chuẩn hoàn hảo (y = x)", type: "line", symbol: "none", data: [[0, 0], [1, 1]], lineStyle: { type: "dashed", color: PALETTE.slate, width: 1.5 } },
            { name: "Mô hình Random Forest tối ưu (Brier=0.0779)", type: "line", symbolSize: 7, data: c.cal_champion, lineStyle: { width: 2.6, color: PALETTE.teal }, itemStyle: { color: PALETTE.teal } },
            { name: "Logistic Reg (Brier=0.1238)", type: "line", symbolSize: 7, data: c.cal_logistic, lineStyle: { width: 2, color: PALETTE.brand }, itemStyle: { color: PALETTE.brand } },
          ],
        },
        true
      );
      return;
    }

    const isPr = EV_CURVE_MODE === "pr";
    ch.setOption(
      {
        tooltip: { trigger: "axis", backgroundColor: PALETTE.tooltipBg, textStyle: { color: "#F9FAFB", fontFamily: FONT_MONO, fontSize: 11.5 } },
        legend: { top: 0, right: 4, textStyle: { color: PALETTE.sub, fontSize: 11.5 } },
        grid: { left: 54, right: 18, top: 34, bottom: 40 },
        xAxis: {
          type: "value",
          min: 0,
          max: 1,
          name: isPr ? "Recall (Độ phủ lớp Mua hàng)" : "False Positive Rate",
          nameLocation: "middle",
          nameGap: 25,
          splitLine: { lineStyle: { color: PALETTE.grid, type: "dashed" } },
          axisLabel: { fontFamily: FONT_MONO, color: PALETTE.muted },
        },
        yAxis: {
          type: "value",
          min: 0,
          max: 1.02,
          name: isPr ? "Precision" : "True Positive Rate",
          splitLine: { lineStyle: { color: PALETTE.grid, type: "dashed" } },
          axisLabel: { fontFamily: FONT_MONO, color: PALETTE.muted },
        },
        series: [
          {
            name: isPr ? "Mô hình Random Forest tối ưu (0.7297)" : "Mô hình Random Forest tối ưu (0.9298)",
            type: "line",
            showSymbol: false,
            data: isPr ? c.pr_champion : c.roc_champion,
            lineStyle: { width: 2.8, color: PALETTE.teal },
            itemStyle: { color: PALETTE.teal },
          },
          {
            name: isPr ? "Logistic Tuned (0.6611)" : "Logistic Tuned (0.9075)",
            type: "line",
            showSymbol: false,
            data: isPr ? c.pr_logistic : c.roc_logistic,
            lineStyle: { width: 2.2, color: PALETTE.brand },
            itemStyle: { color: PALETTE.brand },
          },
          {
            name: isPr ? `Tỷ lệ nền (${c.base_rate})` : "Dummy (0.5000)",
            type: "line",
            showSymbol: false,
            data: isPr ? [[0, c.base_rate], [1, c.base_rate]] : [[0, 0], [1, 1]],
            lineStyle: { width: 1.5, type: "dashed", color: PALETTE.slate },
            itemStyle: { color: PALETTE.slate },
          },
        ],
      },
      true
    );
  }

  function renderEvAblation() {
    const ch = getChart("chartEvAblation");
    if (!ch || !OVERVIEW) return;

    if (EV_ABL_MODE === "imb") {
      const rfRows = (OVERVIEW.tables.ablation_imb || []).filter(
        (r) => r["Họ Mô hình"] === "Random Forest"
      );
      const metrics = ["Precision", "Recall", "F1-Score", "PR-AUC", "ROC-AUC"];
      const cols = [PALETTE.slate, PALETTE.teal, PALETTE.amber];
      ch.setOption(
        {
          tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, backgroundColor: PALETTE.tooltipBg, textStyle: { color: "#F9FAFB", fontSize: 11.5 } },
          legend: { top: 0, right: 0, textStyle: { color: PALETTE.sub, fontSize: 11 } },
          grid: { left: 48, right: 16, top: 38, bottom: 32 },
          xAxis: { type: "category", data: metrics, axisTick: { show: false }, axisLabel: { color: PALETTE.sub, fontWeight: 600 } },
          yAxis: { type: "value", min: 0.45, max: 1.0, splitLine: { lineStyle: { color: PALETTE.grid, type: "dashed" } }, axisLabel: { fontFamily: FONT_MONO, color: PALETTE.muted } },
          series: rfRows.map((r, i) => ({
            name: r["Chiến lược Cân bằng"],
            type: "bar",
            barMaxWidth: 22,
            data: metrics.map((m) => r[m]),
            itemStyle: { color: cols[i], borderRadius: [4, 4, 0, 0] },
          })),
        },
        true
      );
    } else {
      const tr = OVERVIEW.tables.tuning || [];
      if (tr.length < 6) return;
      const fams = ["Logistic Regression", "Random Forest", "Gradient Boosting"];
      ch.setOption(
        {
          tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, backgroundColor: PALETTE.tooltipBg, textStyle: { color: "#F9FAFB", fontSize: 11.5 } },
          legend: { top: 0, right: 0, textStyle: { color: PALETTE.sub, fontSize: 11 } },
          grid: { left: 48, right: 16, top: 38, bottom: 32 },
          xAxis: { type: "category", data: fams, axisTick: { show: false }, axisLabel: { color: PALETTE.sub, fontWeight: 600 } },
          yAxis: { type: "value", min: 0.55, max: 0.78, splitLine: { lineStyle: { color: PALETTE.grid, type: "dashed" } }, axisLabel: { fontFamily: FONT_MONO, color: PALETTE.muted } },
          series: [
            { name: "F1 Trước", type: "bar", barMaxWidth: 20, data: [tr[0]["Test F1-Score"], tr[2]["Test F1-Score"], tr[4]["Test F1-Score"]], itemStyle: { color: "#CBD5E1", borderRadius: [4, 4, 0, 0] } },
            { name: "F1 Sau Tuning", type: "bar", barMaxWidth: 20, data: [tr[1]["Test F1-Score"], tr[3]["Test F1-Score"], tr[5]["Test F1-Score"]], itemStyle: { color: PALETTE.brand, borderRadius: [4, 4, 0, 0] } },
            { name: "PR-AUC Trước", type: "bar", barMaxWidth: 20, data: [tr[0]["Test PR-AUC"], tr[2]["Test PR-AUC"], tr[4]["Test PR-AUC"]], itemStyle: { color: "#99F6E4", borderRadius: [4, 4, 0, 0] } },
            { name: "PR-AUC Sau Tuning", type: "bar", barMaxWidth: 20, data: [tr[1]["Test PR-AUC"], tr[3]["Test PR-AUC"], tr[5]["Test PR-AUC"]], itemStyle: { color: PALETTE.teal, borderRadius: [4, 4, 0, 0] } },
          ],
        },
        true
      );
    }
  }

  function renderBench6Table() {
    const rows = (OVERVIEW && OVERVIEW.tables && OVERVIEW.tables.bench_6) || [];
    document.getElementById("tblBench6Mount").innerHTML = `<table class="data-tbl">
      <thead>
        <tr>
          <th>Mô Hình (ImbPipeline + SMOTENC)</th>
          <th class="num">CV5 F1</th>
          <th class="num">Acc</th>
          <th class="num">Prec</th>
          <th class="num">Rec</th>
          <th class="num">Test F1</th>
          <th class="num">ROC-AUC</th>
          <th class="num">PR-AUC</th>
          <th class="num">Brier</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map(
            (r) => `<tr>
          <td class="strong">${r["Mô hình (ImbPipeline + SMOTENC)"]}</td>
          <td class="num">${r["CV5 F1 (Mean±SD)"]}</td>
          <td class="num">${Number(r["Test Accuracy"]).toFixed(4)}</td>
          <td class="num">${Number(r["Test Precision"]).toFixed(4)}</td>
          <td class="num">${Number(r["Test Recall"]).toFixed(4)}</td>
          <td class="num strong">${Number(r["Test F1-Score"]).toFixed(4)}</td>
          <td class="num">${Number(r["Test ROC-AUC"]).toFixed(4)}</td>
          <td class="num strong">${Number(r["Test PR-AUC"]).toFixed(4)}</td>
          <td class="num">${Number(r["Brier Score"]).toFixed(4)}</td>
        </tr>`
          )
          .join("")}
      </tbody>
    </table>`;
  }

  function renderPvAblationTable() {
    const rows = (OVERVIEW && OVERVIEW.tables && OVERVIEW.tables.pv_ablation) || [];
    document.getElementById("tblPvAblMount").innerHTML = `<table class="data-tbl">
      <thead>
        <tr>
          <th>Cấu Hình Kiểm Chứng</th>
          <th class="num">Test AUC</th>
          <th class="num">PR-AUC</th>
          <th class="num">F1 (&theta;=0.5)</th>
          <th class="num">AUC (PV=0)</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map((r) => {
            const name = String(r["Kịch bản Kiểm chứng (Anti-Leakage ImbPipeline)"])
              .replace("Full 17 Features — ", "17 biến • ")
              .replace("No PageValues (16 Features) — ", "16 biến • ")
              .replace(" (Baseline)", "")
              .replace(" (Champion)", "")
              .replace(" (Early-Session)", "");
            return `<tr>
              <td class="strong">${name}</td>
              <td class="num strong">${Number(r["Test ROC-AUC"]).toFixed(4)}</td>
              <td class="num">${Number(r["Test PR-AUC"]).toFixed(4)}</td>
              <td class="num">${Number(r["Test F1 (θ=0.5)"]).toFixed(4)}</td>
              <td class="num strong">${Number(r["ROC-AUC riêng nhóm PV=0"]).toFixed(4)}</td>
            </tr>`;
          })
          .join("")}
      </tbody>
    </table>`;
  }

  function renderEvPermChart() {
    const ch = getChart("chartEvPerm");
    if (!ch || !OVERVIEW) return;
    const isFull = EV_PERM_MODE === "full";
    const src = isFull ? OVERVIEW.tables.perm_champ || [] : OVERVIEW.tables.perm_early || [];
    const top10 = src
      .slice(0, 10)
      .map((r) => ({
        name: isFull
          ? r["Đặc trưng nghiệp vụ (Raw Feature)"]
          : r["Đặc trưng hành vi sớm (Không dùng PageValues)"],
        val: Number(
          isFull ? r["Sụt giảm F1 khi hoán vị (Mean)"] : r["Sụt giảm ROC-AUC (Mean)"]
        ),
      }))
      .reverse();

    ch.setOption(
      {
        tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, backgroundColor: PALETTE.tooltipBg, textStyle: { color: "#F9FAFB", fontFamily: FONT_MONO, fontSize: 11.5 } },
        grid: { left: 165, right: 54, top: 10, bottom: 28 },
        xAxis: { type: "value", splitLine: { lineStyle: { color: PALETTE.grid, type: "dashed" } }, axisLabel: { fontFamily: FONT_MONO, color: PALETTE.muted, fontSize: 10.5 } },
        yAxis: { type: "category", data: top10.map((d) => d.name), axisTick: { show: false }, axisLine: { lineStyle: { color: PALETTE.axis } }, axisLabel: { fontFamily: FONT_MONO, color: PALETTE.sub, fontSize: 10.8 } },
        series: [
          {
            type: "bar",
            barMaxWidth: 14,
            data: top10.map((d) => d.val),
            itemStyle: { color: isFull ? PALETTE.teal : PALETTE.brand, borderRadius: [0, 4, 4, 0] },
            label: { show: true, position: "right", fontFamily: FONT_MONO, fontSize: 10.5, color: PALETTE.text, formatter: (p) => Number(p.value).toFixed(4) },
          },
        ],
      },
      true
    );
  }

  function renderOddsTable() {
    const q = (document.getElementById("oddsSearchInput").value || "").trim().toLowerCase();
    const all = (OVERVIEW && OVERVIEW.tables && OVERVIEW.tables.odds_52) || [];
    const list = all.filter((r) =>
      String(r["Đặc trưng (Feature)"]).toLowerCase().includes(q)
    );
    document.getElementById("tblOdds52Mount").innerHTML = `<table class="data-tbl">
      <thead>
        <tr>
          <th>Đặc Trưng</th>
          <th class="num">Hệ Số &beta;</th>
          <th class="num">Odds Ratio</th>
          <th class="num">% Đổi Odds</th>
          <th>Tác Động</th>
        </tr>
      </thead>
      <tbody>
        ${list
          .map((r) => {
            const b = Number(r["Hệ số hồi quy (Beta)"]);
            const cls = b > 0 ? "badge-hot" : b < 0 ? "badge-loss" : "badge-cold";
            const tag = b > 0 ? "Tăng mua" : b < 0 ? "Cản trở" : "0 (L1)";
            return `<tr>
              <td class="mono strong">${r["Đặc trưng (Feature)"]}</td>
              <td class="num">${b >= 0 ? "+" : ""}${b.toFixed(4)}</td>
              <td class="num strong">${Number(r["Odds Ratio (exp(Beta))"]).toFixed(2)}x</td>
              <td class="num">${Number(r["% Thay đổi Odds ((OR-1)*100%)"]).toFixed(1)}%</td>
              <td><span class="badge ${cls}">${tag}</span></td>
            </tr>`;
          })
          .join("")}
      </tbody>
    </table>`;
  }

  // =========================================================================
  // INITIALIZE & BIND EVENTS
  // =========================================================================
  async function bootstrap() {
    if (window.KineticMotion) window.KineticMotion.init();
    const res = await fetch("/api/overview");
    OVERVIEW = await res.json();

    document.getElementById("sbEngineStatus").textContent = "Engine .joblib • Sẵn sàng";
    document.getElementById("hdrCleanRows").textContent = OVERVIEW.meta.clean_rows.toLocaleString("en-US");
    document.getElementById("hdrChampion").textContent = OVERVIEW.meta.champion_name;
    document.getElementById("hdrThetaOof").textContent = OVERVIEW.meta.opt_th_profit_oof.toFixed(2);

    renderPresets();
    renderAeonReferenceTable();

    if (OVERVIEW.presets && OVERVIEW.presets.length > 0) {
      fillSessionForm(OVERVIEW.presets[0].session, OVERVIEW.presets[0].cart_vnd);
    }
    await runSinglePredict();
  }

  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  FEATURE_KEYS.concat(["cart_vnd"]).forEach((k) => {
    const el = document.getElementById(`f_${k}`);
    if (el) {
      el.addEventListener("change", runSinglePredict);
    }
  });

  document.getElementById("btnRunPredict").addEventListener("click", runSinglePredict);
  document.getElementById("btnResetMedian").addEventListener("click", () => {
    document.querySelectorAll(".preset-card").forEach((x) => x.classList.remove("active"));
    fillSessionForm(
      {
        Administrative: 1, Administrative_Duration: 9,
        Informational: 0, Informational_Duration: 0,
        ProductRelated: 18, ProductRelated_Duration: 609,
        BounceRates: 0.003, ExitRates: 0.025,
        PageValues: 0, SpecialDay: 0,
        Month: "May", VisitorType: "Returning_Visitor", Weekend: 0,
        TrafficType: 2, OperatingSystems: 2, Browser: 2, Region: 1,
      },
      300000
    );
    runSinglePredict();
  });

  // Batch events
  document.getElementById("btnBatchFullTest").addEventListener("click", () => executeBatchRequest("sample_test"));
  document.getElementById("btnBatchSample300").addEventListener("click", () => executeBatchRequest("sample_300"));
  document.getElementById("btnExportBatch").addEventListener("click", exportFilteredBatchCsv);

  document.getElementById("batchFileInput").addEventListener("change", (ev) => {
    const f = ev.target.files[0];
    if (!f) return;
    const rd = new FileReader();
    rd.onload = (e) => executeBatchRequest("csv_text", String(e.target.result || ""));
    rd.readAsText(f, "utf-8");
  });

  const dz = document.getElementById("batchDropzone");
  dz.addEventListener("dragover", (e) => {
    e.preventDefault();
    dz.classList.add("dragover");
  });
  dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
  dz.addEventListener("drop", (e) => {
    e.preventDefault();
    dz.classList.remove("dragover");
    const f = e.dataTransfer.files[0];
    if (f) {
      const rd = new FileReader();
      rd.onload = (ev) => executeBatchRequest("csv_text", String(ev.target.result || ""));
      rd.readAsText(f, "utf-8");
    }
  });

  document.querySelectorAll("#batchFilterGroup .seg-btn").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll("#batchFilterGroup .seg-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      BATCH_FILTER = b.dataset.filter;
      renderBatchTable();
    });
  });

  // ROI sliders
  ["slAov", "slMargin", "slPromo", "slUpliftWarm", "slThetaBin", "slThHot"].forEach((id) => {
    document.getElementById(id).addEventListener("input", triggerRoiSimulation);
  });

  document.getElementById("btnResetRoiDefaults").addEventListener("click", () => {
    document.getElementById("slAov").value = "120";
    document.getElementById("slMargin").value = "35";
    document.getElementById("slPromo").value = "3.5";
    document.getElementById("slUpliftWarm").value = "35";
    document.getElementById("slThetaBin").value = "0.40";
    document.getElementById("slThHot").value = "0.65";
    triggerRoiSimulation();
  });

  // Evidence switches
  document.querySelectorAll("#evCurveSwitch .seg-btn").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll("#evCurveSwitch .seg-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      EV_CURVE_MODE = b.dataset.curve;
      renderEvCurves();
    });
  });

  document.querySelectorAll("#evAblSwitch .seg-btn").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll("#evAblSwitch .seg-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      EV_ABL_MODE = b.dataset.abl;
      renderEvAblation();
    });
  });

  document.querySelectorAll("#evPermSwitch .seg-btn").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll("#evPermSwitch .seg-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      EV_PERM_MODE = b.dataset.perm;
      renderEvPermChart();
    });
  });

  document.getElementById("btnThemeSwitch").addEventListener("click", (ev) => {
    const root = document.documentElement;
    const isDark = root.dataset.theme === "dark";
    root.dataset.theme = isDark ? "light" : "dark";
    ev.currentTarget.textContent = isDark ? "CHẾ ĐỘ: SÁNG (MÁY CHIẾU)" : "CHẾ ĐỘ: TỐI (CYBER)";
    PALETTE = getPalette();
    const activeTab = document.querySelector(".tab-pane.active");
    if (activeTab) {
      if (activeTab.id === "tab-live") runSinglePredict();
      else if (activeTab.id === "tab-roi") triggerRoiSimulation();
      else if (activeTab.id === "tab-evidence") renderEvidenceTab();
    }
  });

  document.getElementById("btnSakuraSwitch").addEventListener("click", (ev) => {
    if (!window.KineticMotion) return;
    const next = !window.KineticMotion.sakuraEnabled;
    window.KineticMotion.setSakuraEnabled(next);
    ev.currentTarget.textContent = next ? "HOA ANH ĐÀO: BẬT" : "HOA ANH ĐÀO: TẮT";
  });

  document.getElementById("oddsSearchInput").addEventListener("input", renderOddsTable);
  window.addEventListener("resize", resizeAllCharts);

  bootstrap();
})();
