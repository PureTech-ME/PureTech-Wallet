/**
 * PureTech Wallet - Smart Alerts Hub, Calendar (.ics), Device Notifications & Bank Certificates UI
 */

function getCertPayoutAmount(cert, metrics, baseCurr = "EGP") {
  if (!cert || !metrics) return 0;
  const cCurr = cert.currency || baseCurr;
  const rCurr = (v) => (typeof roundCurrency === "function" ? roundCurrency(v, cCurr) : Number(Number(v || 0).toFixed(2)));
  const freq = cert.payoutFreq || "monthly";
  if (freq === "quarterly") return rCurr(metrics.monthlyYield * 3);
  if (freq === "annual" || freq === "maturity") return rCurr(metrics.annualYield);
  return rCurr(metrics.monthlyYield);
}

function renderCertificatesSection(data) {
  const baseCurr = appState?.settings?.currency || "EGP";
  const totEl = document.getElementById("certsTotalPrincipal");
  const moEl = document.getElementById("certsEstMonthlyYield");
  const yrEl = document.getElementById("certsEstAnnualYield");
  if (totEl && data) totEl.textContent = formatMoney(data.certsPrincipalTotal || 0);
  if (moEl && data) moEl.textContent = formatMoney(data.certMonthlyYieldTotal || 0);
  if (yrEl && data) yrEl.textContent = formatMoney(data.certAnnualYieldTotal || 0);

  const grid = document.getElementById("certificatesGrid");
  if (!grid) return;

  const certs = appState.certificates || [];
  if (certs.length === 0) {
    grid.innerHTML = `<div class="col-span-full p-6 text-center text-xs text-subink">${tr(
      'لا توجد شهادات بنكية مسجلة حالياً — أضف شهاداتك الثابتة أو المتدرجة سنوياً لمتابعة عوائدها وتنبيهات فكها.',
      'No bank certificates logged yet — track fixed or multi-year variable rates and maturity alerts.',
      'No hay certificados bancarios registrados aún.'
    )}</div>`;
    return;
  }

  const todayStr = getLocalTodayStr();
  const dict = i18n[appState.settings.lang || "ar"] || i18n.en;
  const freqLabels = {
    monthly: dict.opt_payout_monthly || "Monthly",
    quarterly: dict.opt_payout_quarterly || "Quarterly",
    annual: dict.opt_payout_annual || "Annual",
    maturity: dict.opt_payout_maturity || "At Maturity"
  };

  const accountsMap = new Map((appState.accounts || []).map(a => [a.id, a.name]));

  grid.innerHTML = certs.map((c) => {
    const m = typeof getCertificateMetrics === "function" ? getCertificateMetrics(c, todayStr) : null;
    if (!m) return "";
    const cCurr = c.currency || baseCurr;
    let badgeClass = "bg-well text-brand-400 border-hairline";
    let badgeText = dict.cert_badge_active || "Active";
    if (m.computedStatus === "redeemed") {
      badgeClass = "bg-well text-subink border-hairline";
      badgeText = dict.cert_badge_redeemed || "Redeemed";
    } else if (m.computedStatus === "matured") {
      badgeClass = "bg-positive-soft text-positive border";
      badgeText = dict.cert_badge_matured || "Matured";
    } else if (m.computedStatus === "maturing_soon") {
      badgeClass = "bg-warning-soft text-warning border";
      badgeText = `${dict.cert_badge_soon || "Maturing Soon"} (${m.daysUntilMaturity}d)`;
    }

    const ratesHtml = m.rateType === "tiered"
      ? m.yearlyRates.map((r, idx) => {
          const isCur = idx + 1 === m.currentYearNumber && m.computedStatus !== "redeemed";
          return `<span class="px-2 py-0.5 rounded-lg text-[11px] font-mono border ${isCur ? 'bg-brand-600 text-white border-brand-600 font-bold' : 'bg-surface text-subink border-hairline'}">${escapeHtml(dict.cert_year_label || 'Year')} ${idx + 1}: ${r}%</span>`;
        }).join(" ")
      : `<span class="px-2.5 py-0.5 rounded-lg text-[11px] font-mono font-bold bg-surface text-brand-400 border border-hairline">${m.fixedRate}%</span>`;

    const collectedTotal = Number(c.collectedYieldTotal || 0);
    const accLabel = c.accountId && accountsMap.has(c.accountId) ? accountsMap.get(c.accountId) : "";

    return `
      <div class="atlas-well p-4 space-y-3 min-w-0 overflow-hidden border ${m.computedStatus === 'maturing_soon' ? 'border-[rgb(var(--rgb-warning)/0.55)]' : 'border-hairline'}">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-[11px] px-2.5 py-0.5 rounded-full font-bold border ${badgeClass}">${escapeHtml(badgeText)}</span>
              ${accLabel ? `<span class="text-[10px] px-2 py-0.5 rounded-full bg-surface border border-hairline text-subink">${escapeHtml(accLabel)}</span>` : ''}
            </div>
            <h5 class="text-sm font-bold text-ink mt-2 truncate">${escapeHtml(c.bankName)}</h5>
            ${c.name ? `<p class="text-[11px] text-subink truncate">${escapeHtml(c.name)}</p>` : ''}
          </div>
          <div class="flex items-center gap-1 max-w-full no-print flex-wrap">
            ${c.status !== "redeemed" ? `<button type="button" data-action="collect-cert-yield" data-id="${escapeHtml(c.id)}" class="px-2.5 py-1 rounded-lg bg-positive-soft hover:bg-[rgb(var(--rgb-positive)/0.22)] border text-[11px] font-bold text-positive transition-colors" title="${escapeHtml(dict.btn_collect_cert_yield || 'Collect Yield')}"><i class="fa-solid fa-coins me-1" aria-hidden="true"></i>${escapeHtml(dict.btn_collect_cert_yield || 'Collect Yield')}</button>` : ''}
            ${c.status !== "redeemed" ? `<button type="button" data-action="redeem-cert" data-id="${escapeHtml(c.id)}" class="px-2.5 py-1 rounded-lg bg-well hover:border-[var(--color-border-strong)] border border-hairline text-[11px] font-bold text-ink transition-colors" title="${escapeHtml(dict.btn_redeem_cert || 'Redeem')}">${escapeHtml(dict.btn_redeem_cert || 'Redeem')}</button>` : ''}
            <button type="button" data-action="ics-cert" data-id="${escapeHtml(c.id)}" aria-label="${escapeHtml(dict.btn_add_calendar_ics || 'Add to calendar')}" title="${escapeHtml(dict.btn_add_calendar_ics || 'Add to calendar')}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-copper hover:bg-surface transition-colors"><i class="fa-regular fa-calendar-plus text-xs" aria-hidden="true"></i></button>
            <button type="button" data-action="edit-cert" data-id="${escapeHtml(c.id)}" aria-label="${escapeHtml(dict.aria_edit_item || 'Edit')}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-brand-400 hover:bg-surface transition-colors"><i class="fa-solid fa-pen-to-square text-xs" aria-hidden="true"></i></button>
            <button type="button" data-action="delete-cert" data-id="${escapeHtml(c.id)}" aria-label="${escapeHtml(dict.aria_delete_item || 'Delete')}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-negative hover:bg-surface transition-colors"><i class="fa-solid fa-trash-can text-xs" aria-hidden="true"></i></button>
          </div>
        </div>

        <div class="grid grid-cols-3 gap-2 text-center bg-surface p-2.5 rounded-xl border border-hairline text-xs font-mono">
          <div class="min-w-0"><span class="text-subink font-sans block text-[11px]">${tr('المودع', 'Principal', 'Capital')}</span><strong class="text-ink num-tabular blur-sensitive break-words">${formatForeignMoney(m.principal, cCurr)}</strong></div>
          <div class="min-w-0"><span class="text-subink font-sans block text-[11px]">${tr('العائد الشهري', 'Monthly', 'Mensual')}</span><strong class="text-positive num-tabular blur-sensitive break-words">+${formatForeignMoney(m.monthlyYield, cCurr)}</strong></div>
          <div class="min-w-0"><span class="text-subink font-sans block text-[11px]">${tr('نسبة السنة', 'Rate Now', 'Tasa')}</span><strong class="text-brand-400 num-tabular">${m.currentAnnualRate}%</strong></div>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          ${ratesHtml}
          ${collectedTotal > 0 ? `<span class="text-[11px] font-mono text-positive font-semibold blur-sensitive">• ${escapeHtml(dict.cert_collected_prefix || tr('محصّل:', 'Collected:', 'Cobrado:'))} +${formatForeignMoney(collectedTotal, cCurr)}</span>` : ''}
          <span class="text-[11px] text-subink ms-auto">${escapeHtml(freqLabels[c.payoutFreq] || '')}</span>
        </div>

        <div class="space-y-1.5">
          <div class="flex justify-between text-[11px] text-subink font-mono">
            <span>${escapeHtml(c.startDate)} → ${escapeHtml(c.maturityDate)}</span>
            <span>${m.progressPct}%</span>
          </div>
          <div class="w-full bg-surface h-2 rounded-full overflow-hidden border border-hairline">
            <div class="h-full ${m.computedStatus === 'maturing_soon' ? 'bg-[var(--color-warning)]' : 'bg-[var(--color-primary-solid)]'} rounded-full" style="width:${m.progressPct}%"></div>
          </div>
        </div>
      </div>
    `;
  }).join("");
}

function evaluateWalletAlerts(data, stateOverride = null) {
  const st = stateOverride || (typeof appState !== "undefined" ? appState : getDefaultCleanState());
  const dict = i18n[st?.settings?.lang || "ar"] || i18n.en;
  const now = new Date();
  const todayStr = typeof getLocalTodayStr === "function" ? getLocalTodayStr(now) : now.toISOString().slice(0, 10);
  const curYM = todayStr.slice(0, 7);
  const curDay = now.getDate();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const paydayDay = Math.min(daysInMonth, Math.max(1, Number(st?.settings?.paydayDay || 27)));
  const alreadyHasSalaryTx = (st.personalIncomes || []).some(
    i => (i.date || "").startsWith(curYM) && i.category === "salary"
  );
  const isPaydayWindow = curDay >= paydayDay && st?.settings?.lastSalaryAckMonth !== curYM && !alreadyHasSalaryTx;
  const showPaydayBanner = isPaydayWindow && st?.settings?.lastSalarySnoozeDate !== todayStr;

  const alerts = [];

  if (isPaydayWindow) {
    alerts.push({
      id: `payday-${curYM}`,
      type: "payday",
      severity: "info",
      title: dict.payday_banner_title || "Monthly Salary Check-In",
      desc: dict.payday_banner_desc || "Have you received this month's salary yet?"
    });
  }

  // Monthly Budget 80% / 100%+ Alert (operating living obligations only)
  const budgetCfg = st.monthlyBudget || { enabled: false, amount: 0 };
  if (budgetCfg.enabled && budgetCfg.amount > 0 && data) {
    const pct = Math.round((data.budgetPeriodObligations / budgetCfg.amount) * 100);
    if (pct >= 100) {
      alerts.push({
        id: `budget-100-${data.targetBudgetMonth}`,
        type: "budget",
        severity: "high",
        title: (dict.alert_type_budget_100 || "Budget exceeded ({pct}%)").replace("{pct}", String(pct)),
        desc: `${formatMoney(data.budgetPeriodObligations)} / ${formatMoney(budgetCfg.amount)}`
      });
    } else if (pct >= 80) {
      alerts.push({
        id: `budget-80-${data.targetBudgetMonth}`,
        type: "budget",
        severity: "medium",
        title: (dict.alert_type_budget_80 || "Budget reached {pct}%").replace("{pct}", String(pct)),
        desc: `${formatMoney(data.budgetPeriodObligations)} / ${formatMoney(budgetCfg.amount)}`
      });
    }
  }

  const parseUtc = (ymd) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(ymd || ""))) return null;
    const [y, m, d] = ymd.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  const todayUtc = parseUtc(todayStr);
  const debtAlertedIds = new Set();

  // Final Debts due within 7 days or overdue
  (st.debts || []).forEach((d) => {
    const rem = Math.max(0, Number(d.totalAmount || 0) - Number(d.paidAmount || 0));
    if (rem <= 0 || !d.dueDate) return;
    const dueUtc = parseUtc(d.dueDate);
    if (dueUtc === null || todayUtc === null) return;
    const diffDays = Math.round((dueUtc - todayUtc) / 86400000);
    if (diffDays <= 7) {
      debtAlertedIds.add(d.id);
      alerts.push({
        id: `debt-${d.id}-${d.dueDate}`,
        type: "debt",
        recordId: d.id,
        dueDateStr: d.dueDate,
        severity: diffDays <= 0 ? "high" : "medium",
        title: (dict.alert_type_debt_due || "Debt Due: {title}").replace("{title}", d.title || ""),
        desc: `${formatMoney(rem)} · ${d.dueDate} (${diffDays < 0 ? tr('متأخر', 'Overdue', 'Vencido') : diffDays === 0 ? tr('اليوم', 'Today', 'Hoy') : tr(`بعد ${diffDays} يوم`, `In ${diffDays}d`, `En ${diffDays}d`)})`
      });
    }
  });

  // Recurring Monthly Installment Day Alerts (for multi-month installments before final maturity)
  (st.debts || []).forEach((d) => {
    if (debtAlertedIds.has(d.id)) return;
    const instDay = parseInt(d.installmentDay, 10);
    if (!instDay || instDay < 1 || instDay > 31) return;
    const rem = Math.max(0, Number(d.totalAmount || 0) - Number(d.paidAmount || 0));
    const remInst = Math.max(0, Number(d.totalInstallments || 1) - Number(d.paidInstallments || 0));
    if (rem <= 0 || remInst <= 0 || d.lastInstallmentMonth === curYM) return;

    const effDay = Math.min(daysInMonth, instDay);
    const instYmd = `${curYM}-${String(effDay).padStart(2, "0")}`;
    const instUtc = parseUtc(instYmd);
    if (instUtc === null || todayUtc === null) return;
    const diffDays = Math.round((instUtc - todayUtc) / 86400000);

    if (diffDays >= -3 && diffDays <= 5) {
      const baseCurr = st?.settings?.currency || "USD";
      const oneInst = typeof roundCurrency === "function" ? roundCurrency(rem / remInst, baseCurr) : (rem / remInst);
      alerts.push({
        id: `debt-inst-${d.id}-${curYM}`,
        type: "debt",
        recordId: d.id,
        dueDateStr: instYmd,
        severity: diffDays <= 0 ? "high" : "medium",
        title: (dict.alert_type_installment_due || "Monthly Installment: {title}").replace("{title}", d.title || ""),
        desc: `${formatMoney(oneInst)} · ${instYmd} (${diffDays < 0 ? tr('متأخر', 'Overdue', 'Vencido') : diffDays === 0 ? tr('اليوم', 'Today', 'Hoy') : tr(`بعد ${diffDays} يوم`, `In ${diffDays}d`, `En ${diffDays}d`)})`
      });
    }
  });

  // Bank & Investment Certificates maturing within 14 days or matured
  (st.certificates || []).forEach((c) => {
    if (c.status === "redeemed") return;
    const m = typeof getCertificateMetrics === "function" ? getCertificateMetrics(c, todayStr) : null;
    if (!m) return;
    if (m.daysUntilMaturity <= 14) {
      const label = c.name ? `${c.bankName} — ${c.name}` : c.bankName;
      alerts.push({
        id: `cert-${c.id}-${c.maturityDate}`,
        type: "certificate",
        recordId: c.id,
        severity: m.daysUntilMaturity <= 0 ? "high" : "medium",
        title: (dict.alert_type_cert_maturity || "Certificate Maturing: {title}").replace("{title}", label),
        desc: `${formatForeignMoney(m.principal, c.currency || st.settings.currency)} · ${c.maturityDate} (${m.daysUntilMaturity <= 0 ? tr('حلّ موعد الفك', 'Matured today', 'Vence hoy') : tr(`متبقي ${m.daysUntilMaturity} يوم`, `${m.daysUntilMaturity}d left`, `${m.daysUntilMaturity} días`)})`
      });
    }
  });

  // FX / Gold Staleness Alert (>= 7 days since last sync while holding FX/Gold assets)
  const fxStaleDays = data?.fxStaleDays ?? (typeof getFxRateStalenessDays === "function" ? getFxRateStalenessDays(st.rates, todayStr) : null);
  const hasMarketAssets = (st.assets || []).some(a => a.category === "usd" || a.category === "eur" || a.category === "gold");
  if (fxStaleDays !== null && fxStaleDays >= 7 && (hasMarketAssets || (st.assets || []).length > 0)) {
    alerts.push({
      id: `fx-stale-${todayStr}`,
      type: "fx",
      severity: "info",
      title: dict.alert_type_fx_stale || "Exchange & Gold Rates Need Refresh",
      desc: (dict.alert_fx_stale_desc || "Last synced {days} days ago ({date}).").replace("{days}", String(fxStaleDays)).replace("{date}", st.rates?.lastSyncDate || "--")
    });
  }

  return { alerts, showPaydayBanner, curYM, todayStr, fxStaleDays };
}

function downloadCalendarEvent({ title, description, dateStr, uid }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ""))) return;
  const ymdCompact = dateStr.replace(/-/g, "");
  const cleanText = (s) => String(s || "").replace(/[\r\n,;]/g, " ").trim();
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//PureTech Wallet//Sovereign Ledger//EN",
    "BEGIN:VEVENT",
    `UID:${cleanText(uid || generateUniqueId("cal"))}@puretech.local`,
    `DTSTAMP:${ymdCompact}T080000Z`,
    `DTSTART;VALUE=DATE:${ymdCompact}`,
    `SUMMARY:${cleanText(title)}`,
    `DESCRIPTION:${cleanText(description)}`,
    "BEGIN:VALARM",
    "TRIGGER:-PT0M",
    "ACTION:DISPLAY",
    `DESCRIPTION:${cleanText(title)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR"
  ].join("\r\n");

  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `PureTech_Reminder_${ymdCompact}.ics`;
  a.click();
  URL.revokeObjectURL(url);
  showToast(tr('تم تحميل تذكير التقويم (.ics)', 'Calendar reminder downloaded (.ics)', 'Recordatorio descargado (.ics)'));
}

function notifyViaPWAIfEnabled(alerts, todayStr) {
  if (typeof navigator !== "undefined") {
    try {
      if (alerts.length > 0 && typeof navigator.setAppBadge === "function") {
        navigator.setAppBadge(alerts.length).catch?.(() => {});
      } else if (alerts.length === 0 && typeof navigator.clearAppBadge === "function") {
        navigator.clearAppBadge().catch?.(() => {});
      }
    } catch (_) {}
  }

  if (!appState?.settings?.pwaAlertsEnabled || alerts.length === 0) return;
  if (typeof window.Notification !== "function" || window.Notification.permission !== "granted") return;

  let notifiedMap = {};
  try {
    notifiedMap = JSON.parse(localStorage.getItem("puretech_wallet_notified_v1") || "{}") || {};
  } catch (_) {}

  const freshAlerts = alerts.filter(a => notifiedMap[a.id] !== todayStr);
  if (freshAlerts.length === 0) return;

  freshAlerts.forEach(a => { notifiedMap[a.id] = todayStr; });
  try {
    localStorage.setItem("puretech_wallet_notified_v1", JSON.stringify(notifiedMap));
  } catch (_) {}

  const top = freshAlerts[0];
  const body = freshAlerts.length > 1 ? `${top.desc} (+${freshAlerts.length - 1})` : top.desc;
  const opts = { body, icon: "./icons/icon-192.png", badge: "./icons/icon-192.png", tag: top.id };

  if (navigator.serviceWorker?.ready) {
    navigator.serviceWorker.ready.then(reg => {
      if (reg?.showNotification) reg.showNotification(top.title, opts);
      else new window.Notification(top.title, opts);
    }).catch(() => {});
  } else {
    try { new window.Notification(top.title, opts); } catch (_) {}
  }
}

function renderSmartAlertsAndPayday(data) {
  const { alerts, showPaydayBanner, todayStr, fxStaleDays } = evaluateWalletAlerts(data);
  const dict = i18n[appState?.settings?.lang || "ar"] || i18n.en;

  const banner = document.getElementById("paydayCheckinBanner");
  if (banner) {
    banner.classList.toggle("hidden", !showPaydayBanner);
  }

  const badgeDot = document.getElementById("alertsBadgeDot");
  if (badgeDot) {
    badgeDot.textContent = String(alerts.length);
    badgeDot.classList.toggle("hidden", alerts.length === 0);
  }

  const fxStaleBadge = document.getElementById("fxStaleWarningBadge");
  if (fxStaleBadge) {
    const isStale = fxStaleDays !== null && fxStaleDays >= 7;
    fxStaleBadge.classList.toggle("hidden", !isStale);
    if (isStale) {
      fxStaleBadge.textContent = (dict.fx_stale_badge || "Rates {days}d old").replace("{days}", String(fxStaleDays));
    }
  }

  const permEl = document.getElementById("pwaAlertPermStatus");
  const enableBtn = document.getElementById("btnEnablePwaAlerts");
  if (permEl) {
    const perm = (typeof window.Notification === "function" && window.Notification.permission) || "default";
    permEl.textContent = perm === "granted" && appState?.settings?.pwaAlertsEnabled
      ? tr('إشعارات الجهاز: مفعّلة', 'Device Alerts: Enabled', 'Alertas del Dispositivo: Activas')
      : (perm === "denied"
          ? (dict.pwa_alerts_denied || 'Blocked in browser')
          : tr('إشعارات الجهاز: متوقفة', 'Device Alerts: Off', 'Alertas del Dispositivo: Inactivas'));
  }
  if (enableBtn) {
    const isActive = typeof window.Notification === "function" && window.Notification.permission === "granted" && appState?.settings?.pwaAlertsEnabled;
    enableBtn.classList.toggle("hidden", Boolean(isActive));
  }

  const modalList = document.getElementById("alertsModalList");
  if (modalList) {
    if (alerts.length === 0) {
      modalList.innerHTML = `<div class="p-6 text-center text-xs text-subink atlas-well">${escapeHtml(dict.alerts_empty || 'No alerts today.')}</div>`;
    } else {
      modalList.innerHTML = alerts.map(a => {
        const icon = a.type === "payday"
          ? "fa-sack-dollar text-copper"
          : a.type === "budget"
            ? "fa-gauge-high text-warning"
            : a.type === "debt"
              ? "fa-hand-holding-dollar text-negative"
              : a.type === "fx"
                ? "fa-arrows-rotate text-ocean"
                : "fa-building-columns text-brand-400";
        let actionsHtml = "";
        if (a.type === "payday") {
          actionsHtml = `
            <div class="flex flex-wrap gap-1.5 pt-1">
              <button type="button" data-action="alert-log-salary" class="px-3 py-1.5 rounded-lg atlas-btn-accent text-[11px] font-bold">${escapeHtml(dict.btn_salary_received || 'Log Salary')}</button>
              <button type="button" data-action="alert-ack-salary" class="px-3 py-1.5 rounded-lg bg-surface border border-hairline text-[11px] font-bold text-positive">${escapeHtml(dict.btn_salary_already_logged || 'Already Logged')}</button>
            </div>
          `;
        } else if (a.type === "debt" && a.recordId) {
          actionsHtml = `
            <div class="flex flex-wrap gap-1.5 pt-1">
              <button type="button" data-action="pay-debt" data-id="${escapeHtml(a.recordId)}" class="px-3 py-1.5 rounded-lg bg-brand-600 text-white text-[11px] font-bold">${escapeHtml(dict.btn_pay_installment || 'Pay Installment')}</button>
              <button type="button" data-action="ics-debt" data-id="${escapeHtml(a.recordId)}" class="px-3 py-1.5 rounded-lg bg-surface border border-hairline text-[11px] font-bold text-ink">${escapeHtml(dict.btn_add_calendar_ics || 'Calendar (.ics)')}</button>
            </div>
          `;
        } else if (a.type === "certificate" && a.recordId) {
          actionsHtml = `
            <div class="flex flex-wrap gap-1.5 pt-1">
              <button type="button" data-action="redeem-cert" data-id="${escapeHtml(a.recordId)}" class="px-3 py-1.5 rounded-lg atlas-btn-primary text-[11px] font-bold">${escapeHtml(dict.btn_redeem_cert || 'Mark Redeemed')}</button>
              <button type="button" data-action="ics-cert" data-id="${escapeHtml(a.recordId)}" class="px-3 py-1.5 rounded-lg bg-surface border border-hairline text-[11px] font-bold text-ink">${escapeHtml(dict.btn_add_calendar_ics || 'Calendar (.ics)')}</button>
            </div>
          `;
        } else if (a.type === "fx") {
          actionsHtml = `
            <div class="flex flex-wrap gap-1.5 pt-1">
              <button type="button" data-action="alert-sync-fx" class="px-3 py-1.5 rounded-lg atlas-btn-primary text-[11px] font-bold">${escapeHtml(dict.btn_sync_now || 'Refresh Live Rates')}</button>
            </div>
          `;
        }
        return `
          <div class="atlas-well p-3.5 space-y-2 border ${a.severity === 'high' ? 'border-[rgb(var(--rgb-negative)/0.5)]' : 'border-hairline'}">
            <div class="flex items-start gap-2.5">
              <i class="fa-solid ${icon} mt-0.5 shrink-0" aria-hidden="true"></i>
              <div class="min-w-0">
                <h4 class="text-xs font-bold text-ink">${escapeHtml(a.title)}</h4>
                <p class="text-[11px] text-subink mt-0.5 font-mono blur-sensitive">${escapeHtml(a.desc)}</p>
              </div>
            </div>
            ${actionsHtml}
          </div>
        `;
      }).join("");
    }
  }

  notifyViaPWAIfEnabled(alerts, todayStr);
}

if (typeof window !== "undefined") {
  window.PureTechWallet = window.PureTechWallet || {};
  window.PureTechWallet.alerts = {
    getCertPayoutAmount,
    renderCertificatesSection,
    evaluateWalletAlerts,
    downloadCalendarEvent,
    notifyViaPWAIfEnabled,
    renderSmartAlertsAndPayday
  };
}
