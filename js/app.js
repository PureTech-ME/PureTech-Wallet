/**
 * PureTech Wallet - Core Application Engine, UI Renderer, Charts & Event Controllers
 */

let appState = getDefaultCleanState();
let wealthChart = null;
let pillarsChart = null;
let trendsChart = null;
let isPrintMode = false;

// Core math helpers (`sortByDateDesc`, `getCalculatedGoldRate`, `calculateFinancials`) live in js/modules/finance-math.js
function populateAccountSelect(selectIdOrEl, selectedId = "") {
  const el = typeof selectIdOrEl === "string" ? document.getElementById(selectIdOrEl) : selectIdOrEl;
  if (!el) return;
  const accounts = (appState?.accounts || []).filter(a => !a.archived);
  const allAccounts = accounts.length > 0 ? accounts : (appState?.accounts || []);
  el.innerHTML = allAccounts.map(a => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.name)}</option>`).join("");
  const exists = allAccounts.some(a => a.id === selectedId);
  if (selectedId && exists) {
    el.value = selectedId;
  } else if (allAccounts[0]) {
    el.value = allAccounts[0].id;
  }
}

function getAccountNameById(accId) {
  if (!accId) return "";
  const found = (appState?.accounts || []).find(a => a.id === accId);
  return found ? found.name : "";
}

// Helper for trilingual runtime texts (Arabic, English, Spanish)
function tr(arText, enText, esText) {
  const lang = appState?.settings?.lang || "en";
  if (lang === "ar") return arText;
  if (lang === "es") return esText || enText;
  return enText;
}

// Toast Notification helper (Atlas Oasis)
function showToast(message, type = "success") {
  const container = document.getElementById("toastContainer");
  if (!container) return;
  const toast = document.createElement("div");
  const variantClasses = type === "success"
    ? "border-[rgb(var(--rgb-positive)/0.45)] text-positive"
    : type === "error"
      ? "border-[rgb(var(--rgb-negative)/0.45)] text-negative"
      : "border-[rgb(var(--rgb-brand-400)/0.45)] text-brand-400";
  toast.className = `pointer-events-auto atlas-dialog flex items-center gap-2.5 px-4 py-3 text-xs font-bold ${variantClasses}`;
  const icon = type === "success" ? "fa-circle-check" : type === "error" ? "fa-circle-xmark" : "fa-circle-info";
  const iconEl = document.createElement("i");
  iconEl.className = `fa-solid ${icon} text-sm shrink-0`;
  iconEl.setAttribute("aria-hidden", "true");
  const spanEl = document.createElement("span");
  spanEl.textContent = String(message ?? "");
  toast.appendChild(iconEl);
  toast.appendChild(spanEl);
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transition = "opacity 220ms ease-out";
    setTimeout(() => toast.remove(), 260);
  }, 3200);
}

// Accessible Modal Focus & Promise Cleanup Manager
let activeConfirmCleanup = null;
let activePwdCleanup = null;
let activeCurrMigrateCleanup = null;
let activeTourCloseCleanup = null;
let activeTourRefresh = null;
const modalFocusReturnMap = new WeakMap();

function getFocusableElements(container) {
  if (!container) return [];
  return [...container.querySelectorAll(
    'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  )].filter(el => el.offsetParent !== null || el.getClientRects().length > 0);
}

function openAccessibleModal(modal, initialFocusEl = null) {
  if (!modal) return;
  if (document.activeElement && document.activeElement !== document.body && !modal.contains(document.activeElement)) {
    modalFocusReturnMap.set(modal, document.activeElement);
  }
  modal.classList.remove("hidden");
  requestAnimationFrame(() => {
    if (initialFocusEl && typeof initialFocusEl.focus === "function") {
      initialFocusEl.focus();
    } else {
      const focusables = getFocusableElements(modal);
      if (focusables.length > 0) focusables[0].focus();
    }
  });
}

function closeAccessibleModal(modal) {
  if (!modal || modal.classList.contains("hidden")) return;
  modal.classList.add("hidden");
  const opener = modalFocusReturnMap.get(modal);
  if (opener && typeof opener.focus === "function" && opener.isConnected) {
    opener.focus();
  }
  modalFocusReturnMap.delete(modal);
}

function dismissDialogById(modal) {
  if (!modal) return;
  if (modal.id === "pinLockScreen" || modal.id === "vaultUnlockModal") return;
  if (modal.id === "confirmModal" && typeof activeConfirmCleanup === "function") {
    activeConfirmCleanup(false);
    return;
  }
  if (modal.id === "passwordPromptModal" && typeof activePwdCleanup === "function") {
    activePwdCleanup(null);
    return;
  }
  if (modal.id === "currencyMigrateModal" && typeof activeCurrMigrateCleanup === "function") {
    activeCurrMigrateCleanup("cancel");
    return;
  }
  if (modal.id === "tourTooltip" && typeof activeTourCloseCleanup === "function") {
    activeTourCloseCleanup();
    return;
  }
  closeAccessibleModal(modal);
}

// Utility: Debounce function for 60fps responsive UI
function debounce(func, wait = 180) {
  let timeout;
  return function executedFunction(...args) {
    const later = () => {
      clearTimeout(timeout);
      func(...args);
    };
    clearTimeout(timeout);
    timeout = setTimeout(later, wait);
  };
}

// Currency Formatter - Respects currency decimal precision (e.g. 3 decimals for KWD/OMR) and Western numerals
function formatMoney(amount, forceRaw = false) {
  const curr = appState?.settings?.currency || "EGP";
  if (appState?.settings?.privacyMode && !forceRaw) {
    return `•••••• ${curr}`;
  }
  const dec = typeof getCurrencyDecimals === "function" ? getCurrencyDecimals(curr) : 2;
  const num = Number(amount || 0);
  const epsilon = dec >= 3 ? 0.0005 : 0.005;
  const rounded = typeof roundCurrency === "function" ? roundCurrency(num, curr) : num;
  const val = Math.abs(rounded) < epsilon ? 0 : rounded;
  const formatted = val.toLocaleString("en-US", {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec
  });
  return `${formatted} ${curr}`;
}

function formatForeignMoney(amount, currencyCode, forceRaw = false) {
  const safeCurr = escapeHtml(currencyCode || "");
  if (appState?.settings?.privacyMode && !forceRaw) {
    return safeCurr ? `•••••• ${safeCurr}` : "••••••";
  }
  const dec = typeof getCurrencyDecimals === "function" ? getCurrencyDecimals(currencyCode) : 2;
  const rounded = typeof roundCurrency === "function" ? roundCurrency(amount, currencyCode) : Number(amount || 0);
  return `${rounded.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })}${safeCurr ? ` ${safeCurr}` : ""}`;
}

// Custom Confirmation Dialog
function requestConfirmation(title, message) {
  return new Promise((resolve) => {
    if (typeof activeConfirmCleanup === "function") {
      activeConfirmCleanup(false);
    }

    const modal = document.getElementById("confirmModal");
    const titleEl = document.getElementById("confirmModalTitle");
    const msgEl = document.getElementById("confirmModalMessage");
    const btnOk = document.getElementById("btnConfirmOk");
    const btnCancel = document.getElementById("btnConfirmCancel");

    titleEl.textContent = title;
    msgEl.textContent = message;

    const cleanup = (confirmed) => {
      activeConfirmCleanup = null;
      closeAccessibleModal(modal);
      btnOk.onclick = null;
      btnCancel.onclick = null;
      resolve(confirmed);
    };

    activeConfirmCleanup = cleanup;
    btnOk.onclick = () => cleanup(true);
    btnCancel.onclick = () => cleanup(false);
    openAccessibleModal(modal, btnCancel);
  });
}

// Pagination & Cashflow Period State
const paginationState = {
  pageSize: 10,
  incomesPage: 1,
  obligationsPage: 1,
  creatorTxPage: 1,
  freelanceTxPage: 1,
  assetsPage: 1,
  projectsPage: 1,
  selectedPeriod: "all"
};

window.changePaginationPage = function(target, page) {
  if (target === "incomes") paginationState.incomesPage = page;
  else if (target === "obligations") paginationState.obligationsPage = page;
  else if (target === "creatorTx") paginationState.creatorTxPage = page;
  else if (target === "freelanceTx") paginationState.freelanceTxPage = page;
  else if (target === "assets") paginationState.assetsPage = page;
  else if (target === "projects") paginationState.projectsPage = page;
  renderAll();
};

function renderPagination(containerId, target, currentPage, totalItems, pageSize = 10) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalItems <= pageSize) {
    container.innerHTML = totalItems > 0
      ? `<div class="w-full flex items-center justify-between text-xs text-subink font-mono py-1">
           <span>${(i18n[appState.settings.lang] || i18n.en).items_count?.replace("{count}", totalItems) || `(${totalItems} items)`}</span>
         </div>`
      : "";
    return;
  }

  if (currentPage > totalPages) currentPage = totalPages;
  if (currentPage < 1) currentPage = 1;

  const lang = appState.settings.lang;
  const dict = i18n[lang] || i18n.en;
  const infoText = (dict.page_info || "Page {current} of {total}").replace("{current}", currentPage).replace("{total}", totalPages);
  const countText = (dict.items_count || "({count} items)").replace("{count}", totalItems);

  const prevDisabled = currentPage <= 1;
  const nextDisabled = currentPage >= totalPages;

  let pageButtonsHtml = "";
  for (let p = 1; p <= totalPages; p++) {
    if (totalPages > 7) {
      if (p !== 1 && p !== totalPages && Math.abs(p - currentPage) > 1) {
        if (p === 2 || p === totalPages - 1) {
          pageButtonsHtml += `<span class="px-1 text-subink text-xs font-mono">…</span>`;
        }
        continue;
      }
    }
    const isActive = p === currentPage;
    pageButtonsHtml += `
      <button type="button" data-action="paginate" data-target="${target}" data-page="${p}" class="min-w-[28px] h-7 px-2 rounded-lg text-xs font-mono font-bold transition-colors ${
        isActive
          ? 'bg-brand-600 text-white'
          : 'bg-well hover:border-[var(--color-border-strong)] text-subink hover:text-ink border border-hairline'
      }">${p}</button>
    `;
  }

  container.innerHTML = `
    <div class="flex items-center gap-2 font-mono text-xs text-subink">
      <span>${infoText}</span>
      <span>${countText}</span>
    </div>
    <div class="flex items-center gap-1">
      <button type="button" ${prevDisabled ? 'disabled' : ''} data-action="paginate" data-target="${target}" data-page="${currentPage - 1}"
        class="px-2.5 h-7 rounded-lg text-xs font-semibold transition-colors ${
          prevDisabled
            ? 'bg-well text-subink border border-hairline cursor-not-allowed opacity-45'
            : 'bg-surface hover:bg-well text-ink border border-hairline'
        }">${dict.page_prev || 'Previous'}</button>

      <div class="flex items-center gap-1">${pageButtonsHtml}</div>

      <button type="button" ${nextDisabled ? 'disabled' : ''} data-action="paginate" data-target="${target}" data-page="${currentPage + 1}"
        class="px-2.5 h-7 rounded-lg text-xs font-semibold transition-colors ${
          nextDisabled
            ? 'bg-well text-subink border border-hairline cursor-not-allowed opacity-45'
            : 'bg-surface hover:bg-well text-ink border border-hairline'
        }">${dict.page_next || 'Next'}</button>
    </div>
  `;
}

// calculateFinancials() lives in js/modules/finance-math.js

// Online / Offline Network Status Detector
function updateOnlineStatusUI() {
  const dot = document.getElementById("networkStatusDot");
  const text = document.getElementById("networkStatusText");
  const lang = appState?.settings?.lang || "ar";
  const dict = i18n[lang] || i18n.en;

  if (navigator.onLine) {
    if (dot) dot.className = "w-2 h-2 rounded-full bg-[var(--color-positive)] shrink-0";
    if (text) text.textContent = dict.status_online || "Online";
  } else {
    if (dot) dot.className = "w-2 h-2 rounded-full bg-[var(--color-accent)] shrink-0";
    if (text) text.textContent = dict.status_offline || "100% Offline";
  }
}

// Backup Reminder Counter
let userOperationsCounter = 0;
function trackOperationAndRemind() {
  if (appState && appState.isDemoMode) {
    appState.isDemoMode = false;
  }
  userOperationsCounter++;
  if (userOperationsCounter >= 8) {
    const lang = appState?.settings?.lang || "ar";
    const dict = i18n[lang] || i18n.en;
    showToast(dict.backup_reminder_msg || "Remember to export a backup!", "info");
    userOperationsCounter = 0;
  }
}

function updateThemeUI() {
  const isLight = appState?.settings?.theme === "light";
  const htmlEl = document.documentElement;
  const icon = document.getElementById("iconThemeToggle");
  const meta = document.getElementById("metaThemeColor");
  if (isLight) {
    htmlEl.classList.remove("dark");
    htmlEl.classList.add("light-theme");
    if (icon) icon.className = "fa-solid fa-moon text-sm text-brand-400";
    if (meta) meta.setAttribute("content", "#F4F8F7");
  } else {
    htmlEl.classList.remove("light-theme");
    htmlEl.classList.add("dark");
    if (icon) icon.className = "fa-solid fa-sun text-sm text-copper";
    if (meta) meta.setAttribute("content", "#071316");
  }
}

function formatMoMBadge(elId, pct, invertGood = false) {
  const el = document.getElementById(elId);
  if (!el) return;
  if (pct === null || pct === undefined || isNaN(pct)) {
    el.textContent = "";
    return;
  }
  const sign = pct >= 0 ? "+" : "";
  const arrow = pct >= 0 ? "▲" : "▼";
  const isGood = invertGood ? pct <= 0 : pct >= 0;
  el.className = `text-[11px] font-mono font-bold ${isGood ? "text-positive" : "text-negative"}`;
  el.textContent = `${arrow} ${sign}${pct.toFixed(1)}% ${tr("عن الشهر السابق", "MoM", "MoM")}`;
}

function updatePrivacyUI() {
  const isPrivate = Boolean(appState?.settings?.privacyMode);
  const icon = document.getElementById("iconPrivacyToggle");
  const btn = document.getElementById("btnTogglePrivacy");
  const lang = appState?.settings?.lang || "ar";
  const dict = i18n[lang] || i18n.en;

  if (icon) {
    icon.className = isPrivate ? "fa-solid fa-eye-slash text-sm text-warning" : "fa-solid fa-eye text-sm text-subink";
  }
  if (btn) {
    const label = isPrivate ? (dict.btn_privacy_show || "Show balances") : (dict.btn_privacy_hide || "Hide balances");
    btn.setAttribute("title", label);
    btn.setAttribute("aria-label", label);
    btn.setAttribute("aria-pressed", String(isPrivate));
  }
}

// UI Rendering Engine
function updateLanguageUI() {
  const lang = appState.settings.lang;
  const dict = i18n[lang] || i18n.en;

  document.documentElement.lang = lang;
  document.documentElement.dir = (lang === "ar") ? "rtl" : "ltr";

  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (dict[key]) {
      el.textContent = dict[key];
    }
  });

  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    const key = el.getAttribute("data-i18n-placeholder");
    if (dict[key]) {
      el.setAttribute("placeholder", dict[key]);
    }
  });

  document.querySelectorAll("[data-i18n-title]").forEach((el) => {
    const key = el.getAttribute("data-i18n-title");
    if (dict[key]) {
      el.setAttribute("title", dict[key]);
    }
  });

  document.querySelectorAll("[data-i18n-aria]").forEach((el) => {
    const key = el.getAttribute("data-i18n-aria");
    if (dict[key]) {
      el.setAttribute("aria-label", dict[key]);
    }
  });

  document.querySelectorAll(".lang-btn").forEach((btn) => {
    if (btn.getAttribute("data-lang") === lang) {
      btn.className = "lang-btn px-2.5 py-1.5 text-xs font-bold rounded-lg transition-colors bg-brand-600 text-white";
      btn.setAttribute("aria-pressed", "true");
    } else {
      btn.className = "lang-btn px-2.5 py-1.5 text-xs font-bold rounded-lg transition-colors text-subink hover:text-ink";
      btn.setAttribute("aria-pressed", "false");
    }
  });

  if (typeof activeTourRefresh === "function") activeTourRefresh();

  document.querySelectorAll(".curr-tag").forEach((el) => {
    el.textContent = appState.settings.currency;
  });
  const baseCurrLabel = document.getElementById("ratesBaseCurrency");
  if (baseCurrLabel) baseCurrLabel.textContent = appState.settings.currency;

  const baseOpt1 = document.getElementById("txCurrencyBaseOpt");
  if (baseOpt1) baseOpt1.textContent = `${appState.settings.currency} (${tr('الأساسية', 'Base', 'Base')})`;
  const baseOpt2 = document.getElementById("flCurrencyBaseOpt");
  if (baseOpt2) baseOpt2.textContent = `${appState.settings.currency} (${tr('الأساسية', 'Base', 'Base')})`;
  const baseOpt3 = document.getElementById("creatorCurrencyBaseOpt");
  if (baseOpt3) baseOpt3.textContent = `${appState.settings.currency} (${tr('الأساسية', 'Base', 'Base')})`;
  const baseOptCert = document.getElementById("certCurrencyBaseOpt");
  if (baseOptCert) baseOptCert.textContent = `${appState.settings.currency} (${tr('الأساسية', 'Base', 'Base')})`;

  const paydayInput = document.getElementById("paydayDayInput");
  if (paydayInput) paydayInput.value = String(appState?.settings?.paydayDay || 27);

  const pinInp = document.getElementById("inputSettingsPin");
  if (pinInp) {
    pinInp.placeholder = appState?.settings?.pinEnabled
      ? (dict.pin_protected_placeholder || tr("•••• (محمي)", "•••• (Protected)", "•••• (Protegido)"))
      : "••••";
  }

  updateThemeUI();
  updatePrivacyUI();
  updateOnlineStatusUI();
}

function renderAll() {
  const data = calculateFinancials();
  const lang = appState.settings.lang;

  const usdVal = Number(appState.rates.usd || 0);
  const eurVal = Number(appState.rates.eur || 0);
  const goldVal = Number(appState.rates.gold || 0);
  document.getElementById("tickerUsd").textContent = (usdVal > 0 && usdVal < 1) ? usdVal.toFixed(3) : usdVal.toFixed(2);
  document.getElementById("tickerEur").textContent = (eurVal > 0 && eurVal < 1) ? eurVal.toFixed(3) : eurVal.toFixed(2);
  document.getElementById("tickerGold").textContent = goldVal.toLocaleString("en-US", { minimumFractionDigits: (goldVal > 0 && goldVal < 1000) ? 2 : 0, maximumFractionDigits: 2 });
  document.getElementById("currencySelect").value = appState.settings.currency;

  document.getElementById("rateInputUsd").value = appState.rates.usd;
  document.getElementById("rateInputEur").value = appState.rates.eur;
  document.getElementById("rateInputGold").value = appState.rates.gold;

  const autoSyncToggle = document.getElementById("autoSyncRatesToggle");
  if (autoSyncToggle) autoSyncToggle.checked = appState.settings.autoSyncRates !== false;

  const syncStatusEl = document.getElementById("lastSyncStatusText");
  if (syncStatusEl) {
    if (appState.rates.lastSyncTime) {
      syncStatusEl.textContent = appState.rates.lastSyncTime;
    } else {
      syncStatusEl.textContent = (i18n[lang] || i18n.en).sync_status_never;
    }
  }

  document.getElementById("kpiNetWorth").textContent = formatMoney(data.totalNetWorth);
  const debtBadgeEl = document.getElementById("kpiNetWorthDebtBadge");
  if (debtBadgeEl) {
    debtBadgeEl.textContent = data.totalOwedByMe > 0 ? `(-${formatMoney(data.totalOwedByMe)} ${tr('ديون', 'Debts', 'Deudas')})` : "";
  }
  document.getElementById("kpiLiquidity").textContent = formatMoney(data.liquidCash);
  const freeLiqEl = document.getElementById("kpiFreeLiquidity");
  const earmarkedEl = document.getElementById("kpiEarmarkedGoals");
  if (freeLiqEl) {
    freeLiqEl.textContent = formatMoney(data.freeLiquidCash);
    freeLiqEl.classList.toggle("text-negative", data.freeLiquidCash < 0);
    freeLiqEl.classList.toggle("text-positive", data.freeLiquidCash >= 0);
  }
  if (earmarkedEl) {
    earmarkedEl.textContent = formatMoney(data.earmarkedGoalsCash || 0);
  }
  document.getElementById("kpiAssetsValue").textContent = formatMoney(data.totalAssetsValue);
  document.getElementById("kpiOnlineEarnings").textContent = formatMoney(data.allTimeOnlineNet);
  formatMoMBadge("kpiOnlineMoM", data.onlineMoM, false);
  formatMoMBadge("eqIncomeMoM", data.incomeMoM, false);
  formatMoMBadge("eqObligationsMoM", data.obligationsMoM, true);

  // Toggle Demo Banner & Empty State Onboarding Launchpad
  const demoBanner = document.getElementById("demoModeBanner");
  if (demoBanner) {
    if (appState.isDemoMode) demoBanner.classList.remove("hidden");
    else demoBanner.classList.add("hidden");
  }

  const totalRecordCount =
    (appState.personalIncomes?.length || 0) +
    (appState.personalObligations?.length || 0) +
    (appState.assets?.length || 0) +
    (appState.certificates?.length || 0) +
    (appState.creatorTransactions?.length || 0) +
    (appState.freelanceTransactions?.length || 0) +
    (appState.debts?.length || 0) +
    (appState.savingsGoals?.length || 0) +
    (appState.freelanceProjects?.length || 0) +
    (appState.accountTransfers?.length || 0);

  const onboardingEl = document.getElementById("onboardingLaunchpad");
  if (onboardingEl) {
    if (totalRecordCount === 0) onboardingEl.classList.remove("hidden");
    else onboardingEl.classList.add("hidden");
  }

  // Financial Health Intelligence Indicators
  const dict = i18n[lang] || i18n.en;
  const kpiSavingsRateEl = document.getElementById("kpiSavingsRate");
  const savingsBadgeEl = document.getElementById("kpiSavingsBadge");
  if (kpiSavingsRateEl && savingsBadgeEl) {
    kpiSavingsRateEl.textContent = `${data.savingsRate.toFixed(1)}%`;
    if (data.personalIncome <= 0 && data.personalObligations <= 0) {
      savingsBadgeEl.className = "px-3 py-1 rounded-full text-xs font-bold bg-well text-subink border border-hairline";
      savingsBadgeEl.textContent = dict.badge_runway_none || "No Data Yet";
    } else if (data.savingsRate >= 20) {
      savingsBadgeEl.className = "px-3 py-1 rounded-full text-xs font-bold bg-positive-soft text-positive border";
      savingsBadgeEl.textContent = dict.badge_savings_high || "Excellent (>20%)";
    } else if (data.savingsRate >= 10) {
      savingsBadgeEl.className = "px-3 py-1 rounded-full text-xs font-bold bg-warning-soft text-warning border";
      savingsBadgeEl.textContent = dict.badge_savings_fair || "Moderate (10-20%)";
    } else {
      savingsBadgeEl.className = "px-3 py-1 rounded-full text-xs font-bold bg-negative-soft text-negative border";
      savingsBadgeEl.textContent = dict.badge_savings_low || "Low (<10%)";
    }
  }

  const runwayEl = document.getElementById("kpiEmergencyRunway");
  const runwayBadgeEl = document.getElementById("kpiRunwayBadge");
  if (runwayEl && runwayBadgeEl) {
    if (data.runwayMonths === null) {
      runwayEl.textContent = dict.runway_no_data || "Log income & expenses to measure";
      runwayBadgeEl.className = "px-3 py-1 rounded-full text-xs font-bold bg-well text-subink border border-hairline shrink-0";
      runwayBadgeEl.textContent = dict.badge_runway_none || "No Data Yet";
    } else if (data.runwayMonths < 0) {
      runwayEl.textContent = dict.runway_deficit || "0 Months (Deficit)";
      runwayBadgeEl.className = "px-3 py-1 rounded-full text-xs font-bold bg-negative-soft text-negative border shrink-0";
      runwayBadgeEl.textContent = dict.badge_runway_low || "Critical (<3 mo)";
    } else if (data.runwayMonths >= 999) {
      runwayEl.textContent = dict.runway_infinite || "Cash Cushion (Zero Burn)";
      runwayBadgeEl.className = "px-3 py-1 rounded-full text-xs font-bold bg-positive-soft text-positive border shrink-0";
      runwayBadgeEl.textContent = dict.badge_runway_high || "Safe (>6 mo)";
    } else {
      runwayEl.textContent = `${data.runwayMonths.toFixed(1)} ${dict.runway_months || 'Months'}`;
      if (data.runwayMonths >= 6) {
        runwayBadgeEl.className = "px-3 py-1 rounded-full text-xs font-bold bg-positive-soft text-positive border shrink-0";
        runwayBadgeEl.textContent = dict.badge_runway_high || "Safe (>6 mo)";
      } else if (data.runwayMonths >= 3) {
        runwayBadgeEl.className = "px-3 py-1 rounded-full text-xs font-bold bg-warning-soft text-warning border shrink-0";
        runwayBadgeEl.textContent = dict.badge_runway_med || "Adequate (3-6 mo)";
      } else {
        runwayBadgeEl.className = "px-3 py-1 rounded-full text-xs font-bold bg-negative-soft text-negative border shrink-0";
        runwayBadgeEl.textContent = dict.badge_runway_low || "Critical (<3 mo)";
      }
    }
  }

  const toggle = document.getElementById("includeOnlineToggle");
  toggle.checked = appState.settings.includeOnline;

  // Period / Month Selector Dynamic Population
  const periodSelect = document.getElementById("cashflowPeriodSelect");
  if (periodSelect) {
    const rawMonths = new Set();
    appState.personalIncomes.forEach(i => { if (i.date) rawMonths.add(i.date.substring(0, 7)); });
    appState.personalObligations.forEach(o => { if (o.date) rawMonths.add(o.date.substring(0, 7)); });
    appState.creatorTransactions.forEach(t => { if (t.date) rawMonths.add(t.date.substring(0, 7)); });
    appState.freelanceTransactions.forEach(t => { if (t.date) rawMonths.add(t.date.substring(0, 7)); });
    (appState.freelanceProjects || []).forEach(p => (p.payments || []).forEach(pmt => { if (pmt.date) rawMonths.add(pmt.date.substring(0, 7)); }));
    const currentYearMonth = getLocalTodayStr().substring(0, 7);
    rawMonths.add(currentYearMonth);

    const sortedMonths = Array.from(rawMonths).sort().reverse();
    const periodDict = i18n[lang] || i18n.en;
    
    let optionsHtml = `<option value="all">${periodDict.filter_all_time || "All Time (Cumulative)"}</option>`;
    sortedMonths.forEach(m => {
      const isCurrent = m === currentYearMonth ? ` (${lang === 'ar' ? 'الشهر الحالي' : lang === 'es' ? 'Mes actual' : 'Current Month'})` : '';
      optionsHtml += `<option value="${m}">${m}${isCurrent}</option>`;
    });

    periodSelect.innerHTML = optionsHtml;
    periodSelect.value = paginationState.selectedPeriod || "all";
  }

  // Monthly Cashflow Equation Cards
  document.getElementById("eqTotalIncome").textContent = formatMoney(data.personalIncome);
  document.getElementById("eqTotalObligations").textContent = formatMoney(data.personalObligations);
  document.getElementById("eqNetBalance").textContent = formatMoney(data.personalNet);

  const savingsRateEl = document.getElementById("eqSavingsRate");
  if (savingsRateEl) {
    savingsRateEl.textContent = `${data.savingsRate.toFixed(1)}%`;
  }

  // Monthly Spending Budget Cap & Progress Bar (Evaluated strictly against targetBudgetMonth)
  const budgetStatusText = document.getElementById("budgetStatusText");
  const budgetProgressBar = document.getElementById("budgetProgressBar");
  const budgetAlertBadge = document.getElementById("budgetAlertBadge");

  if (budgetStatusText && budgetProgressBar) {
    const budgetConfig = appState.monthlyBudget || { enabled: false, amount: 0 };
    const spent = data.budgetPeriodObligations;
    if (budgetConfig.enabled && budgetConfig.amount > 0) {
      const limit = budgetConfig.amount;
      const pct = Math.round((spent / limit) * 100);

      budgetStatusText.textContent = `[${data.targetBudgetMonth}] ${formatMoney(spent)} / ${formatMoney(limit)} (${pct}%)`;
      budgetProgressBar.style.width = `${Math.min(100, pct)}%`;

      if (pct > 100) {
        budgetProgressBar.className = "h-full bg-[var(--color-negative)] transition-[width] duration-300 rounded-full";
        if (budgetAlertBadge) budgetAlertBadge.classList.remove("hidden");
      } else if (pct >= 80) {
        budgetProgressBar.className = "h-full bg-[var(--color-warning)] transition-[width] duration-300 rounded-full";
        if (budgetAlertBadge) budgetAlertBadge.classList.add("hidden");
      } else {
        budgetProgressBar.className = "h-full bg-[var(--color-positive)] transition-[width] duration-300 rounded-full";
        if (budgetAlertBadge) budgetAlertBadge.classList.add("hidden");
      }
    } else {
      budgetStatusText.textContent = `[${data.targetBudgetMonth}] ${formatMoney(spent)}`;
      budgetProgressBar.style.width = "0%";
      budgetProgressBar.className = "h-full bg-hairline transition-[width] duration-300 rounded-full";
      if (budgetAlertBadge) budgetAlertBadge.classList.add("hidden");
    }
  }

  // Period-filtered personal lists
  const selectedPeriod = paginationState.selectedPeriod;
  const isPeriodFiltered = selectedPeriod && selectedPeriod !== "all";

  const periodIncomes = sortByDateDesc(isPeriodFiltered
    ? appState.personalIncomes.filter(inc => (inc.date || "").startsWith(selectedPeriod))
    : appState.personalIncomes);

  const incQuery = (document.getElementById("searchIncomesInput")?.value || "").trim().toLowerCase();
  const visibleIncomes = incQuery
    ? periodIncomes.filter(inc => {
        const catLabel = (categoriesMap.personal_income[inc.category]?.[lang] || inc.category).toLowerCase();
        const titleMatch = (inc.title || "").toLowerCase().includes(incQuery);
        const catMatch = catLabel.includes(incQuery);
        const currMatch = (inc.currency || "").toLowerCase().includes(incQuery);
        const amtMatch = String(inc.amount).includes(incQuery) || (inc.foreignAmount && String(inc.foreignAmount).includes(incQuery));
        return titleMatch || catMatch || currMatch || amtMatch;
      })
    : periodIncomes;

  // Pagination for Incomes
  const incPageSize = isPrintMode ? Math.max(1, visibleIncomes.length) : paginationState.pageSize;
  const incTotal = visibleIncomes.length;
  const incTotalPages = Math.max(1, Math.ceil(incTotal / incPageSize));
  if (paginationState.incomesPage > incTotalPages) paginationState.incomesPage = incTotalPages;
  const incStart = (paginationState.incomesPage - 1) * incPageSize;
  const pagedIncomes = visibleIncomes.slice(incStart, incStart + incPageSize);

  const incList = document.getElementById("incomesList");
  if (visibleIncomes.length === 0) {
    incList.innerHTML = `<div class="p-6 text-center text-xs text-subink">${
      periodIncomes.length === 0
        ? tr('لا توجد مداخيل مسجلة في هذه الفترة', 'No incomes logged in this period', 'No hay ingresos registrados en este período')
        : tr('لا توجد نتائج مطابقة للبحث', 'No matching results', 'No hay resultados que coincidan')
    }</div>`;
  } else {
    incList.innerHTML = pagedIncomes.map((inc) => {
      const catLabel = categoriesMap.personal_income[inc.category]?.[lang] || inc.category;
      const accName = getAccountNameById(inc.accountId);
      return `
        <div class="flex items-center justify-between gap-2 p-3 rounded-xl atlas-well hover:border-[var(--color-border-strong)] transition-colors">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-8 h-8 rounded-lg bg-positive-soft text-positive border flex items-center justify-center text-xs shrink-0" aria-hidden="true">
              <i class="fa-solid fa-arrow-down"></i>
            </div>
            <div class="min-w-0">
              <h5 class="text-xs font-bold text-ink truncate">${escapeHtml(inc.title)}</h5>
              <div class="flex flex-wrap items-center gap-2 text-[11px] text-subink mt-0.5">
                <span class="bg-surface px-1.5 py-0.5 rounded border border-hairline">${escapeHtml(catLabel)}</span>
                ${accName ? `<span class="bg-surface px-1.5 py-0.5 rounded border border-hairline text-brand-400">${escapeHtml(accName)}</span>` : ''}
                <span class="font-mono">${inc.date}</span>
              </div>
            </div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <div class="text-end">
              <span class="text-xs font-mono font-bold text-positive blur-sensitive num-tabular">+${formatMoney(inc.amount)}</span>
              ${(inc.currency && inc.currency !== appState.settings.currency && inc.foreignAmount) ? `<span class="text-[10px] font-mono text-subink block font-normal blur-sensitive">(${formatForeignMoney(inc.foreignAmount, inc.currency)})</span>` : ''}
            </div>
            <button type="button" data-action="edit-personal" data-tx-type="income" data-id="${escapeHtml(inc.id)}" aria-label="${tr('تعديل الدخل', 'Edit income', 'Editar ingreso')}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-brand-400 hover:bg-surface transition-colors" title="${tr('تعديل الدخل', 'Edit income', 'Editar ingreso')}">
              <i class="fa-solid fa-pen-to-square text-xs" aria-hidden="true"></i>
            </button>
            <button type="button" data-action="delete-income" data-id="${escapeHtml(inc.id)}" aria-label="${tr('حذف الدخل', 'Delete income', 'Eliminar ingreso')}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-negative hover:bg-surface transition-colors" title="${tr('حذف الدخل', 'Delete income', 'Eliminar ingreso')}">
              <i class="fa-solid fa-trash-can text-xs" aria-hidden="true"></i>
            </button>
          </div>
        </div>
      `;
    }).join("");
  }
  renderPagination("incomesPagination", "incomes", paginationState.incomesPage, incTotal, incPageSize);

  const periodObligations = sortByDateDesc(isPeriodFiltered
    ? appState.personalObligations.filter(exp => (exp.date || "").startsWith(selectedPeriod))
    : appState.personalObligations);

  const expQuery = (document.getElementById("searchObligationsInput")?.value || "").trim().toLowerCase();
  const visibleObligations = expQuery
    ? periodObligations.filter(exp => {
        const catLabel = (categoriesMap.personal_expense[exp.category]?.[lang] || exp.category).toLowerCase();
        const titleMatch = (exp.title || "").toLowerCase().includes(expQuery);
        const catMatch = catLabel.includes(expQuery);
        const currMatch = (exp.currency || "").toLowerCase().includes(expQuery);
        const amtMatch = String(exp.amount).includes(expQuery) || (exp.foreignAmount && String(exp.foreignAmount).includes(expQuery));
        return titleMatch || catMatch || currMatch || amtMatch;
      })
    : periodObligations;

  // Pagination for Obligations
  const expPageSize = isPrintMode ? Math.max(1, visibleObligations.length) : paginationState.pageSize;
  const expTotal = visibleObligations.length;
  const expTotalPages = Math.max(1, Math.ceil(expTotal / expPageSize));
  if (paginationState.obligationsPage > expTotalPages) paginationState.obligationsPage = expTotalPages;
  const expStart = (paginationState.obligationsPage - 1) * expPageSize;
  const pagedObligations = visibleObligations.slice(expStart, expStart + expPageSize);

  const expList = document.getElementById("obligationsList");
  if (visibleObligations.length === 0) {
    expList.innerHTML = `<div class="p-6 text-center text-xs text-subink">${
      periodObligations.length === 0
        ? tr('لا توجد التزامات مسجلة في هذه الفترة', 'No obligations logged in this period', 'No hay obligaciones registradas en este período')
        : tr('لا توجد نتائج مطابقة للبحث', 'No matching results', 'No hay resultados que coincidan')
    }</div>`;
  } else {
    expList.innerHTML = pagedObligations.map((exp) => {
      const catLabel = categoriesMap.personal_expense[exp.category]?.[lang] || exp.category;
      const accName = getAccountNameById(exp.accountId);
      return `
        <div class="flex items-center justify-between gap-2 p-3 rounded-xl atlas-well hover:border-[var(--color-border-strong)] transition-colors">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-8 h-8 rounded-lg bg-negative-soft text-negative border flex items-center justify-center text-xs shrink-0" aria-hidden="true">
              <i class="fa-solid fa-arrow-up"></i>
            </div>
            <div class="min-w-0">
              <h5 class="text-xs font-bold text-ink truncate">${escapeHtml(exp.title)}</h5>
              <div class="flex flex-wrap items-center gap-2 text-[11px] text-subink mt-0.5">
                <span class="bg-surface px-1.5 py-0.5 rounded border border-hairline">${escapeHtml(catLabel)}</span>
                ${accName ? `<span class="bg-surface px-1.5 py-0.5 rounded border border-hairline text-brand-400">${escapeHtml(accName)}</span>` : ''}
                <span class="font-mono">${exp.date}</span>
              </div>
            </div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <div class="text-end">
              <span class="text-xs font-mono font-bold text-negative blur-sensitive num-tabular">-${formatMoney(exp.amount)}</span>
              ${(exp.currency && exp.currency !== appState.settings.currency && exp.foreignAmount) ? `<span class="text-[10px] font-mono text-subink block font-normal blur-sensitive">(${formatForeignMoney(exp.foreignAmount, exp.currency)})</span>` : ''}
            </div>
            <button type="button" data-action="edit-personal" data-tx-type="expense" data-id="${escapeHtml(exp.id)}" aria-label="${tr('تعديل الالتزام', 'Edit obligation', 'Editar obligación')}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-brand-400 hover:bg-surface transition-colors" title="${tr('تعديل الالتزام', 'Edit obligation', 'Editar obligación')}">
              <i class="fa-solid fa-pen-to-square text-xs" aria-hidden="true"></i>
            </button>
            <button type="button" data-action="delete-obligation" data-id="${escapeHtml(exp.id)}" aria-label="${tr('حذف الالتزام', 'Delete obligation', 'Eliminar obligación')}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-negative hover:bg-surface transition-colors" title="${tr('حذف الالتزام', 'Delete obligation', 'Eliminar obligación')}">
              <i class="fa-solid fa-trash-can text-xs" aria-hidden="true"></i>
            </button>
          </div>
        </div>
      `;
    }).join("");
  }
  renderPagination("obligationsPagination", "obligations", paginationState.obligationsPage, expTotal, expPageSize);

  // Render Custom Personal Categories Badges
  const pIncBadgeContainer = document.getElementById("personalIncomeCatsBadges");
  if (pIncBadgeContainer) {
    const pIncCats = appState.customPersonalCats?.income || [];
    pIncBadgeContainer.innerHTML = pIncCats.map((cat, idx) => `
      <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-positive-soft text-positive border text-xs font-medium">
        <span>${escapeHtml(cat)}</span>
        <button type="button" data-pcat-idx="${idx}" data-pcat-type="income" aria-label="${tr('حذف التصنيف', 'Remove category', 'Eliminar categoría')}" class="btn-remove-personal-cat hover:text-negative text-xs font-bold leading-none">&times;</button>
      </span>
    `).join("");
  }

  const pExpBadgeContainer = document.getElementById("personalExpenseCatsBadges");
  if (pExpBadgeContainer) {
    const pExpCats = appState.customPersonalCats?.expense || [];
    pExpBadgeContainer.innerHTML = pExpCats.map((cat, idx) => `
      <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-negative-soft text-negative border text-xs font-medium">
        <span>${escapeHtml(cat)}</span>
        <button type="button" data-pcat-idx="${idx}" data-pcat-type="expense" aria-label="${tr('حذف التصنيف', 'Remove category', 'Eliminar categoría')}" class="btn-remove-personal-cat hover:text-ink text-xs font-bold leading-none">&times;</button>
      </span>
    `).join("");
  }

  const assetsBody = document.getElementById("assetsTableBody");
  const astQuery = (document.getElementById("searchAssetsInput")?.value || "").trim().toLowerCase();
  const visibleAssets = astQuery
    ? appState.assets.filter(ast => {
        const catMeta = categoriesMap.asset_categories[ast.category] || { ar: "أصل عام", en: "General", es: "General" };
        const catLabel = (catMeta[lang] || catMeta.en || "").toLowerCase();
        return (ast.name || "").toLowerCase().includes(astQuery) ||
               catLabel.includes(astQuery) ||
               (ast.karat || "").toLowerCase().includes(astQuery) ||
               String(ast.quantity).includes(astQuery);
      })
    : appState.assets;

  const astPageSize = isPrintMode ? Math.max(1, visibleAssets.length) : paginationState.pageSize;
  const astTotal = visibleAssets.length;
  const astTotalPages = Math.max(1, Math.ceil(astTotal / astPageSize));
  if (paginationState.assetsPage > astTotalPages) paginationState.assetsPage = astTotalPages;
  const astStart = (paginationState.assetsPage - 1) * astPageSize;
  const pagedAssets = visibleAssets.slice(astStart, astStart + astPageSize);

  if (visibleAssets.length === 0) {
    assetsBody.innerHTML = `<tr><td colspan="6" class="text-center py-6 text-subink text-xs">${
      appState.assets.length === 0
        ? tr('لا توجد أصول مسجلة حالياً', 'No assets registered yet', 'No hay activos registrados aún')
        : tr('لا توجد نتائج مطابقة للبحث', 'No matching results', 'No hay resultados que coincidan')
    }</td></tr>`;
  } else {
    const isPrivate = Boolean(appState?.settings?.privacyMode);
    assetsBody.innerHTML = pagedAssets.map((ast) => {
      let unitPrice = Number(ast.unitPrice || 0);
      let isLockedRate = false;
      if (ast.category === "usd") { unitPrice = Number(appState.rates.usd); isLockedRate = true; }
      if (ast.category === "eur") { unitPrice = Number(appState.rates.eur); isLockedRate = true; }
      if (ast.category === "gold") {
        unitPrice = getCalculatedGoldRate(ast.karat || "24k");
        isLockedRate = true;
      }

      const total = Number(ast.quantity || 0) * unitPrice;
      const catMeta = categoriesMap.asset_categories[ast.category] || { ar: "أصل عام", en: "General", es: "General", unit: "Unit" };
      let catLabel = catMeta[lang] || catMeta.en;
      if (ast.category === "gold") {
        catLabel += ` (${ast.karat ? ast.karat.toUpperCase() : '24K'})`;
      }

      const purchasePrice = (ast.purchasePrice !== undefined && ast.purchasePrice !== null && ast.purchasePrice !== '') ? Number(ast.purchasePrice) : ((ast.unitPrice !== undefined && ast.unitPrice !== null && ast.unitPrice !== '') ? Number(ast.unitPrice) : unitPrice);
      const totalCost = Number(ast.quantity || 0) * purchasePrice;
      const gainLoss = total - totalCost;
      const roiPct = totalCost > 0 ? ((gainLoss / totalCost) * 100).toFixed(1) : 0;

      return `
        <tr class="hover:bg-well/60 transition-colors">
          <td class="py-3 px-3 font-bold text-ink">
            <div class="flex items-center gap-2">
              <i class="fa-solid fa-vault text-brand-400 shrink-0" aria-hidden="true"></i>
              <span>${escapeHtml(ast.name)}</span>
            </div>
          </td>
          <td class="py-3 px-3">
            <span class="bg-well text-subink px-2.5 py-0.5 rounded-full border border-hairline text-xs">${escapeHtml(catLabel)}</span>
          </td>
          <td class="py-3 px-3">
            <div class="flex items-center gap-1.5">
              ${isPrivate
                ? `<span class="font-mono text-subink text-xs">••••••</span>`
                : `<input type="number" step="0.01" min="0" value="${ast.quantity}"
                     data-inline-asset-qty="${escapeHtml(ast.id)}"
                     aria-label="${escapeHtml(ast.name)} — ${tr('الكمية', 'Quantity', 'Cantidad')}"
                     class="w-24 atlas-input font-mono px-2 py-1 text-xs">`
              }
              <span class="text-xs text-subink font-mono">${catMeta.unit || ''}</span>
            </div>
          </td>
          <td class="py-3 px-3">
            ${isPrivate
              ? `<span class="font-mono text-subink text-xs">••••••</span>`
              : (isLockedRate
                  ? `<div class="flex items-center gap-1.5 text-ink font-mono text-xs num-tabular"><i class="fa-solid fa-lock text-xs text-copper" title="${tr('مرتبط بالسعر العالمي', 'Synced with market rate', 'Sincronizado con tasa global')}" aria-hidden="true"></i> <span>${(unitPrice > 0 && unitPrice < 1) ? unitPrice.toFixed(3) : unitPrice.toFixed(2)}</span></div>`
                  : `<input type="number" step="0.01" min="0" value="${unitPrice}"
                      data-inline-asset-price="${escapeHtml(ast.id)}"
                      aria-label="${escapeHtml(ast.name)} — ${tr('سعر الوحدة', 'Unit Price', 'Precio Unitario')}"
                      class="w-28 atlas-input font-mono px-2 py-1 text-xs">`
                )
            }
          </td>
          <td class="py-3 px-3">
            <div class="font-mono font-bold text-copper text-xs blur-sensitive num-tabular">${formatMoney(total)}</div>
            ${totalCost > 0 && Math.abs(gainLoss) > 0.01 ? `
              <div class="text-[11px] font-mono flex items-center gap-1 mt-0.5 ${gainLoss >= 0 ? 'text-positive' : 'text-negative'}">
                <i class="fa-solid ${gainLoss >= 0 ? 'fa-arrow-trend-up' : 'fa-arrow-trend-down'} text-[10px]" aria-hidden="true"></i>
                <span>${gainLoss >= 0 ? '+' : ''}${formatMoney(gainLoss)} ${isPrivate ? '' : `(${gainLoss >= 0 ? '+' : ''}${roiPct}%)`}</span>
              </div>
            ` : ''}
          </td>
          <td class="py-3 px-3 text-end no-print">
            <div class="flex items-center justify-end gap-1">
              <button type="button" data-action="edit-asset" data-id="${escapeHtml(ast.id)}" aria-label="${tr('تعديل الأصل', 'Edit asset', 'Editar activo')}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-brand-400 hover:bg-well transition-colors" title="${tr('تعديل الأصل', 'Edit asset', 'Editar activo')}">
                <i class="fa-solid fa-pen-to-square text-xs" aria-hidden="true"></i>
              </button>
              <button type="button" data-action="delete-asset" data-id="${escapeHtml(ast.id)}" aria-label="${tr('حذف الأصل', 'Delete asset', 'Eliminar activo')}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-negative hover:bg-well transition-colors" title="${tr('حذف الأصل', 'Delete asset', 'Eliminar activo')}">
                <i class="fa-solid fa-trash-can text-xs" aria-hidden="true"></i>
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join("");
  }
  renderPagination("assetsPagination", "assets", paginationState.assetsPage, astTotal, astPageSize);

  document.getElementById("creatorTotalRev").textContent = formatMoney(data.creatorRev);
  document.getElementById("creatorTotalExp").textContent = formatMoney(data.creatorExp);
  document.getElementById("creatorNetProfit").textContent = formatMoney(data.creatorNet);
  const margin = data.creatorRev > 0 ? ((data.creatorNet / data.creatorRev) * 100).toFixed(1) : 0;
  document.getElementById("creatorProfitMargin").textContent = `${tr('هامش الربح', 'Margin', 'Margen')}: ${margin}%`;
  const cPendEl = document.getElementById("creatorPendingBadge");
  if (cPendEl) cPendEl.textContent = data.creatorPendingRev > 0 ? `${tr("قيد التحصيل:", "Pending:", "Pendiente:")} ${formatMoney(data.creatorPendingRev)}` : "";

  const chnGrid = document.getElementById("channelsGrid");
  if (appState.channels.length === 0) {
    chnGrid.innerHTML = `<div class="col-span-full p-6 text-center text-xs text-subink">${tr('لا توجد قنوات مسجلة حالياً. اضغط قناة جديدة للبدء.', 'No channels added yet. Click New Channel to start.', 'No hay canales registrados aún. Haga clic en Nuevo Canal para comenzar.')}</div>`;
  } else {
    chnGrid.innerHTML = appState.channels.map((chn) => {
      const meta = platformMeta[chn.platform] || { icon: "fa-solid fa-play", color: "text-ink", bg: "bg-well" };

      let cRev = 0;
      let cExp = 0;
      const expCatBreakdown = {};

      const periodChannelTx = isPeriodFiltered
        ? appState.creatorTransactions.filter(t => t.channelId === chn.id && (t.date || "").startsWith(selectedPeriod))
        : appState.creatorTransactions.filter(t => t.channelId === chn.id);

      periodChannelTx.forEach(t => {
        if (t.status === "pending") return;
        if (t.flow === "revenue") cRev += Number(t.amount || 0);
        else {
          cExp += Number(t.amount || 0);
          expCatBreakdown[t.category] = (expCatBreakdown[t.category] || 0) + Number(t.amount || 0);
        }
      });
      const cNet = cRev - cExp;

      const breakdownHtml = Object.keys(expCatBreakdown).map(catKey => {
        const label = categoriesMap.creator_expense[catKey]?.[lang] || catKey;
        return `<span class="bg-surface px-2 py-0.5 rounded-lg text-[11px] text-subink border border-hairline">${escapeHtml(label)}: <span class="font-mono">${formatMoney(expCatBreakdown[catKey])}</span></span>`;
      }).join(" ");

      return `
        <div class="atlas-well p-4 space-y-3 hover:border-[var(--color-border-strong)] transition-colors">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2.5 min-w-0">
              <div class="w-9 h-9 rounded-lg ${meta.bg} ${meta.color} border flex items-center justify-center text-base shrink-0" aria-hidden="true">
                <i class="${meta.icon}"></i>
              </div>
              <div class="min-w-0">
                <h5 class="text-xs font-bold text-ink truncate">${escapeHtml(chn.name)}</h5>
                <span class="text-[11px] uppercase font-bold text-subink">${escapeHtml(chn.platform)}</span>
              </div>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <button type="button" data-action="edit-channel" data-id="${escapeHtml(chn.id)}" aria-label="${tr('تعديل بيانات القناة', 'Edit Channel', 'Editar canal')}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-brand-400 hover:bg-surface transition-colors" title="${tr('تعديل بيانات القناة', 'Edit Channel', 'Editar canal')}">
                <i class="fa-solid fa-pen-to-square text-xs" aria-hidden="true"></i>
              </button>
              <button type="button" data-action="delete-channel" data-id="${escapeHtml(chn.id)}" aria-label="${tr('حذف القناة', 'Delete Channel', 'Eliminar canal')}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-negative hover:bg-surface transition-colors" title="${tr('حذف القناة', 'Delete Channel', 'Eliminar canal')}">
                <i class="fa-solid fa-trash-can text-xs" aria-hidden="true"></i>
              </button>
            </div>
          </div>

          <div class="grid grid-cols-3 gap-2 text-center bg-surface p-2.5 rounded-xl border border-hairline">
            <div>
              <span class="text-[11px] text-subink block">${tr('الإيرادات', 'Revenue', 'Ingresos')}</span>
              <span class="text-xs font-mono font-bold text-positive blur-sensitive num-tabular">+${formatMoney(cRev)}</span>
            </div>
            <div>
              <span class="text-[11px] text-subink block">${tr('التكاليف', 'Costs', 'Costos')}</span>
              <span class="text-xs font-mono font-bold text-negative blur-sensitive num-tabular">-${formatMoney(cExp)}</span>
            </div>
            <div>
              <span class="text-[11px] text-subink block">${tr('الصافي', 'Net', 'Neto')}</span>
              <span class="text-xs font-mono font-bold ${cNet >= 0 ? 'text-brand-400' : 'text-negative'} blur-sensitive num-tabular">${formatMoney(cNet)}</span>
            </div>
          </div>

          ${breakdownHtml ? `
            <div class="pt-1">
              <span class="text-[11px] text-subink block mb-1.5 font-semibold">${tr('تفاصيل الإنتاج:', 'Production breakdown:', 'Desglose de producción:')}</span>
              <div class="flex flex-wrap gap-1.5">${breakdownHtml}</div>
            </div>
          ` : ''}
        </div>
      `;
    }).join("");
  }

  const filterSelect = document.getElementById("channelFilterSelect");
  const modalChanSelect = document.getElementById("creatorTxChannelSelect");
  const currentFilter = filterSelect.value || "all";

  const channelOptionsHtml = appState.channels.map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)} (${escapeHtml(c.platform)})</option>`).join("");
  modalChanSelect.innerHTML = channelOptionsHtml || `<option value="">${escapeHtml(dict.no_channels_available || "No channels registered yet")}</option>`;

  filterSelect.innerHTML = `<option value="all">${dict.opt_all_channels}</option>` + channelOptionsHtml;
  filterSelect.value = currentFilter;

  const creatorTxList = document.getElementById("creatorTxList");
  const periodCreatorTxAll = isPeriodFiltered
    ? appState.creatorTransactions.filter(t => (t.date || "").startsWith(selectedPeriod))
    : appState.creatorTransactions;
  const crtQuery = (document.getElementById("searchCreatorTxInput")?.value || "").trim().toLowerCase();
  const baseCreatorTx = currentFilter === "all"
    ? periodCreatorTxAll
    : periodCreatorTxAll.filter(t => t.channelId === currentFilter);
  const filteredCreatorTx = sortByDateDesc(crtQuery
    ? baseCreatorTx.filter(tx => {
        const chn = appState.channels.find(c => c.id === tx.channelId);
        const chnName = (chn ? chn.name : "").toLowerCase();
        const isRev = tx.flow === "revenue";
        const catLabel = (isRev
          ? (categoriesMap.creator_revenue[tx.category]?.[lang] || tx.category)
          : (categoriesMap.creator_expense[tx.category]?.[lang] || tx.category)).toLowerCase();
        return (tx.title || "").toLowerCase().includes(crtQuery) ||
               chnName.includes(crtQuery) ||
               catLabel.includes(crtQuery) ||
               String(tx.amount).includes(crtQuery);
      })
    : baseCreatorTx);

  const crtPageSize = isPrintMode ? Math.max(1, filteredCreatorTx.length) : paginationState.pageSize;
  const crtTotal = filteredCreatorTx.length;
  const crtTotalPages = Math.max(1, Math.ceil(crtTotal / crtPageSize));
  if (paginationState.creatorTxPage > crtTotalPages) paginationState.creatorTxPage = crtTotalPages;
  const crtStart = (paginationState.creatorTxPage - 1) * crtPageSize;
  const pagedCreatorTx = filteredCreatorTx.slice(crtStart, crtStart + crtPageSize);

  if (filteredCreatorTx.length === 0) {
    creatorTxList.innerHTML = `<div class="p-4 text-center text-xs text-subink">${
      baseCreatorTx.length === 0
        ? tr('لا توجد معاملات مسجلة', 'No transactions recorded', 'No hay transacciones registradas')
        : tr('لا توجد نتائج مطابقة للبحث', 'No matching results', 'No hay resultados que coincidan')
    }</div>`;
  } else {
    creatorTxList.innerHTML = pagedCreatorTx.map(tx => {
      const chn = appState.channels.find(c => c.id === tx.channelId);
      const chnName = chn ? chn.name : tr("قناة", "Channel", "Canal");
      const isRev = tx.flow === "revenue";
      const isPending = tx.status === "pending";
      const catLabel = isRev
        ? (categoriesMap.creator_revenue[tx.category]?.[lang] || tx.category)
        : (categoriesMap.creator_expense[tx.category]?.[lang] || tx.category);

      return `
        <div class="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 p-3 rounded-xl atlas-well text-xs hover:border-[var(--color-border-strong)] transition-colors">
          <div class="flex items-center gap-2.5 min-w-0">
            <span class="w-2.5 h-2.5 rounded-full shrink-0 ${isRev ? 'bg-[var(--color-positive)]' : 'bg-[var(--color-negative)]'}" aria-hidden="true"></span>
            <div class="min-w-0">
              <span class="font-bold text-ink block truncate">${escapeHtml(tx.title)}</span>
              <div class="flex flex-wrap items-center gap-2 text-[11px] text-subink mt-0.5">
                <span class="text-brand-400 font-semibold">${escapeHtml(chnName)}</span>
                <span aria-hidden="true">•</span>
                <span>${escapeHtml(catLabel)}</span>
                <span aria-hidden="true">•</span>
                <span class="font-mono">${tx.date}</span>
                ${isPending ? `<span class="px-2 py-0.5 rounded-full bg-warning-soft text-warning border text-[10px] font-bold">${dict.status_pending}</span>` : ""}
              </div>
            </div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0 ms-auto">
            <div class="text-end">
              <span class="font-mono font-bold ${isRev ? 'text-positive' : 'text-negative'} blur-sensitive num-tabular">
                ${isRev ? '+' : '-'}${formatMoney(tx.amount)}
              </span>
              ${(tx.currency && tx.currency !== appState.settings.currency && tx.foreignAmount) ? `<span class="text-[10px] font-mono text-subink block font-normal blur-sensitive">(${formatForeignMoney(tx.foreignAmount, tx.currency)})</span>` : ''}
            </div>
            ${isPending ? `
              <button type="button" data-action="mark-creator-paid" data-id="${escapeHtml(tx.id)}" class="px-2.5 py-1 rounded-lg bg-positive-soft hover:bg-[rgb(var(--rgb-positive)/0.22)] text-positive border text-[11px] font-bold transition-colors" title="${dict.btn_mark_paid}">
                <i class="fa-solid fa-check me-1" aria-hidden="true"></i>${dict.btn_mark_paid}
              </button>
            ` : ''}
            <button type="button" data-action="edit-creator-tx" data-id="${escapeHtml(tx.id)}" aria-label="${tr('تعديل المعاملة', 'Edit transaction', 'Editar transacción')}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-brand-400 hover:bg-surface transition-colors" title="${tr('تعديل المعاملة', 'Edit transaction', 'Editar transacción')}">
              <i class="fa-solid fa-pen-to-square text-xs" aria-hidden="true"></i>
            </button>
            <button type="button" data-action="delete-creator-tx" data-id="${escapeHtml(tx.id)}" aria-label="${tr('حذف المعاملة', 'Delete transaction', 'Eliminar transacción')}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-negative hover:bg-surface transition-colors" title="${tr('حذف المعاملة', 'Delete transaction', 'Eliminar transacción')}">
              <i class="fa-solid fa-trash-can text-xs" aria-hidden="true"></i>
            </button>
          </div>
        </div>
      `;
    }).join("");
  }
  renderPagination("creatorTxPagination", "creatorTx", paginationState.creatorTxPage, crtTotal, crtPageSize);

  document.getElementById("freelanceRoleInput").value = appState.settings.freelanceRole || "";
  document.getElementById("flTotalIncome").textContent = formatMoney(data.freelanceRev);
  document.getElementById("flTotalExpenses").textContent = formatMoney(data.freelanceExp);
  document.getElementById("flNetProfit").textContent = formatMoney(data.freelanceNet);
  const fPendEl = document.getElementById("flPendingBadge");
  if (fPendEl) fPendEl.textContent = data.freelancePendingRev > 0 ? `${tr("قيد التحصيل:", "Pending:", "Pendiente:")} ${formatMoney(data.freelancePendingRev)}` : "";

  const flIncBadgeContainer = document.getElementById("flIncomeCatsBadges");
  flIncBadgeContainer.innerHTML = appState.freelanceCats.income.map((cat, idx) => `
    <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-positive-soft text-positive border text-xs font-medium">
      <span>${escapeHtml(cat)}</span>
      <button type="button" data-cat-idx="${idx}" data-cat-type="income" aria-label="${tr('حذف التصنيف', 'Remove category', 'Eliminar categoría')}" class="btn-remove-fl-cat hover:text-negative text-xs font-bold leading-none">&times;</button>
    </span>
  `).join("");

  const flExpBadgeContainer = document.getElementById("flExpenseCatsBadges");
  flExpBadgeContainer.innerHTML = appState.freelanceCats.expense.map((cat, idx) => `
    <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-negative-soft text-negative border text-xs font-medium">
      <span>${escapeHtml(cat)}</span>
      <button type="button" data-cat-idx="${idx}" data-cat-type="expense" aria-label="${tr('حذف التصنيف', 'Remove category', 'Eliminar categoría')}" class="btn-remove-fl-cat hover:text-ink text-xs font-bold leading-none">&times;</button>
    </span>
  `).join("");

  const flLedger = document.getElementById("freelanceTxList");
  const flQuery = (document.getElementById("searchFreelanceTxInput")?.value || "").trim().toLowerCase();
  const rawPeriodFreelanceTx = isPeriodFiltered
    ? appState.freelanceTransactions.filter(t => (t.date || "").startsWith(selectedPeriod))
    : appState.freelanceTransactions;
  const periodFreelanceTxList = sortByDateDesc(flQuery
    ? rawPeriodFreelanceTx.filter(tx =>
        (tx.title || "").toLowerCase().includes(flQuery) ||
        (tx.category || "").toLowerCase().includes(flQuery) ||
        String(tx.amount).includes(flQuery)
      )
    : rawPeriodFreelanceTx);
  const flPageSize = isPrintMode ? Math.max(1, periodFreelanceTxList.length) : paginationState.pageSize;
  const flTotal = periodFreelanceTxList.length;
  const flTotalPages = Math.max(1, Math.ceil(flTotal / flPageSize));
  if (paginationState.freelanceTxPage > flTotalPages) paginationState.freelanceTxPage = flTotalPages;
  const flStart = (paginationState.freelanceTxPage - 1) * flPageSize;
  const pagedFreelanceTx = periodFreelanceTxList.slice(flStart, flStart + flPageSize);

  if (periodFreelanceTxList.length === 0) {
    flLedger.innerHTML = `<div class="p-6 text-center text-xs text-subink">${
      rawPeriodFreelanceTx.length === 0
        ? tr('لا توجد معاملات مسجلة في مساحة العمل الحر', 'No freelance records logged yet', 'No hay registros de trabajo freelance aún')
        : tr('لا توجد نتائج مطابقة للبحث', 'No matching results', 'No hay resultados que coincidan')
    }</div>`;
  } else {
    flLedger.innerHTML = pagedFreelanceTx.map(tx => {
      const isInc = tx.flow === "income";
      const isPending = tx.status === "pending";
      return `
        <div class="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 p-3 rounded-xl atlas-well hover:border-[var(--color-border-strong)] transition-colors text-xs">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-8 h-8 rounded-lg ${isInc ? 'bg-positive-soft text-positive' : 'bg-negative-soft text-negative'} border flex items-center justify-center shrink-0" aria-hidden="true">
              <i class="fa-solid ${isInc ? 'fa-arrow-down' : 'fa-arrow-up'}"></i>
            </div>
            <div class="min-w-0">
              <h5 class="font-bold text-ink truncate">${escapeHtml(tx.title)}</h5>
              <div class="flex flex-wrap items-center gap-2 text-[11px] text-subink mt-0.5">
                <span class="bg-surface px-1.5 py-0.5 rounded border border-hairline">${escapeHtml(tx.category)}</span>
                <span class="font-mono">${tx.date}</span>
                ${isPending ? `<span class="px-2 py-0.5 rounded-full bg-warning-soft text-warning border text-[10px] font-bold">${dict.status_pending}</span>` : ""}
              </div>
            </div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0 ms-auto">
            <div class="text-end">
              <span class="font-mono font-bold ${isInc ? 'text-positive' : 'text-negative'} blur-sensitive num-tabular">
                ${isInc ? '+' : '-'}${formatMoney(tx.amount)}
              </span>
              ${(tx.currency && tx.currency !== appState.settings.currency && tx.foreignAmount) ? `<span class="text-[10px] font-mono text-subink block font-normal blur-sensitive">(${formatForeignMoney(tx.foreignAmount, tx.currency)})</span>` : ''}
            </div>
            ${isPending ? `
              <button type="button" data-action="mark-fl-paid" data-id="${escapeHtml(tx.id)}" class="px-2.5 py-1 rounded-lg bg-positive-soft hover:bg-[rgb(var(--rgb-positive)/0.22)] text-positive border text-[11px] font-bold transition-colors" title="${dict.btn_mark_paid}">
                <i class="fa-solid fa-check me-1" aria-hidden="true"></i>${dict.btn_mark_paid}
              </button>
            ` : ''}
            <button type="button" data-action="edit-fl-tx" data-id="${escapeHtml(tx.id)}" aria-label="${tr('تعديل المعاملة', 'Edit transaction', 'Editar transacción')}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-brand-400 hover:bg-surface transition-colors" title="${tr('تعديل المعاملة', 'Edit transaction', 'Editar transacción')}">
              <i class="fa-solid fa-pen-to-square text-xs" aria-hidden="true"></i>
            </button>
            <button type="button" data-action="delete-fl-tx" data-id="${escapeHtml(tx.id)}" aria-label="${tr('حذف المعاملة', 'Delete transaction', 'Eliminar transacción')}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-negative hover:bg-surface transition-colors" title="${tr('حذف المعاملة', 'Delete transaction', 'Eliminar transacción')}">
              <i class="fa-solid fa-trash-can text-xs" aria-hidden="true"></i>
            </button>
          </div>
        </div>
      `;
    }).join("");
  }
  renderPagination("freelanceTxPagination", "freelanceTx", paginationState.freelanceTxPage, flTotal, flPageSize);


  // Render Debts & Installments
  const owedByMeEl = document.getElementById("totalOwedByMe");
  const owedToMeEl = document.getElementById("totalOwedToMe");
  const netDebtEl = document.getElementById("netDebtImpact");
  const doubtfulNoteEl = document.getElementById("doubtfulReceivablesNote");
  if (owedByMeEl) owedByMeEl.textContent = formatMoney(data.totalOwedByMe);
  if (owedToMeEl) owedToMeEl.textContent = formatMoney(data.totalOwedToMe);
  if (netDebtEl) netDebtEl.textContent = formatMoney(data.totalOwedToMe - data.totalOwedByMe);
  if (doubtfulNoteEl) {
    if ((data.totalDoubtfulReceivables || 0) > 0) {
      doubtfulNoteEl.textContent = `${tr('مستبعد كمشكوك فيه:', 'Excluded doubtful:', 'Dudoso excluido:')} ${formatMoney(data.totalDoubtfulReceivables)}`;
      doubtfulNoteEl.classList.remove("hidden");
    } else {
      doubtfulNoteEl.classList.add("hidden");
    }
  }

  const debtsListEl = document.getElementById("debtsList");
  if (debtsListEl) {
    const debts = appState.debts || [];
    if (debts.length === 0) {
      debtsListEl.innerHTML = `<div class="col-span-full p-6 text-center text-xs text-subink">${tr('لا توجد ديون أو أقساط مسجلة حالياً', 'No debts or installments logged yet', 'No hay deudas registradas aún')}</div>`;
    } else {
      debtsListEl.innerHTML = debts.map(d => {
        const rem = Math.max(0, Number(d.totalAmount || 0) - Number(d.paidAmount || 0));
        const pct = d.totalAmount > 0 ? Math.min(100, Math.round((d.paidAmount / d.totalAmount) * 100)) : 0;
        const remInst = Math.max(0, Number(d.totalInstallments || 1) - Number(d.paidInstallments || 0));
        const isOwedToMe = d.direction === "owed_to_me";
        const isDoubtful = Boolean(isOwedToMe && d.doubtful);
        return `
          <div class="atlas-well p-4 space-y-3 hover:border-[var(--color-border-strong)] transition-colors ${isDoubtful ? 'opacity-85 border-[rgb(var(--rgb-warning)/0.45)]' : ''}">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="text-[11px] px-2.5 py-0.5 rounded-full font-bold border ${isOwedToMe ? 'bg-positive-soft text-positive' : 'bg-negative-soft text-negative'}">
                    ${isOwedToMe ? tr('مستحق لك (+)', 'Owed To You (+)', 'Por Cobrar (+)') : tr('التزام عليك (-)', 'Owed By You (-)', 'Por Pagar (-)')}
                  </span>
                  ${isDoubtful ? `<span class="text-[10px] px-2 py-0.5 rounded-full bg-warning-soft text-warning border font-bold">${escapeHtml(dict.debt_badge_doubtful || tr('مشكوك فيه (مستبعد)', 'Doubtful (Excluded)', 'Dudoso (Excluido)'))}</span>` : ''}
                  ${d.installmentDay ? `<span class="text-[10px] px-2 py-0.5 rounded-full bg-surface border border-hairline text-subink font-mono">${escapeHtml((dict.debt_inst_day_badge || 'Day {day}/mo').replace('{day}', String(d.installmentDay)))}</span>` : ''}
                </div>
                <h5 class="text-xs font-bold text-ink mt-2 truncate">${escapeHtml(d.title)}</h5>
                ${d.party ? `<p class="text-[11px] text-subink truncate">${escapeHtml(d.party)}</p>` : ''}
              </div>
              <div class="flex items-center gap-1 shrink-0">
                ${rem > 0 ? `<button type="button" data-action="pay-debt" data-id="${escapeHtml(d.id)}" class="px-2.5 py-1 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-[11px] font-bold transition-colors" title="${dict.btn_pay_installment}"><i class="fa-solid fa-check me-1" aria-hidden="true"></i>${dict.btn_pay_installment}</button>` : ''}
                ${d.dueDate ? `<button type="button" data-action="ics-debt" data-id="${escapeHtml(d.id)}" aria-label="${escapeHtml(dict.btn_add_calendar_ics || 'Calendar (.ics)')}" title="${escapeHtml(dict.btn_add_calendar_ics || 'Calendar (.ics)')}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-copper hover:bg-surface transition-colors"><i class="fa-regular fa-calendar-plus text-xs" aria-hidden="true"></i></button>` : ''}
                <button type="button" data-action="edit-debt" data-id="${escapeHtml(d.id)}" aria-label="${dict.aria_edit_item}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-brand-400 hover:bg-surface transition-colors"><i class="fa-solid fa-pen-to-square text-xs" aria-hidden="true"></i></button>
                <button type="button" data-action="delete-debt" data-id="${escapeHtml(d.id)}" aria-label="${dict.aria_delete_item}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-negative hover:bg-surface transition-colors"><i class="fa-solid fa-trash-can text-xs" aria-hidden="true"></i></button>
              </div>
            </div>
            <div class="grid grid-cols-3 gap-2 text-center bg-surface p-2.5 rounded-xl border border-hairline text-xs font-mono">
              <div><span class="text-subink font-sans block text-[11px]">${tr('الإجمالي', 'Total', 'Total')}</span><strong class="text-ink num-tabular blur-sensitive">${formatMoney(d.totalAmount)}</strong></div>
              <div><span class="text-subink font-sans block text-[11px]">${tr('المدفوع', 'Paid', 'Pagado')}</span><strong class="text-positive num-tabular blur-sensitive">${formatMoney(d.paidAmount)}</strong></div>
              <div><span class="text-subink font-sans block text-[11px]">${tr('المتبقي', 'Remaining', 'Restante')}</span><strong class="text-negative num-tabular blur-sensitive">${formatMoney(rem)}</strong></div>
            </div>
            <div class="space-y-1.5">
              <div class="flex justify-between text-[11px] text-subink font-mono">
                <span class="font-sans">${tr('الأقساط المتبقية:', 'Remaining Installments:', 'Cuotas restantes:')} <strong class="text-ink font-mono">${remInst} / ${d.totalInstallments}</strong></span>
                <span>${pct}%</span>
              </div>
              <div class="w-full bg-surface h-2 rounded-full overflow-hidden border border-hairline">
                <div class="h-full ${isOwedToMe ? 'bg-[var(--color-positive)]' : 'bg-[var(--color-negative)]'} rounded-full" style="width:${pct}%"></div>
              </div>
            </div>
          </div>
        `;
      }).join("");
    }
  }

  // Render Savings Goals & Earmarked vs Free Cash Summary
  const goalsCashEl = document.getElementById("goalsCashBreakdown");
  if (goalsCashEl) {
    goalsCashEl.innerHTML = `
      <span>${escapeHtml(dict.goals_earmarked_label || tr('مجنّب للأهداف:', 'Earmarked:', 'Reservado:'))} <strong class="font-mono text-brand-400 blur-sensitive">${formatMoney(data.earmarkedGoalsCash || 0)}</strong></span>
      <span class="text-hairline">·</span>
      <span>${escapeHtml(dict.kpi_free_cash_label || tr('السيولة الحرة:', 'Free Cash:', 'Libre:'))} <strong class="font-mono ${data.freeLiquidCash >= 0 ? 'text-positive' : 'text-negative'} blur-sensitive">${formatMoney(data.freeLiquidCash || 0)}</strong></span>
    `;
  }
  const goalsGridEl = document.getElementById("savingsGoalsGrid");
  if (goalsGridEl) {
    const goals = appState.savingsGoals || [];
    if (goals.length === 0) {
      goalsGridEl.innerHTML = `<div class="col-span-full p-6 text-center text-xs text-subink">${tr('لا توجد أهداف ادخار مسجلة بعد', 'No savings goals created yet', 'No hay metas de ahorro aún')}</div>`;
    } else {
      goalsGridEl.innerHTML = goals.map(g => {
        const pct = g.targetAmount > 0 ? Math.min(100, Math.round((g.savedAmount / g.targetAmount) * 100)) : 0;
        const rem = Math.max(0, Number(g.targetAmount || 0) - Number(g.savedAmount || 0));
        return `
          <div class="atlas-well p-4 space-y-3 hover:border-[var(--color-border-strong)] transition-colors">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <h5 class="text-xs font-bold text-ink truncate">${escapeHtml(g.title)}</h5>
                ${g.targetDate ? `<span class="text-[11px] text-subink font-mono">${escapeHtml(g.targetDate)}</span>` : ''}
              </div>
              <div class="flex items-center gap-1 shrink-0">
                <button type="button" data-action="edit-goal" data-id="${escapeHtml(g.id)}" aria-label="${dict.aria_edit_item}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-brand-400 hover:bg-surface transition-colors"><i class="fa-solid fa-pen-to-square text-xs" aria-hidden="true"></i></button>
                <button type="button" data-action="delete-goal" data-id="${escapeHtml(g.id)}" aria-label="${dict.aria_delete_item}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-negative hover:bg-surface transition-colors"><i class="fa-solid fa-trash-can text-xs" aria-hidden="true"></i></button>
              </div>
            </div>
            <div class="flex justify-between items-baseline text-xs font-mono">
              <span class="text-positive font-bold blur-sensitive num-tabular">${formatMoney(g.savedAmount)}</span>
              <span class="text-subink text-[11px] blur-sensitive num-tabular">/ ${formatMoney(g.targetAmount)} (${pct}%)</span>
            </div>
            <div class="w-full bg-surface h-2.5 rounded-full overflow-hidden border border-hairline">
              <div class="h-full bg-[var(--color-positive)] rounded-full transition-[width]" style="width:${pct}%"></div>
            </div>
            <div class="text-[11px] text-subink font-mono"><span class="font-sans">${tr('المتبقي للهدف:', 'Remaining:', 'Restante:')}</span> <strong class="text-ink blur-sensitive num-tabular">${formatMoney(rem)}</strong></div>
          </div>
        `;
      }).join("");
    }
  }

  // Render Freelance Projects & Milestone Payments (with Search, Status Filter, Edit, Archive & Pagination)
  const projectsGridEl = document.getElementById("freelanceProjectsGrid");
  if (projectsGridEl) {
    const allProjects = appState.freelanceProjects || [];
    const prjQuery = (document.getElementById("searchProjectsInput")?.value || "").trim().toLowerCase();
    const prjFilter = document.getElementById("projectStatusFilter")?.value || "active";

    const filteredProjects = allProjects.filter(prj => {
      const collectedAgreed = (prj.payments || []).reduce((s, p) => s + Number(p.agreedEquivalent || 0), 0);
      const isCompleted = Number(prj.agreedAmount || 0) > 0 && (Number(prj.agreedAmount) - collectedAgreed) <= 0.01;
      const isArchived = Boolean(prj.archived);
      if (prjFilter === "active" && (isCompleted || isArchived)) return false;
      if (prjFilter === "completed" && (!isCompleted || isArchived)) return false;
      if (prjFilter === "archived" && !isArchived) return false;
      if (prjQuery) {
        return (prj.title || "").toLowerCase().includes(prjQuery) || (prj.description || "").toLowerCase().includes(prjQuery);
      }
      return true;
    });

    const prjPageSize = isPrintMode ? Math.max(1, filteredProjects.length) : 6;
    const prjTotal = filteredProjects.length;
    const prjTotalPages = Math.max(1, Math.ceil(prjTotal / prjPageSize));
    if (paginationState.projectsPage > prjTotalPages) paginationState.projectsPage = prjTotalPages;
    const prjStart = (paginationState.projectsPage - 1) * prjPageSize;
    const pagedProjects = filteredProjects.slice(prjStart, prjStart + prjPageSize);

    if (filteredProjects.length === 0) {
      projectsGridEl.innerHTML = `<div class="col-span-full p-6 text-center text-xs text-subink">${
        allProjects.length === 0
          ? tr('لا توجد مشاريع مستقلة مسجلة حالياً', 'No freelance projects logged yet', 'No hay proyectos freelance aún')
          : tr('لا توجد مشاريع مطابقة للتصفية أو البحث', 'No matching projects for this filter', 'No hay proyectos que coincidan')
      }</div>`;
    } else {
      projectsGridEl.innerHTML = pagedProjects.map(prj => {
        const pCurr = prj.currency || appState.settings.currency;
        const payments = prj.payments || [];
        const collectedAgreed = payments.reduce((s, p) => s + Number(p.agreedEquivalent || 0), 0);
        const collectedBase = payments.reduce((s, p) => s + Number(p.amount || 0), 0);
        const remainingAgreed = Math.max(0, Number(prj.agreedAmount || 0) - collectedAgreed);
        const isCompleted = Number(prj.agreedAmount || 0) > 0 && remainingAgreed <= 0.01;
        const pct = prj.agreedAmount > 0 ? Math.min(100, Math.round((collectedAgreed / prj.agreedAmount) * 100)) : 0;
        const pmtRate = pCurr === "USD" ? (Number(appState.rates.usd) || 1) : (pCurr === "EUR" ? (Number(appState.rates.eur) || 1) : 1);
        const remainingBase = pCurr === appState.settings.currency ? remainingAgreed : (remainingAgreed * pmtRate);

        const pmtsHtml = payments.map(pmt => `
          <div class="flex items-center justify-between text-xs bg-surface px-2.5 py-1.5 rounded-lg border border-hairline">
            <div class="min-w-0 truncate">
              <span class="text-ink font-mono font-semibold">${pmt.date}</span>
              ${pmt.note ? `<span class="text-subink ms-1.5">• ${escapeHtml(pmt.note)}</span>` : ''}
            </div>
            <div class="flex items-center gap-2 font-mono shrink-0">
              <span class="text-positive font-bold blur-sensitive num-tabular">+${formatMoney(pmt.amount)}</span>
              ${(pmt.currency && pmt.currency !== appState.settings.currency && pmt.foreignAmount) ? `<span class="text-[10px] text-subink blur-sensitive">(${formatForeignMoney(pmt.foreignAmount, pmt.currency)})</span>` : ''}
              <button type="button" data-action="delete-project-pmt" data-id="${escapeHtml(prj.id)}" data-pmt-id="${escapeHtml(pmt.id)}" aria-label="${dict.aria_delete_item}" class="text-subink hover:text-negative p-1"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
            </div>
          </div>
        `).join("");

        return `
          <div class="atlas-well border ${isCompleted ? 'border-[rgb(var(--rgb-positive)/0.45)]' : 'border-hairline'} p-4 space-y-3">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                  <h5 class="text-xs font-bold text-ink truncate">${escapeHtml(prj.title)}</h5>
                  ${isCompleted ? `<span class="px-2 py-0.5 rounded-full bg-positive-soft text-positive border text-[10px] font-bold">${tr('مكتمل 100%', 'Completed', 'Completado')}</span>` : ''}
                </div>
                ${prj.description ? `<p class="text-[11px] text-subink mt-0.5 line-clamp-2">${escapeHtml(prj.description)}</p>` : ''}
              </div>
              <div class="flex items-center gap-1 shrink-0">
                ${!isCompleted ? `<button type="button" data-action="add-project-pmt" data-id="${escapeHtml(prj.id)}" class="px-2.5 py-1 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-[11px] font-bold transition-colors"><i class="fa-solid fa-plus me-1" aria-hidden="true"></i>${tr('دفعة', 'Payment', 'Pago')}</button>` : ''}
                <button type="button" data-action="invoice-project" data-id="${escapeHtml(prj.id)}" aria-label="${escapeHtml(dict.btn_invoice_pdf || 'Client Invoice PDF')}" title="${escapeHtml(dict.btn_invoice_pdf || 'Client Invoice PDF')}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-ocean hover:bg-surface transition-colors"><i class="fa-solid fa-file-invoice-dollar text-xs" aria-hidden="true"></i></button>
                <button type="button" data-action="edit-project" data-id="${escapeHtml(prj.id)}" aria-label="${dict.btn_edit_project}" title="${dict.btn_edit_project}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-brand-400 hover:bg-surface transition-colors"><i class="fa-solid fa-pen-to-square text-xs" aria-hidden="true"></i></button>
                <button type="button" data-action="archive-project" data-id="${escapeHtml(prj.id)}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-copper hover:bg-surface transition-colors" title="${prj.archived ? tr('إلغاء الأرشفة', 'Unarchive', 'Desarchivar') : tr('أرشفة', 'Archive', 'Archivar')}"><i class="fa-solid ${prj.archived ? 'fa-box-open' : 'fa-box-archive'} text-xs" aria-hidden="true"></i></button>
                <button type="button" data-action="delete-project" data-id="${escapeHtml(prj.id)}" aria-label="${dict.aria_delete_item}" class="w-8 h-8 flex items-center justify-center rounded-lg text-subink hover:text-negative hover:bg-surface transition-colors"><i class="fa-solid fa-trash-can text-xs" aria-hidden="true"></i></button>
              </div>
            </div>
            <div class="grid grid-cols-3 gap-2 text-center bg-surface p-2.5 rounded-xl border border-hairline text-xs font-mono">
              <div><span class="text-subink font-sans block text-[11px]">${tr('المتفق عليه', 'Agreed', 'Acordado')}</span><strong class="text-ink num-tabular blur-sensitive">${formatForeignMoney(prj.agreedAmount, pCurr)}</strong></div>
              <div><span class="text-subink font-sans block text-[11px]">${tr('المحصّل', 'Collected', 'Cobrado')}</span><strong class="text-positive num-tabular blur-sensitive">${formatForeignMoney(collectedAgreed, pCurr)}</strong><span class="block text-[10px] text-subink">${formatMoney(collectedBase)}</span></div>
              <div><span class="text-subink font-sans block text-[11px]">${tr('المتبقي', 'Remaining', 'Restante')}</span><strong class="${isCompleted ? 'text-positive' : 'text-copper'} num-tabular blur-sensitive">${formatForeignMoney(remainingAgreed, pCurr)}</strong><span class="block text-[10px] text-subink">≈ ${formatMoney(remainingBase)}</span></div>
            </div>
            <div class="w-full bg-surface h-2 rounded-full overflow-hidden border border-hairline">
              <div class="h-full ${isCompleted ? 'bg-[var(--color-positive)]' : 'bg-brand-500'} rounded-full" style="width:${pct}%"></div>
            </div>
            ${pmtsHtml ? `<div class="space-y-1.5 pt-1">${pmtsHtml}</div>` : ''}
          </div>
        `;
      }).join("");
    }
    renderPagination("projectsPagination", "projects", paginationState.projectsPage, prjTotal, prjPageSize);
  }

  renderAccountsAndTransfers(data);
  if (typeof renderQuickTemplatesBar === "function") renderQuickTemplatesBar();
  renderCertificatesSection(data);
  renderCharts(data);
  renderSmartAlertsAndPayday(data);
}

function renderAccountsAndTransfers(data) {
  const gridEl = document.getElementById("accountsBalancesGrid");
  const totalCheckEl = document.getElementById("accountsTotalVerifyText");
  const transfersEl = document.getElementById("transfersList");
  const dict = i18n[appState?.settings?.lang || "ar"] || i18n.en;

  const balances = data?.accountBalances || (typeof computeAccountBalances === "function" ? computeAccountBalances() : []);
  if (gridEl) {
    const typeIcons = {
      cash: "fa-money-bill-wave text-positive",
      bank: "fa-building-columns text-brand-400",
      instapay: "fa-bolt text-ocean",
      ewallet: "fa-mobile-screen-button text-copper",
      other: "fa-wallet text-subink"
    };
    const activeAccounts = balances.filter(a => !a.archived);
    gridEl.innerHTML = activeAccounts.map((acc) => {
      const iconCls = typeIcons[acc.type] || typeIcons.other;
      const canDelete = activeAccounts.length > 1 && acc.id !== "acc-cash";
      return `
        <div class="atlas-well p-3.5 flex flex-col justify-between gap-2">
          <div class="flex items-center justify-between gap-1.5">
            <div class="flex items-center gap-2 min-w-0">
              <i class="fa-solid ${iconCls} text-xs shrink-0" aria-hidden="true"></i>
              <span class="text-xs font-bold text-ink truncate">${escapeHtml(acc.name)}</span>
            </div>
            <div class="flex items-center gap-0.5 shrink-0 no-print">
              <button type="button" data-action="edit-account" data-id="${escapeHtml(acc.id)}" aria-label="${escapeHtml(dict.aria_edit_item || 'Edit')}" class="w-7 h-7 flex items-center justify-center rounded-lg text-subink hover:text-brand-400"><i class="fa-solid fa-pen-to-square text-[11px]" aria-hidden="true"></i></button>
              ${canDelete ? `<button type="button" data-action="delete-account" data-id="${escapeHtml(acc.id)}" aria-label="${escapeHtml(dict.aria_delete_item || 'Delete')}" class="w-7 h-7 flex items-center justify-center rounded-lg text-subink hover:text-negative"><i class="fa-solid fa-trash-can text-[11px]" aria-hidden="true"></i></button>` : ''}
            </div>
          </div>
          <strong class="font-mono text-sm sm:text-base font-bold ${acc.balance < 0 ? 'text-negative' : 'text-ink'} blur-sensitive num-tabular">${formatMoney(acc.balance)}</strong>
        </div>
      `;
    }).join("");
  }

  if (totalCheckEl) {
    const sumAcc = balances.reduce((s, a) => s + Number(a.balance || 0), 0);
    totalCheckEl.textContent = formatMoney(sumAcc);
  }

  if (transfersEl) {
    const transfers = sortByDateDesc(appState?.accountTransfers || []).slice(0, 8);
    if (transfers.length === 0) {
      transfersEl.innerHTML = `<div class="text-[11px] text-subink py-2">${escapeHtml(dict.transfers_empty || tr('لا توجد تحويلات داخلية مسجلة بين الحسابات بعد.', 'No internal account transfers logged yet.', 'No hay transferencias entre cuentas aún.'))}</div>`;
    } else {
      transfersEl.innerHTML = transfers.map((t) => {
        const fromName = getAccountNameById(t.fromAccountId) || t.fromAccountId;
        const toName = getAccountNameById(t.toAccountId) || t.toAccountId;
        return `
          <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-surface border border-hairline text-xs">
            <div class="flex flex-wrap items-center gap-1.5 min-w-0">
              <span class="font-bold text-ink">${escapeHtml(fromName)}</span>
              <i class="fa-solid fa-arrow-right rtl:rotate-180 text-[10px] text-ocean" aria-hidden="true"></i>
              <span class="font-bold text-brand-400">${escapeHtml(toName)}</span>
              ${t.note ? `<span class="text-subink text-[11px] truncate">• ${escapeHtml(t.note)}</span>` : ''}
              <span class="font-mono text-[10px] text-subink">${escapeHtml(t.date)}</span>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <span class="font-mono font-bold text-ocean blur-sensitive num-tabular">${formatMoney(t.amount)}</span>
              <button type="button" data-action="delete-transfer" data-id="${escapeHtml(t.id)}" aria-label="${escapeHtml(dict.aria_delete_item || 'Delete')}" class="w-7 h-7 flex items-center justify-center rounded-lg text-subink hover:text-negative no-print"><i class="fa-solid fa-trash-can text-[11px]" aria-hidden="true"></i></button>
            </div>
          </div>
        `;
      }).join("");
    }
  }
}

// Certificates & Alerts UI live in js/modules/alerts-certs.js

// Chart.js Visualization Controllers
function renderCharts(data) {
  const lang = appState.settings.lang;
  const isLight = appState?.settings?.theme === "light";
  const textFont = lang === "ar" ? "Readex Pro" : "DM Sans";
  const monoFont = "Fira Code";
  const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const chartAnim = reduceMotion ? false : { duration: 420 };

  const chartTickColor = isLight ? "#3F5356" : "#94B3B8";
  const chartLegendColor = isLight ? "#0F2426" : "#F0F7F6";
  const chartGridColor = isLight ? "rgba(15, 36, 38, 0.10)" : "rgba(148, 179, 184, 0.14)";
  const doughnutBorder = isLight ? "#FFFFFF" : "#0F2126";

  const doughnutCtx = document.getElementById("wealthDoughnutChart")?.getContext("2d");
  if (doughnutCtx) {
    const labels = [
      tr('السيولة النقدية', 'Liquid Cash', 'Efectivo Líquido'),
      'USD',
      'EUR',
      tr('الذهب والسبائك', 'Gold (24k)', 'Oro y Lingotes'),
      tr('الأسهم والاستثمار', 'Stocks & ETFs', 'Acciones y Fondos'),
      tr('العقارات', 'Real Estate', 'Bienes Raíces'),
      tr('الشهادات البنكية', 'Bank Certificates', 'Certificados'),
      tr('أصول أخرى', 'Other Assets', 'Otros Activos')
    ];
    const values = [
      Math.max(0, data.liquidCash),
      data.assetValues.usd,
      data.assetValues.eur,
      data.assetValues.gold,
      data.assetValues.stocks,
      data.assetValues.realestate,
      data.assetValues.certificates || 0,
      data.assetValues.other
    ];
    // Atlas Oasis Semantic Palette (Zero Indigo/Purple)
    const colors = isLight
      ? ['#0F766E', '#0369A1', '#047857', '#B45309', '#9A3412', '#BE123C', '#0D9488', '#475569']
      : ['#14B8A6', '#38BDF8', '#0F766E', '#FBBF24', '#FB923C', '#F87171', '#2DD4BF', '#64748B'];

    if (wealthChart) {
      wealthChart.data.labels = labels;
      wealthChart.data.datasets[0].data = values;
      wealthChart.data.datasets[0].backgroundColor = colors;
      wealthChart.data.datasets[0].borderColor = doughnutBorder;
      wealthChart.options.animation = chartAnim;
      wealthChart.update();
    } else {
      wealthChart = new Chart(doughnutCtx, {
        type: 'doughnut',
        data: {
          labels: labels,
          datasets: [{
            data: values,
            backgroundColor: colors,
            borderColor: doughnutBorder,
            borderWidth: 2,
            hoverOffset: 6
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: chartAnim,
          cutout: '70%',
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: function(context) {
                  return ` ${context.label}: ${formatMoney(context.raw)}`;
                }
              }
            }
          }
        }
      });
    }

    const legendContainer = document.getElementById("doughnutLegend");
    if (legendContainer) {
      legendContainer.innerHTML = labels.map((lbl, idx) => {
        if (values[idx] <= 0) return '';
        return `
          <div class="flex items-center gap-1.5 overflow-hidden text-ellipsis whitespace-nowrap">
            <span class="w-2.5 h-2.5 rounded-full flex-shrink-0" style="background-color: ${colors[idx]}" aria-hidden="true"></span>
            <span class="text-subink truncate">${escapeHtml(lbl)}:</span>
            <span class="font-mono font-bold text-ink blur-sensitive num-tabular">${formatMoney(values[idx])}</span>
          </div>
        `;
      }).join("");
    }
  }

  const barCtx = document.getElementById("pillarsBarChart")?.getContext("2d");
  if (barCtx) {
    const pillarLabels = [
      tr('المصاريف الشخصية', 'Personal', 'Personal'),
      tr('صناع المحتوى', 'Content Creators', 'Creadores'),
      tr('العمل الحر', 'Freelancing', 'Freelance')
    ];
    const inflows = [data.operatingPersonalIncome ?? data.personalIncome, data.creatorRev, data.freelanceRev];
    const outflows = [data.operatingPersonalObligations ?? data.personalObligations, data.creatorExp, data.freelanceExp];
    const inflowColor = isLight ? '#0F766E' : '#14B8A6';
    const outflowColor = isLight ? '#B91C1C' : '#F87171';

    const totalIn = inflows.reduce((a, b) => a + b, 0);
    const totalOut = outflows.reduce((a, b) => a + b, 0);
    document.getElementById("barInflowTotal").textContent = formatMoney(totalIn);
    document.getElementById("barOutflowTotal").textContent = formatMoney(totalOut);

    if (pillarsChart) {
      pillarsChart.data.labels = pillarLabels;
      pillarsChart.data.datasets[0].label = tr('التدفقات الواردة', 'Inflow', 'Ingresos');
      pillarsChart.data.datasets[0].data = inflows;
      pillarsChart.data.datasets[0].backgroundColor = inflowColor;
      pillarsChart.data.datasets[1].label = tr('الالتزامات والمصاريف', 'Outflow', 'Gastos');
      pillarsChart.data.datasets[1].data = outflows;
      pillarsChart.data.datasets[1].backgroundColor = outflowColor;
      pillarsChart.options.animation = chartAnim;
      pillarsChart.options.scales.x.ticks.color = chartTickColor;
      pillarsChart.options.scales.x.ticks.font = { size: 11, family: textFont };
      pillarsChart.options.scales.y.ticks.color = chartTickColor;
      pillarsChart.options.scales.y.ticks.font = { size: 10, family: monoFont };
      pillarsChart.options.scales.y.grid.color = chartGridColor;
      pillarsChart.options.plugins.legend.labels.color = chartLegendColor;
      pillarsChart.options.plugins.legend.labels.font = { size: 11, weight: 'bold', family: textFont };
      pillarsChart.update();
    } else {
      pillarsChart = new Chart(barCtx, {
        type: 'bar',
        data: {
          labels: pillarLabels,
          datasets: [
            {
              label: tr('التدفقات الواردة', 'Inflow', 'Ingresos'),
              data: inflows,
              backgroundColor: inflowColor,
              borderRadius: 6
            },
            {
              label: tr('الالتزامات والمصاريف', 'Outflow', 'Gastos'),
              data: outflows,
              backgroundColor: outflowColor,
              borderRadius: 6
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: chartAnim,
          scales: {
            x: {
              grid: { display: false },
              ticks: { color: chartTickColor, font: { size: 11, family: textFont } }
            },
            y: {
              grid: { color: chartGridColor },
              ticks: {
                color: chartTickColor,
                font: { size: 10, family: monoFont },
                callback: function(val) {
                  return appState?.settings?.privacyMode ? '•••' : val.toLocaleString('en-US');
                }
              }
            }
          },
          plugins: {
            legend: {
              labels: { color: chartLegendColor, font: { size: 11, weight: 'bold', family: textFont } }
            },
            tooltip: {
              callbacks: {
                label: function(context) {
                  return ` ${context.dataset.label}: ${formatMoney(context.raw)}`;
                }
              }
            }
          }
        }
      });
    }
  }

  // 3. Historical Monthly Trends Chart (Includes Online Earnings when includeOnline is enabled)
  const trendsCtx = document.getElementById("historicalTrendsChart")?.getContext("2d");
  if (trendsCtx) {
    const includeOnline = appState?.settings?.includeOnline !== false;
    const allMonthsSet = new Set();
    appState.personalIncomes.forEach(i => { if (i.date) allMonthsSet.add(i.date.substring(0, 7)); });
    appState.personalObligations.forEach(o => { if (o.date) allMonthsSet.add(o.date.substring(0, 7)); });
    if (includeOnline) {
      appState.creatorTransactions.forEach(t => { if (t.status !== "pending" && t.date) allMonthsSet.add(t.date.substring(0, 7)); });
      appState.freelanceTransactions.forEach(t => { if (t.status !== "pending" && t.date) allMonthsSet.add(t.date.substring(0, 7)); });
      (appState.freelanceProjects || []).forEach(p => (p.payments || []).forEach(pmt => { if (pmt.date) allMonthsSet.add(pmt.date.substring(0, 7)); }));
    }
    const currentYM = getLocalTodayStr().substring(0, 7);
    allMonthsSet.add(currentYM);

    const sortedAllMonths = Array.from(allMonthsSet).sort();
    const recentMonths = sortedAllMonths.slice(-6);

    const trendLabels = recentMonths;
    const trendIncomes = [];
    const trendObligations = [];
    const trendNet = [];

    recentMonths.forEach(m => {
      let incSum = appState.personalIncomes
        .filter(i => i.entryKind !== "capital_transfer" && (i.date || "").startsWith(m))
        .reduce((s, i) => s + Number(i.amount || 0), 0);
      let expSum = appState.personalObligations
        .filter(e => e.entryKind !== "capital_transfer" && (e.date || "").startsWith(m))
        .reduce((s, e) => s + Number(e.amount || 0), 0);

      if (includeOnline) {
        appState.creatorTransactions.forEach(t => {
          if (t.status === "pending" || !(t.date || "").startsWith(m)) return;
          if (t.flow === "revenue") incSum += Number(t.amount || 0);
          else expSum += Number(t.amount || 0);
        });
        appState.freelanceTransactions.forEach(t => {
          if (t.status === "pending" || !(t.date || "").startsWith(m)) return;
          if (t.flow === "income") incSum += Number(t.amount || 0);
          else expSum += Number(t.amount || 0);
        });
        (appState.freelanceProjects || []).forEach(p => {
          (p.payments || []).forEach(pmt => {
            if ((pmt.date || "").startsWith(m)) incSum += Number(pmt.amount || 0);
          });
        });
      }

      trendIncomes.push(incSum);
      trendObligations.push(expSum);
      trendNet.push(incSum - expSum);
    });

    const trInColor = isLight ? '#0F766E' : '#14B8A6';
    const trOutColor = isLight ? '#B91C1C' : '#F87171';
    const trCopperColor = isLight ? '#9A3412' : '#FB923C';

    if (trendsChart) {
      trendsChart.data.labels = trendLabels;
      trendsChart.data.datasets[0].data = trendIncomes;
      trendsChart.data.datasets[0].backgroundColor = trInColor;
      trendsChart.data.datasets[0].label = lang === 'ar' ? 'المداخيل (+)' : lang === 'es' ? 'Ingresos (+)' : 'Incomes (+)';
      trendsChart.data.datasets[1].data = trendObligations;
      trendsChart.data.datasets[1].backgroundColor = trOutColor;
      trendsChart.data.datasets[1].label = lang === 'ar' ? 'الالتزامات (-)' : lang === 'es' ? 'Obligaciones (-)' : 'Obligations (-)';
      trendsChart.data.datasets[2].data = trendNet;
      trendsChart.data.datasets[2].borderColor = trCopperColor;
      trendsChart.data.datasets[2].backgroundColor = trCopperColor;
      trendsChart.data.datasets[2].pointBackgroundColor = trCopperColor;
      trendsChart.data.datasets[2].label = lang === 'ar' ? 'صافي الفائض' : lang === 'es' ? 'Superávit neto' : 'Net Surplus';
      trendsChart.options.animation = chartAnim;
      trendsChart.options.scales.x.ticks.color = chartTickColor;
      trendsChart.options.scales.x.ticks.font = { size: 11, family: monoFont };
      trendsChart.options.scales.y.ticks.color = chartTickColor;
      trendsChart.options.scales.y.ticks.font = { size: 10, family: monoFont };
      trendsChart.options.scales.y.grid.color = chartGridColor;
      trendsChart.options.plugins.legend.labels.color = chartLegendColor;
      trendsChart.options.plugins.legend.labels.font = { size: 11, weight: 'bold', family: textFont };
      trendsChart.update();
    } else {
      trendsChart = new Chart(trendsCtx, {
        type: 'bar',
        data: {
          labels: trendLabels,
          datasets: [
            {
              label: lang === 'ar' ? 'المداخيل (+)' : lang === 'es' ? 'Ingresos (+)' : 'Incomes (+)',
              data: trendIncomes,
              backgroundColor: trInColor,
              borderRadius: 6
            },
            {
              label: lang === 'ar' ? 'الالتزامات (-)' : lang === 'es' ? 'Obligaciones (-)' : 'Obligations (-)',
              data: trendObligations,
              backgroundColor: trOutColor,
              borderRadius: 6
            },
            {
              type: 'line',
              label: lang === 'ar' ? 'صافي الفائض' : lang === 'es' ? 'Superávit neto' : 'Net Surplus',
              data: trendNet,
              borderColor: trCopperColor,
              backgroundColor: trCopperColor,
              borderWidth: 2.5,
              pointRadius: 4,
              pointBackgroundColor: trCopperColor,
              tension: 0.25
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: chartAnim,
          scales: {
            x: {
              grid: { display: false },
              ticks: { color: chartTickColor, font: { size: 11, family: monoFont } }
            },
            y: {
              grid: { color: chartGridColor },
              ticks: {
                color: chartTickColor,
                font: { size: 10, family: monoFont },
                callback: function(val) {
                  return appState?.settings?.privacyMode ? '•••' : val.toLocaleString('en-US');
                }
              }
            }
          },
          plugins: {
            legend: {
              labels: { color: chartLegendColor, font: { size: 11, weight: 'bold', family: textFont } }
            },
            tooltip: {
              callbacks: {
                label: function(context) {
                  return ` ${context.dataset.label}: ${formatMoney(context.raw)}`;
                }
              }
            }
          }
        }
      });
    }
  }
}

// Action Handlers & Inline Mutations
async function updateAssetQtyInline(assetId, newQty) {
  const asset = appState.assets.find(a => a.id === assetId);
  if (asset) {
    asset.quantity = Math.max(0, parseFloat(newQty) || 0);
    await persistState();
    renderAll();
    showToast(tr('تم تحديث كمية الأصل وصافي الثروة', 'Asset quantity & Net Worth updated', 'Cantidad de activo y patrimonio neto actualizados'));
  }
}

async function updateAssetPriceInline(assetId, newPrice) {
  const asset = appState.assets.find(a => a.id === assetId);
  if (asset) {
    const baseCurr = appState?.settings?.currency || "EGP";
    const parsed = Math.max(0, parseFloat(newPrice) || 0);
    asset.unitPrice = typeof roundCurrency === "function" ? roundCurrency(parsed, baseCurr) : parsed;
    await persistState();
    renderAll();
    showToast(tr('تم تحديث سعر الأصل وصافي الثروة', 'Asset price & Net Worth updated', 'Precio de activo y patrimonio neto actualizados'));
  }
}

async function deletePersonalIncome(id) {
  const ok = await requestConfirmation(
    tr('حذف مصدر الدخل', 'Delete Income', 'Eliminar ingreso'),
    tr('هل أنت متأكد من حذف هذا البند نهائياً؟', 'Are you sure you want to permanently delete this income?', '¿Está seguro de que desea eliminar permanentemente este ingreso?')
  );
  if (ok) {
    appState.personalIncomes = appState.personalIncomes.filter(i => i.id !== id);
    await persistState();
    renderAll();
    showToast(tr('تم الحذف بنجاح', 'Income deleted', 'Ingreso eliminado con éxito'));
  }
}

async function deletePersonalObligation(id) {
  const ok = await requestConfirmation(
    tr('حذف الالتزام المالي', 'Delete Obligation', 'Eliminar compromiso'),
    tr('هل أنت متأكد من حذف هذا الالتزام نهائياً؟', 'Are you sure you want to permanently delete this obligation?', '¿Está seguro de que desea eliminar este compromiso financiero?')
  );
  if (ok) {
    appState.personalObligations = appState.personalObligations.filter(o => o.id !== id);
    await persistState();
    renderAll();
    showToast(tr('تم الحذف بنجاح', 'Obligation deleted', 'Compromiso eliminado con éxito'));
  }
}

async function deleteAsset(id) {
  const ok = await requestConfirmation(
    tr('حذف الأصل', 'Delete Asset', 'Eliminar activo'),
    tr('هل أنت متأكد من حذف هذا الأصل من محفظتك؟', 'Are you sure you want to delete this asset?', '¿Está seguro de que desea eliminar este activo?')
  );
  if (ok) {
    appState.assets = appState.assets.filter(a => a.id !== id);
    await persistState();
    renderAll();
    showToast(tr('تم حذف الأصل وإعادة تقييم الثروة', 'Asset deleted', 'Activo eliminado'));
  }
}

async function deleteChannel(id) {
  const ok = await requestConfirmation(
    tr('حذف القناة', 'Delete Channel', 'Eliminar canal'),
    tr('سيتم حذف القناة وكافة العمليات المرتبطة بها!', 'Deleting this channel will remove all its related transactions!', '¡Al eliminar este canal se eliminarán todas sus transacciones relacionadas!')
  );
  if (ok) {
    appState.channels = appState.channels.filter(c => c.id !== id);
    appState.creatorTransactions = appState.creatorTransactions.filter(t => t.channelId !== id);
    await persistState();
    renderAll();
    showToast(tr('تم حذف القناة وبياناتها', 'Channel & transactions removed', 'Canal y transacciones eliminados'));
  }
}

async function deleteCreatorTx(id) {
  const ok = await requestConfirmation(
    tr('حذف المعاملة', 'Delete Transaction', 'Eliminar transacción'),
    tr('هل أنت متأكد من حذف هذه المعاملة؟', 'Are you sure you want to delete this transaction?', '¿Está seguro de que desea eliminar esta transacción?')
  );
  if (ok) {
    appState.creatorTransactions = appState.creatorTransactions.filter(t => t.id !== id);
    await persistState();
    renderAll();
    showToast(tr('تم الحذف', 'Transaction deleted', 'Transacción eliminada'));
  }
}

async function deleteFreelanceTx(id) {
  const ok = await requestConfirmation(
    tr('حذف عملية العمل الحر', 'Delete Freelance Entry', 'Eliminar entrada de freelance'),
    tr('هل أنت متأكد من حذف هذا السجل؟', 'Are you sure you want to delete this entry?', '¿Está seguro de que desea eliminar esta entrada?')
  );
  if (ok) {
    appState.freelanceTransactions = appState.freelanceTransactions.filter(t => t.id !== id);
    await persistState();
    renderAll();
    showToast(tr('تم الحذف', 'Entry deleted', 'Entrada eliminada'));
  }
}

async function markCreatorTxPaid(id) {
  const tx = appState.creatorTransactions.find(t => t.id === id);
  if (!tx) return;
  tx.status = "paid";
  await persistState();
  renderAll();
  const dict = i18n[appState.settings.lang] || i18n.en;
  showToast(dict.marked_paid_success || "Marked as received");
}

async function markFreelanceTxPaid(id) {
  const tx = appState.freelanceTransactions.find(t => t.id === id);
  if (!tx) return;
  tx.status = "paid";
  await persistState();
  renderAll();
  const dict = i18n[appState.settings.lang] || i18n.en;
  showToast(dict.marked_paid_success || "Marked as received");
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}


// Live Daily Currency & Gold 24k Auto-Sync Engine (Multi-Source with Offline Fallback & Sanity Bounds)
const TROY_OUNCE_GRAMS = 31.1034768;
let isSyncingRates = false;

function isSaneMarketRate(val) {
  const num = Number(val);
  return Number.isFinite(num) && num >= 0.0001 && num <= 10000000;
}

async function fetchJsonWithTimeout(url, timeoutMs = 8000) {
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : 0;
  try {
    const res = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
    if (!res || !res.ok) return null;
    return await res.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchLiveMarketRates(isManual = false) {
  if (isSyncingRates) return;
  const lang = appState.settings.lang || "ar";
  const dict = i18n[lang] || i18n.en;

  if (!navigator.onLine) {
    if (isManual) showToast(dict.sync_status_offline, "info");
    return;
  }

  isSyncingRates = true;
  const icon1 = document.getElementById("syncRatesIcon");
  const icon2 = document.getElementById("headerSyncIcon");
  const statusEl = document.getElementById("lastSyncStatusText");
  if (icon1) icon1.classList.add("fa-spin");
  if (icon2) icon2.classList.add("fa-spin");
  if (statusEl) statusEl.textContent = dict.sync_status_fetching;

  const baseCurr = (appState.settings.currency || "USD").toUpperCase();
  const baseLower = baseCurr.toLowerCase();

  try {
    let usdInBase = null;
    let eurInBase = null;
    let goldGramInBase = null;

    // 1. Primary Exchange Rate Source: Versioned ExchangeRate-API (v6)
    try {
      const dataPrimary = await fetchJsonWithTimeout(`https://open.er-api.com/v6/latest/USD`);
      if (dataPrimary && dataPrimary.rates && isSaneMarketRate(dataPrimary.rates[baseCurr])) {
        const usdToBase = Number(dataPrimary.rates[baseCurr]);
        const usdToEur = isSaneMarketRate(dataPrimary.rates.EUR) ? Number(dataPrimary.rates.EUR) : 0.92;
        if (isSaneMarketRate(usdToBase)) usdInBase = usdToBase;
        const calcEur = usdToBase / usdToEur;
        if (isSaneMarketRate(calcEur)) eurInBase = calcEur;
      }
    } catch (e) {
      console.warn("Primary v6 ExchangeRate-API fallback:", e);
    }

    // 2. Fallback Exchange Rate & Precious Metals Source: Fawazahmed0 Currency API
    if (!usdInBase || !eurInBase || !goldGramInBase) {
      try {
        const json = await fetchJsonWithTimeout(`https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${baseLower}.json`);
        const ratesObj = json && json[baseLower];
        if (ratesObj) {
          if (!usdInBase && isSaneMarketRate(ratesObj.usd)) {
            const calcUsd = 1 / Number(ratesObj.usd);
            if (isSaneMarketRate(calcUsd)) usdInBase = calcUsd;
          }
          if (!eurInBase && isSaneMarketRate(ratesObj.eur)) {
            const calcEur = 1 / Number(ratesObj.eur);
            if (isSaneMarketRate(calcEur)) eurInBase = calcEur;
          }
          if (isSaneMarketRate(ratesObj.xau)) {
            const xauInBase = 1 / Number(ratesObj.xau);
            const g = xauInBase / TROY_OUNCE_GRAMS;
            if (isSaneMarketRate(g)) goldGramInBase = g;
          }
        }
      } catch (e) {
        console.warn("Secondary currency API fallback:", e);
      }
    }

    // 3. Dedicated Spot Gold Price API (XAU/USD) for live 24k Gold gram pricing
    try {
      const goldData = await fetchJsonWithTimeout("https://api.gold-api.com/price/XAU");
      if (goldData && isSaneMarketRate(goldData.price) && isSaneMarketRate(usdInBase)) {
        const xauUsd = Number(goldData.price);
        const g = (xauUsd * usdInBase) / TROY_OUNCE_GRAMS;
        if (isSaneMarketRate(g)) goldGramInBase = g;
      }
    } catch (e) {
      console.warn("Spot gold API fallback:", e);
    }

    const anyFetched = Boolean(
      isSaneMarketRate(usdInBase) ||
      isSaneMarketRate(eurInBase) ||
      isSaneMarketRate(goldGramInBase)
    );

    if (!anyFetched) {
      throw new Error("All live market rate providers failed to respond");
    }

    if (isSaneMarketRate(usdInBase)) appState.rates.usd = usdInBase < 1 ? Number(usdInBase.toFixed(3)) : Number(usdInBase.toFixed(2));
    if (isSaneMarketRate(eurInBase)) appState.rates.eur = eurInBase < 1 ? Number(eurInBase.toFixed(3)) : Number(eurInBase.toFixed(2));
    if (isSaneMarketRate(goldGramInBase)) {
      appState.rates.gold = (baseCurr === "USD" || baseCurr === "EUR" || goldGramInBase < 1000) ? Number(goldGramInBase.toFixed(2)) : Math.round(goldGramInBase);
    }

    const now = new Date();
    const todayStr = getLocalTodayStr(now);
    const timeStr = now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
    appState.rates.lastSyncDate = todayStr;
    appState.rates.lastSyncTime = `${todayStr} (${timeStr})`;

    await persistState();
    renderAll();
    if (isManual) showToast(dict.sync_status_success, "success");
  } catch (err) {
    console.warn("Live rate sync failed:", err);
    if (statusEl) statusEl.textContent = appState.rates.lastSyncTime || dict.sync_status_error;
    if (isManual) {
      showToast(navigator.onLine ? (dict.sync_status_error || dict.sync_status_offline) : dict.sync_status_offline, "error");
    }
  } finally {
    isSyncingRates = false;
    if (icon1) icon1.classList.remove("fa-spin");
    if (icon2) icon2.classList.remove("fa-spin");
  }
}

function checkAndRunDailyAutoSync() {
  if (appState.settings.autoSyncRates === false) return;
  const todayStr = getLocalTodayStr();
  if (appState.rates.lastSyncDate !== todayStr) {
    fetchLiveMarketRates(false);
  }
}

// Event Listeners & Modal Controllers
document.addEventListener("DOMContentLoaded", async () => {
  appState = await loadStoredState();

  if (appState.settings.autoSyncRates === undefined) {
    appState.settings.autoSyncRates = true;
  }
  updateLanguageUI();

  function scrubLockedDomMetrics() {
    ["kpiNetWorth", "kpiLiquidity", "kpiFreeLiquidity", "kpiEarmarkedGoals", "kpiAssetsValue", "kpiOnlineEarnings", "certsTotalPrincipal", "certsEstMonthlyYield", "certsEstAnnualYield"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.textContent = "••••••";
    });
    ["incomesList", "obligationsList", "assetsTableBody", "certificatesGrid", "debtsList", "savingsGoalsGrid", "freelanceProjectsGrid", "accountsBalancesGrid", "transfersList", "quickTemplatesList"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = "";
    });
  }

  const isVaultLockedAtBoot = typeof hasPendingEncryptedVault === "function" && hasPendingEncryptedVault();
  const isBootPinLocked = !isVaultLockedAtBoot && Boolean(appState?.settings?.pinEnabled && appState?.settings?.pinCode) && sessionStorage.getItem("puretech_unlocked") !== "true";
  if (!isVaultLockedAtBoot && !isBootPinLocked) {
    renderAll();
  } else {
    scrubLockedDomMetrics();
  }

  // Privacy Mode Toggle Listener
  document.getElementById("btnTogglePrivacy")?.addEventListener("click", async () => {
    appState.settings.privacyMode = !appState.settings.privacyMode;
    await persistState();
    updatePrivacyUI();
    renderAll();
  });

  // Encrypted Local Vault at Rest + Quick PIN Lock System
  let failedPinAttempts = 0;
  let pinLockoutUntil = 0;

  function updateVaultSecurityUI() {
    const dict = i18n[appState?.settings?.lang || "ar"] || i18n.en;
    const isEncrypted = Boolean(appState?.settings?.vaultEnabled);
    const badgeEl = document.getElementById("vaultEncryptionBadge");
    const toggleBtn = document.getElementById("btnToggleVaultEncryption");
    const lockBtn = document.getElementById("btnLockVaultNow");
    if (badgeEl) {
      badgeEl.textContent = isEncrypted
        ? (dict.vault_status_encrypted || tr('مشفّرة AES-256-GCM محلياً', 'Encrypted AES-256-GCM at Rest', 'Cifrada AES-256-GCM'))
        : (dict.vault_status_plain || tr('غير مشفرة على القرص', 'Standard Local Storage', 'Almacenamiento Estándar'));
      badgeEl.className = isEncrypted
        ? "px-2.5 py-1 rounded-full text-[11px] font-bold bg-positive-soft text-positive border"
        : "px-2.5 py-1 rounded-full text-[11px] font-bold bg-well text-subink border border-hairline";
    }
    if (toggleBtn) {
      toggleBtn.textContent = isEncrypted
        ? (dict.btn_disable_vault || tr('تعطيل تشفير الخزنة', 'Disable Vault Encryption', 'Desactivar Cifrado'))
        : (dict.btn_enable_vault || tr('تفعيل تشفير الخزنة محلياً', 'Enable Encrypted Vault', 'Activar Bóveda Cifrada'));
      toggleBtn.className = isEncrypted
        ? "px-4 py-2 rounded-xl bg-negative-soft hover:bg-[rgb(var(--rgb-negative)/0.2)] text-negative border text-xs font-bold transition-colors"
        : "px-4 py-2 rounded-xl atlas-btn-accent text-xs font-bold";
    }
    if (lockBtn) {
      lockBtn.classList.toggle("hidden", !isEncrypted);
    }
  }

  function checkPinSecurityOnStartup() {
    updateVaultSecurityUI();
    const isVaultPending = typeof hasPendingEncryptedVault === "function" && hasPendingEncryptedVault();
    const vaultUnlockModal = document.getElementById("vaultUnlockModal");
    const isPinActive = Boolean(appState?.settings?.pinEnabled && appState?.settings?.pinCode);
    const isVaultActive = Boolean(appState?.settings?.vaultEnabled);
    const quickLockBtn = document.getElementById("btnQuickLock");
    if (quickLockBtn) {
      if (isPinActive || isVaultActive) quickLockBtn.classList.remove("hidden");
      else quickLockBtn.classList.add("hidden");
    }

    if (isVaultPending && vaultUnlockModal) {
      scrubLockedDomMetrics();
      document.getElementById("pinLockScreen")?.classList.add("hidden");
      openAccessibleModal(vaultUnlockModal, document.getElementById("vaultUnlockInput"));
      return;
    }
    if (vaultUnlockModal) vaultUnlockModal.classList.add("hidden");

    const pinToggle = document.getElementById("pinLockEnabledToggle");
    const pinBox = document.getElementById("pinSettingsBox");
    const pinInp = document.getElementById("inputSettingsPin");
    const pinConfirmInp = document.getElementById("inputSettingsPinConfirm");
    if (pinToggle) pinToggle.checked = Boolean(appState?.settings?.pinEnabled);
    if (pinBox) {
      if (appState?.settings?.pinEnabled) pinBox.classList.remove("hidden");
      else pinBox.classList.add("hidden");
    }
    if (pinInp) {
      pinInp.value = "";
      pinInp.placeholder = appState?.settings?.pinEnabled ? ((i18n[appState?.settings?.lang] || i18n.en).pin_protected_placeholder || tr("•••• (محمي)", "•••• (Protected)", "•••• (Protegido)")) : "••••";
    }
    if (pinConfirmInp) {
      pinConfirmInp.value = "";
      pinConfirmInp.placeholder = "••••";
    }

    const isUnlocked = sessionStorage.getItem("puretech_unlocked") === "true";
    const lockScreen = document.getElementById("pinLockScreen");
    if (isPinActive && !isUnlocked) {
      scrubLockedDomMetrics();
      if (lockScreen) {
        openAccessibleModal(lockScreen, document.getElementById("pinUnlockInput"));
      }
    } else {
      if (lockScreen) lockScreen.classList.add("hidden");
    }
  }

  let triggerOnboardingTour = null;
  let scheduleWorkspaceTour = null;
  let activeWorkspaceId = "tab-overview";

  checkPinSecurityOnStartup();

  document.getElementById("vaultUnlockForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const inp = document.getElementById("vaultUnlockInput");
    const errEl = document.getElementById("vaultUnlockError");
    const pwd = inp?.value || "";
    if (!pwd) return;

    const res = typeof unlockEncryptedVaultWithPassphrase === "function"
      ? await unlockEncryptedVaultWithPassphrase(pwd)
      : { ok: false };

    if (res.ok && res.state) {
      appState = res.state;
      sessionStorage.setItem("puretech_unlocked", "true");
      closeAccessibleModal(document.getElementById("vaultUnlockModal"));
      if (errEl) errEl.classList.add("hidden");
      if (inp) inp.value = "";
      updateLanguageUI();
      checkPinSecurityOnStartup();
      renderAll();
      setTimeout(() => {
        if (typeof triggerOnboardingTour === "function") triggerOnboardingTour();
      }, 240);
      showToast(tr('تم فك تشفير الخزنة بنجاح', 'Encrypted vault unlocked', 'Bóveda descifrada con éxito'));
    } else {
      if (errEl) {
        errEl.textContent = tr('كلمة مرور الخزنة غير صحيحة', 'Incorrect vault passphrase', 'Contraseña incorrecta');
        errEl.classList.remove("hidden");
      }
      if (inp) {
        inp.value = "";
        inp.focus();
      }
    }
  });

  document.getElementById("btnForgotVault")?.addEventListener("click", async () => {
    const confirmed = await requestConfirmation(
      tr('إعادة ضبط الخزنة المشفرة', 'Reset Encrypted Vault', 'Restablecer Bóveda'),
      tr('تنبيه: لا يمكن استعادة البيانات المشفرة بدون كلمة المرور! هل تريد مسحها والبدء بمحفظة جديدة فارغة؟', 'Encrypted data cannot be recovered without its passphrase. Wipe encrypted storage and start fresh?', 'Los datos cifrados no pueden recuperarse sin su contraseña. ¿Borrar y reiniciar?')
    );
    if (confirmed) {
      const currentLang = appState?.settings?.lang || detectInitialLanguage();
      if (typeof wipeVaultSession === "function") wipeVaultSession();
      appState = getDefaultCleanState();
      appState.settings.lang = currentLang;
      await persistCleanState(appState);
      sessionStorage.setItem("puretech_unlocked", "true");
      closeAccessibleModal(document.getElementById("vaultUnlockModal"));
      updateLanguageUI();
      checkPinSecurityOnStartup();
      renderAll();
      showToast(tr('تم مسح الخزنة والبدء من الصفر', 'Vault wiped cleanly', 'Bóveda reiniciada'));
    }
  });

  document.getElementById("btnToggleVaultEncryption")?.addEventListener("click", async () => {
    if (typeof crypto === "undefined" || !crypto.subtle) {
      showToast(tr('تشفير WebCrypto يتطلب اتصال HTTPS أو localhost', 'WebCrypto requires HTTPS or localhost', 'WebCrypto requiere HTTPS o localhost'), 'error');
      return;
    }
    const isEncrypted = Boolean(appState?.settings?.vaultEnabled);
    if (!isEncrypted) {
      const pwd = await requestBackupPassword(
        tr('تفعيل الخزنة المشفرة محلياً (AES-256-GCM)', 'Enable Encrypted Local Vault', 'Activar Bóveda Cifrada'),
        tr('أدخل كلمة مرور قوية (6 أحرف فأكثر) لتشفير كل بياناتك داخل المتصفح نفسه:', 'Enter a strong passphrase (6+ chars) to encrypt all local browser storage at rest:', 'Ingresa una contraseña segura (6+ caracteres):'),
        true
      );
      if (!pwd) return;
      try {
        await enableEncryptedVaultWithPassphrase(pwd, appState);
        sessionStorage.setItem("puretech_unlocked", "true");
        checkPinSecurityOnStartup();
        showToast(tr('تم تفعيل تشفير التخزين المحلي بنجاح!', 'Local storage encrypted with AES-256-GCM!', '¡Almacenamiento local cifrado!'));
      } catch (err) {
        showToast(tr('تعذر تفعيل التشفير المحلي', 'Could not enable vault encryption', 'No se pudo activar el cifrado'), 'error');
      }
    } else {
      const pwd = await requestBackupPassword(
        tr('تعطيل تشفير الخزنة المحلية', 'Disable Encrypted Vault', 'Desactivar Bóveda Cifrada'),
        tr('أدخل كلمة مرور الخزنة الحالية لتأكيد فك التشفير الدائم:', 'Enter your current vault passphrase to revert to standard storage:', 'Ingresa la contraseña actual de la bóveda:'),
        false
      );
      if (!pwd) return;
      try {
        await disableEncryptedVaultWithPassphrase(pwd, appState);
        checkPinSecurityOnStartup();
        showToast(tr('تم تعطيل التشفير المحلي وحفظ البيانات', 'Vault encryption disabled', 'Cifrado desactivado'));
      } catch (err) {
        showToast(tr('كلمة المرور غير صحيحة', 'Wrong vault passphrase', 'Contraseña incorrecta'), 'error');
      }
    }
  });

  document.getElementById("btnLockVaultNow")?.addEventListener("click", () => lockWalletNow());

  document.getElementById("pinUnlockForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errorMsg = document.getElementById("pinErrorMsg");
    const now = Date.now();
    if (pinLockoutUntil > now) {
      const secs = Math.ceil((pinLockoutUntil - now) / 1000);
      if (errorMsg) {
        errorMsg.textContent = tr(`تم حظر المحاولات مؤقتاً — انتظر ${secs} ثانية`, `Too many attempts — wait ${secs}s`, `Demasiados intentos — espera ${secs}s`);
        errorMsg.classList.remove("hidden");
      }
      return;
    }

    const entered = (document.getElementById("pinUnlockInput")?.value || "").trim();
    const storedPin = String(appState?.settings?.pinCode || "");
    const verified = typeof verifyPinCode === "function"
      ? await verifyPinCode(entered, storedPin)
      : (entered === storedPin);

    if (verified) {
      failedPinAttempts = 0;
      pinLockoutUntil = 0;
      // Seamless upgrade of legacy unsalted/static-salt SHA-256 PIN to PBKDF2 random-salt format
      if (!storedPin.startsWith("pbkdf2_v2$") && typeof createSaltedPinHash === "function") {
        appState.settings.pinCode = await createSaltedPinHash(entered);
        await persistState();
      }
      sessionStorage.setItem("puretech_unlocked", "true");
      closeAccessibleModal(document.getElementById("pinLockScreen"));
      if (errorMsg) {
        errorMsg.classList.add("hidden");
        errorMsg.textContent = (i18n[appState?.settings?.lang || "ar"] || i18n.en).pin_incorrect || "Incorrect PIN";
      }
      document.getElementById("pinUnlockInput").value = "";
      renderAll();
      setTimeout(() => {
        if (typeof triggerOnboardingTour === "function") triggerOnboardingTour();
      }, 240);
    } else {
      failedPinAttempts += 1;
      if (failedPinAttempts >= 5) {
        pinLockoutUntil = Date.now() + 30000;
        if (errorMsg) {
          errorMsg.textContent = tr('محاولات خاطئة متكررة — انتظر 30 ثانية', 'Too many failed attempts — wait 30s', 'Demasiados intentos — espera 30s');
        }
      } else if (errorMsg) {
        errorMsg.textContent = (i18n[appState?.settings?.lang || "ar"] || i18n.en).pin_incorrect || "Incorrect PIN";
      }
      if (errorMsg) errorMsg.classList.remove("hidden");
      const inp = document.getElementById("pinUnlockInput");
      if (inp) {
        inp.value = "";
        inp.focus();
      }
    }
  });

  document.getElementById("btnForgotPin")?.addEventListener("click", async () => {
    const lang = appState?.settings?.lang || "ar";
    const dict = i18n[lang] || i18n.en;
    const confirmed = await requestConfirmation(
      dict.confirm_reset_pin_title || "Reset Wallet Lock",
      dict.confirm_reset_pin_msg || "Forgot your PIN? This will disable the PIN lock and restore wallet access. Proceed?"
    );
    if (confirmed) {
      const currentLang = appState?.settings?.lang || detectInitialLanguage();
      const currentCurrency = appState?.settings?.currency || "USD";
      appState = getDefaultCleanState();
      appState.settings.lang = currentLang;
      appState.settings.currency = currentCurrency;
      appState.settings.pinEnabled = false;
      appState.settings.pinCode = "";
      sessionStorage.setItem("puretech_unlocked", "true");
      document.getElementById("pinLockScreen")?.classList.add("hidden");
      const pinInp = document.getElementById("pinUnlockInput");
      if (pinInp) pinInp.value = "";
      document.getElementById("pinErrorMsg")?.classList.add("hidden");
      checkPinSecurityOnStartup();
      await persistState();
      updateLanguageUI();
      renderAll();
      showToast(dict.pin_disabled || 'PIN lock disabled');
    }
  });

  function lockWalletNow() {
    sessionStorage.removeItem("puretech_unlocked");
    if (appState?.settings?.vaultEnabled && typeof lockVaultInMemory === "function") {
      lockVaultInMemory();
      if (typeof getSafeUiBootMeta === "function") {
        appState = getSafeUiBootMeta();
      }
      scrubLockedDomMetrics();
      const vModal = document.getElementById("vaultUnlockModal");
      const vErr = document.getElementById("vaultUnlockError");
      const vInp = document.getElementById("vaultUnlockInput");
      if (vErr) vErr.classList.add("hidden");
      if (vInp) vInp.value = "";
      if (vModal) openAccessibleModal(vModal, vInp);
      showToast(tr('تم قفل ومسح ذاكرة الخزنة المشفرة', 'Encrypted vault locked', 'Bóveda cifrada bloqueada'), 'info');
      return;
    }

    scrubLockedDomMetrics();
    const lockScreen = document.getElementById("pinLockScreen");
    const errorMsg = document.getElementById("pinErrorMsg");
    const inp = document.getElementById("pinUnlockInput");
    if (errorMsg) errorMsg.classList.add("hidden");
    if (inp) inp.value = "";
    if (lockScreen) openAccessibleModal(lockScreen, inp);
    showToast(tr('تم قفل المحفظة', 'Wallet locked', 'Billetera bloqueada'), 'info');
  }

  document.getElementById("btnQuickLock")?.addEventListener("click", lockWalletNow);
  document.getElementById("btnManualLock")?.addEventListener("click", lockWalletNow);

  document.getElementById("pinLockEnabledToggle")?.addEventListener("change", async (e) => {
    const isChecked = e.target.checked;
    const pinBox = document.getElementById("pinSettingsBox");
    const lang = appState?.settings?.lang || "ar";
    const dict = i18n[lang] || i18n.en;

    if (isChecked) {
      if (pinBox) pinBox.classList.remove("hidden");
      document.getElementById("inputSettingsPin")?.focus();
    } else {
      appState.settings.pinEnabled = false;
      appState.settings.pinCode = "";
      if (pinBox) pinBox.classList.add("hidden");
      document.getElementById("btnQuickLock")?.classList.add("hidden");
      document.getElementById("inputSettingsPin").value = "";
      const pinConfirm = document.getElementById("inputSettingsPinConfirm");
      if (pinConfirm) pinConfirm.value = "";
      await persistState();
      showToast(dict.pin_disabled || 'PIN lock disabled');
    }
  });

  document.getElementById("btnSavePin")?.addEventListener("click", async () => {
    const pinVal = (document.getElementById("inputSettingsPin")?.value || "").trim();
    const pinConfirm = (document.getElementById("inputSettingsPinConfirm")?.value || "").trim();
    const lang = appState?.settings?.lang || "ar";
    const dict = i18n[lang] || i18n.en;

    if (!/^\d{4}$/.test(pinVal)) {
      showToast(tr('يرجى إدخال رمز PIN مكون من 4 أرقام عددية', 'Please enter a 4-digit numeric PIN', 'Ingrese un código PIN de 4 dígitos numéricos'), 'error');
      document.getElementById("inputSettingsPin")?.focus();
      return;
    }

    if (pinVal !== pinConfirm) {
      showToast(dict.err_pin_mismatch || tr('رمزا الـ PIN غير متطابقين', 'PIN entries do not match', 'Los códigos PIN no coinciden'), 'error');
      document.getElementById("inputSettingsPinConfirm")?.focus();
      return;
    }

    appState.settings.pinEnabled = true;
    appState.settings.pinCode = typeof createSaltedPinHash === "function"
      ? await createSaltedPinHash(pinVal)
      : (typeof hashPinCode === "function" ? await hashPinCode(pinVal) : pinVal);
    sessionStorage.setItem("puretech_unlocked", "true");
    const pinInp = document.getElementById("inputSettingsPin");
    const pinConfInp = document.getElementById("inputSettingsPinConfirm");
    if (pinInp) {
      pinInp.value = "";
      pinInp.placeholder = dict.pin_protected_placeholder || tr("•••• (محمي)", "•••• (Protected)", "•••• (Protegido)");
    }
    if (pinConfInp) pinConfInp.value = "";
    document.getElementById("btnQuickLock")?.classList.remove("hidden");
    await persistState();
    showToast(dict.pin_saved || 'PIN code saved');
  });

  // Trigger automatic daily rate check on launch & every 6 hours
  checkAndRunDailyAutoSync();
  setInterval(checkAndRunDailyAutoSync, 6 * 60 * 60 * 1000);

  const today = getLocalTodayStr();
  document.getElementById("txDateInput").value = today;
  document.getElementById("creatorTxDateInput").value = today;
  document.getElementById("flTxDateInput").value = today;

  // 5-Workspace Tab Controller & WAI-ARIA State Synchronization
  function activateWorkspace(targetTabId, opts = {}) {
    activeWorkspaceId = targetTabId || "tab-overview";
    document.querySelectorAll(".nav-tab").forEach(b => {
      b.classList.remove("active", "bg-brand-600", "text-white", "border-brand-600");
      b.classList.add("text-subink", "border-transparent", "hover:text-ink", "hover:bg-well");
      b.setAttribute("aria-selected", "false");
    });
    const activeBtn = document.querySelector(`.nav-tab[data-tab="${activeWorkspaceId}"]`);
    if (activeBtn) {
      activeBtn.classList.add("active", "bg-brand-600", "text-white", "border-brand-600");
      activeBtn.classList.remove("text-subink", "border-transparent", "hover:text-ink", "hover:bg-well");
      activeBtn.setAttribute("aria-selected", "true");
    }

    document.querySelectorAll(".tab-content").forEach(content => {
      content.classList.add("hidden");
    });
    document.getElementById(activeWorkspaceId)?.classList.remove("hidden");

    const ctxBar = document.getElementById("globalContextBar");
    if (ctxBar) {
      if (activeWorkspaceId === "tab-settings") ctxBar.classList.add("hidden");
      else ctxBar.classList.remove("hidden");
    }

    if (activeWorkspaceId === "tab-overview") {
      setTimeout(() => {
        wealthChart?.resize();
        pillarsChart?.resize();
        trendsChart?.resize();
      }, 50);
    }

    if (!opts?.skipTourSchedule && typeof scheduleWorkspaceTour === "function") {
      scheduleWorkspaceTour(activeWorkspaceId);
    }
  }

  // Initialize active tab styling cleanly on boot
  activateWorkspace("tab-overview");

  document.querySelectorAll(".nav-tab").forEach((tabBtn, idx, allTabs) => {
    tabBtn.addEventListener("click", () => {
      activateWorkspace(tabBtn.getAttribute("data-tab"));
    });
    tabBtn.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        const isRtl = document.documentElement.dir === "rtl";
        const step = (e.key === "ArrowRight") ? (isRtl ? -1 : 1) : (isRtl ? 1 : -1);
        const nextIdx = (idx + step + allTabs.length) % allTabs.length;
        e.preventDefault();
        allTabs[nextIdx].focus();
        activateWorkspace(allTabs[nextIdx].getAttribute("data-tab"));
      }
    });
  });

  // Studio Sub-Tabs (Creators Hub vs Freelance Workspace)
  function activateStudioSubTab(mode) {
    const crBtn = document.getElementById("studioSubTabCreators");
    const flBtn = document.getElementById("studioSubTabFreelance");
    const crPanel = document.getElementById("studioPanelCreators");
    const flPanel = document.getElementById("studioPanelFreelance");
    const isCreators = mode !== "freelance";

    if (crBtn && flBtn) {
      crBtn.className = `px-4 py-2 rounded-xl text-xs font-bold transition-colors ${isCreators ? 'bg-brand-600 text-white' : 'text-subink hover:text-ink'}`;
      crBtn.setAttribute("aria-selected", String(isCreators));
      flBtn.className = `px-4 py-2 rounded-xl text-xs font-bold transition-colors ${!isCreators ? 'bg-brand-600 text-white' : 'text-subink hover:text-ink'}`;
      flBtn.setAttribute("aria-selected", String(!isCreators));
    }
    if (crPanel) crPanel.classList.toggle("hidden", !isCreators);
    if (flPanel) flPanel.classList.toggle("hidden", isCreators);
  }

  document.getElementById("studioSubTabCreators")?.addEventListener("click", () => activateStudioSubTab("creators"));
  document.getElementById("studioSubTabFreelance")?.addEventListener("click", () => activateStudioSubTab("freelance"));

  // Quick Log Launcher & Empty State Onboarding Shortcuts
  const quickLogModal = document.getElementById("quickLogModal");
  const openQuickLog = () => openAccessibleModal(quickLogModal);
  document.getElementById("btnOpenQuickLog")?.addEventListener("click", openQuickLog);
  document.getElementById("btnMobileQuickLog")?.addEventListener("click", openQuickLog);

  document.querySelectorAll("[data-quick-action]").forEach(btn => {
    btn.addEventListener("click", () => {
      const action = btn.getAttribute("data-quick-action");
      closeAccessibleModal(quickLogModal);
      if (action === "income") {
        activateWorkspace("tab-personal");
        openTxModal("income");
      } else if (action === "expense") {
        activateWorkspace("tab-personal");
        openTxModal("expense");
      } else if (action === "asset") {
        activateWorkspace("tab-assets");
        document.getElementById("btnOpenAddAsset")?.click();
      } else if (action === "certificate") {
        activateWorkspace("tab-assets");
        document.getElementById("btnOpenAddCert")?.click();
      } else if (action === "creator") {
        activateWorkspace("tab-studio");
        activateStudioSubTab("creators");
        if (appState.channels.length === 0) {
          document.getElementById("btnOpenAddChannel")?.click();
        } else {
          document.getElementById("btnOpenAddCreatorTx")?.click();
        }
      } else if (action === "freelance") {
        activateWorkspace("tab-studio");
        activateStudioSubTab("freelance");
        document.getElementById("btnOpenAddFreelanceTx")?.click();
      } else if (action === "debt") {
        activateWorkspace("tab-personal");
        document.getElementById("btnOpenAddDebt")?.click();
      } else if (action === "goal") {
        activateWorkspace("tab-personal");
        document.getElementById("btnOpenAddGoal")?.click();
      } else if (action === "transfer") {
        activateWorkspace("tab-personal");
        window.openTransferModal?.();
      }
    });
  });

  document.getElementById("btnOnboardingIncome")?.addEventListener("click", () => {
    activateWorkspace("tab-personal");
    openTxModal("income");
  });
  document.getElementById("btnOnboardingAsset")?.addEventListener("click", () => {
    activateWorkspace("tab-assets");
    document.getElementById("btnOpenAddAsset")?.click();
  });
  document.getElementById("btnOnboardingDemo")?.addEventListener("click", () => {
    document.getElementById("btnLoadSampleData")?.click();
  });
  document.getElementById("btnOnboardingRestore")?.addEventListener("click", () => {
    activateWorkspace("tab-settings");
  });
  document.getElementById("btnExitDemoWipe")?.addEventListener("click", () => {
    document.getElementById("btnOpenClearConfirm")?.click();
  });

  document.querySelectorAll(".lang-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetLang = btn.getAttribute("data-lang");
      appState.settings.lang = targetLang;
      if (typeof syncDefaultLocalizedStrings === "function") {
        syncDefaultLocalizedStrings(appState, targetLang);
      }
      persistState();
      updateLanguageUI();
      renderAll();
      showToast(targetLang === 'ar' ? 'تم التبديل إلى اللغة العربية' : targetLang === 'es' ? 'Cambiado a Español' : 'Switched to English');
    });
  });

  const FALLBACK_RATES_BY_CURRENCY = {
    USD: { usd: 1.00, eur: 1.08, gold: 85.50 },
    EUR: { usd: 0.92, eur: 1.00, gold: 79.00 },
    EGP: { usd: 48.50, eur: 52.20, gold: 3750 },
    SAR: { usd: 3.75, eur: 4.05, gold: 320.50 },
    AED: { usd: 3.67, eur: 3.97, gold: 314.00 },
    KWD: { usd: 0.307, eur: 0.332, gold: 26.25 },
    QAR: { usd: 3.64, eur: 3.93, gold: 311.50 },
    OMR: { usd: 0.385, eur: 0.416, gold: 32.90 },
    TND: { usd: 3.10, eur: 3.35, gold: 265.00 },
    MAD: { usd: 9.95, eur: 10.75, gold: 850.00 },
    TRY: { usd: 34.20, eur: 36.90, gold: 2925 },
    GEL: { usd: 2.72, eur: 2.94, gold: 232.50 }
  };

  // 3-Option Currency Migration Prompt
  function requestCurrencyMigration(oldCurr, newCurr, conversionFactor) {
    return new Promise((resolve) => {
      if (typeof activeCurrMigrateCleanup === "function") {
        activeCurrMigrateCleanup("cancel");
      }
      const modal = document.getElementById("currencyMigrateModal");
      const descEl = document.getElementById("currMigrateDesc");
      const factorValEl = document.getElementById("currMigrateFactorVal");
      const btnConvert = document.getElementById("btnCurrMigrateConvert");
      const btnLabelOnly = document.getElementById("btnCurrMigrateLabelOnly");
      const btnAbort = document.getElementById("btnCurrMigrateAbort");
      const btnAbortX = document.getElementById("btnCurrMigrateCancelX");

      const dict = i18n[appState.settings.lang || "ar"] || i18n.en;
      if (descEl) {
        descEl.textContent = (dict.convert_currency_msg || "Switch ({old}) to ({new})?")
          .replace("{old}", oldCurr)
          .replace("{new}", newCurr);
      }
      if (factorValEl) {
        factorValEl.textContent = `1 ${oldCurr} = ${conversionFactor.toFixed(4)} ${newCurr}`;
      }

      const cleanup = (choice) => {
        activeCurrMigrateCleanup = null;
        closeAccessibleModal(modal);
        btnConvert.onclick = null;
        btnLabelOnly.onclick = null;
        btnAbort.onclick = null;
        if (btnAbortX) btnAbortX.onclick = null;
        resolve(choice);
      };

      activeCurrMigrateCleanup = cleanup;
      btnConvert.onclick = () => cleanup("convert");
      btnLabelOnly.onclick = () => cleanup("label_only");
      btnAbort.onclick = () => cleanup("cancel");
      if (btnAbortX) btnAbortX.onclick = () => cleanup("cancel");
      openAccessibleModal(modal, btnConvert);
    });
  }

  async function previewLiveRatesForCurrency(targetCurr) {
    const baseUpper = String(targetCurr || "USD").toUpperCase();
    const baseLower = baseUpper.toLowerCase();
    const fallback = FALLBACK_RATES_BY_CURRENCY[baseUpper] || { usd: 1, eur: 0.92, gold: 85.5 };
    const resolved = { ...fallback };
    if (!navigator.onLine || appState.settings.autoSyncRates === false) return resolved;

    try {
      const json = await fetchJsonWithTimeout(`https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${baseLower}.json`);
      const r = json && json[baseLower];
      if (r) {
        if (isSaneMarketRate(r.usd) && isSaneMarketRate(1 / Number(r.usd))) resolved.usd = 1 / Number(r.usd);
        if (isSaneMarketRate(r.eur) && isSaneMarketRate(1 / Number(r.eur))) resolved.eur = 1 / Number(r.eur);
        if (isSaneMarketRate(r.xau) && isSaneMarketRate((1 / Number(r.xau)) / TROY_OUNCE_GRAMS)) resolved.gold = (1 / Number(r.xau)) / TROY_OUNCE_GRAMS;
      }
    } catch (_) {}
    return resolved;
  }

  document.getElementById("currencySelect").addEventListener("change", async (e) => {
    const oldCurr = appState.settings.currency || "USD";
    const newCurr = e.target.value;
    if (oldCurr === newCurr) return;

    const oldUsdRate = Number(appState.rates.usd) || (FALLBACK_RATES_BY_CURRENCY[oldCurr]?.usd) || 1;
    const previewRates = await previewLiveRatesForCurrency(newCurr);
    const newUsdRate = Number(previewRates.usd) || 1;
    const conversionFactor = newUsdRate / oldUsdRate;

    const hasExistingRecords = (
      appState.personalIncomes.length > 0 ||
      appState.personalObligations.length > 0 ||
      appState.assets.length > 0 ||
      (appState.certificates && appState.certificates.length > 0) ||
      appState.creatorTransactions.length > 0 ||
      appState.freelanceTransactions.length > 0 ||
      (appState.debts && appState.debts.length > 0) ||
      (appState.savingsGoals && appState.savingsGoals.length > 0) ||
      (appState.freelanceProjects && appState.freelanceProjects.length > 0)
    );

    let migrationChoice = "label_only";
    if (hasExistingRecords) {
      migrationChoice = await requestCurrencyMigration(oldCurr, newCurr, conversionFactor);
      if (migrationChoice === "cancel") {
        e.target.value = oldCurr;
        return;
      }
    }
    const shouldConvert = migrationChoice === "convert";

    appState.settings.currency = newCurr;
    appState.rates.usd = previewRates.usd < 1 ? Number(previewRates.usd.toFixed(3)) : Number(previewRates.usd.toFixed(2));
    appState.rates.eur = previewRates.eur < 1 ? Number(previewRates.eur.toFixed(3)) : Number(previewRates.eur.toFixed(2));
    appState.rates.gold = (newCurr === "USD" || newCurr === "EUR" || previewRates.gold < 1000) ? Number(previewRates.gold.toFixed(2)) : Math.round(previewRates.gold);

    const exactNewUsdRate = Number(appState.rates.usd) || newUsdRate;
    const exactFactor = exactNewUsdRate / oldUsdRate;
    const scaleVal = (v) => (typeof roundCurrency === "function"
      ? roundCurrency(Number(v || 0) * exactFactor, newCurr)
      : Number((Number(v || 0) * exactFactor).toFixed(2)));
    const rNew = (v) => (typeof roundCurrency === "function" ? roundCurrency(v, newCurr) : Number(Number(v || 0).toFixed(2)));

    if (!shouldConvert) {
      // Label-only rename: explicitly update non-foreign base entries to newCurr so future conversions don't misread stale "USD"/"EUR" labels
      const retagBaseOnly = (list) => {
        (list || []).forEach(tx => {
          if (!tx.foreignAmount || tx.currency === oldCurr) {
            tx.currency = newCurr;
            tx.foreignAmount = null;
            tx.exchangeRate = 1;
          }
        });
      };
      retagBaseOnly(appState.personalIncomes);
      retagBaseOnly(appState.personalObligations);
      retagBaseOnly(appState.creatorTransactions);
      retagBaseOnly(appState.freelanceTransactions);
      (appState.certificates || []).forEach(c => {
        if (!c.currency || c.currency === oldCurr) c.currency = newCurr;
      });
    } else if (Math.abs(exactFactor - 1) > 0.0001) {
      const scaleTxList = (list) => {
        list.forEach(tx => {
          const origCurr = tx.currency || oldCurr;
          const isExplicitForeign = Boolean(tx.foreignAmount && Number(tx.foreignAmount) > 0 && (origCurr === "USD" || origCurr === "EUR") && origCurr !== oldCurr);

          if (isExplicitForeign) {
            const origForeignAmt = Number(tx.foreignAmount);
            if (newCurr === origCurr) {
              tx.amount = rNew(origForeignAmt);
              tx.currency = newCurr;
              tx.foreignAmount = null;
              tx.exchangeRate = 1;
            } else {
              const targetRate = origCurr === "USD" ? (Number(appState.rates.usd) || 1) : (Number(appState.rates.eur) || 1);
              tx.currency = origCurr;
              tx.foreignAmount = origForeignAmt;
              tx.exchangeRate = targetRate;
              tx.amount = rNew(origForeignAmt * targetRate);
            }
          } else {
            tx.amount = scaleVal(tx.amount);
            tx.currency = newCurr;
            tx.foreignAmount = null;
            tx.exchangeRate = 1;
          }
        });
      };
      scaleTxList(appState.personalIncomes);
      scaleTxList(appState.personalObligations);
      scaleTxList(appState.creatorTransactions);
      scaleTxList(appState.freelanceTransactions);

      appState.assets.forEach(ast => {
        if (ast.category === "usd") {
          ast.unitPrice = appState.rates.usd;
        } else if (ast.category === "eur") {
          ast.unitPrice = appState.rates.eur;
        } else if (ast.category === "gold") {
          ast.unitPrice = getCalculatedGoldRate(ast.karat || "24k");
        } else {
          ast.unitPrice = scaleVal(ast.unitPrice);
        }
        if (ast.purchasePrice !== undefined && ast.purchasePrice !== null && ast.purchasePrice !== "") {
          ast.purchasePrice = scaleVal(ast.purchasePrice);
        }
      });

      (appState.certificates || []).forEach(c => {
        if (!c.currency || c.currency === oldCurr) {
          c.principal = scaleVal(c.principal);
          c.currency = newCurr;
        }
      });

      if (appState.monthlyBudget && appState.monthlyBudget.amount > 0) {
        appState.monthlyBudget.amount = scaleVal(appState.monthlyBudget.amount);
      }
      (appState.debts || []).forEach(d => {
        d.totalAmount = scaleVal(d.totalAmount);
        d.paidAmount = scaleVal(d.paidAmount);
      });
      (appState.savingsGoals || []).forEach(g => {
        g.targetAmount = scaleVal(g.targetAmount);
        g.savedAmount = scaleVal(g.savedAmount);
      });
      (appState.freelanceProjects || []).forEach(prj => {
        if (prj.currency !== "USD" && prj.currency !== "EUR") {
          prj.agreedAmount = scaleVal(prj.agreedAmount);
          prj.currency = newCurr;
        }
        (prj.payments || []).forEach(pmt => {
          if ((pmt.currency === "USD" || pmt.currency === "EUR") && pmt.foreignAmount) {
            if (newCurr === pmt.currency) {
              pmt.amount = rNew(Number(pmt.foreignAmount));
              pmt.exchangeRate = 1;
            } else {
              const r = pmt.currency === "USD" ? (Number(appState.rates.usd) || 1) : (Number(appState.rates.eur) || 1);
              pmt.exchangeRate = r;
              pmt.amount = rNew(Number(pmt.foreignAmount) * r);
            }
          } else {
            pmt.amount = scaleVal(pmt.amount);
            pmt.currency = newCurr;
            pmt.exchangeRate = 1;
          }
          if (prj.currency !== "USD" && prj.currency !== "EUR") {
            pmt.agreedEquivalent = pmt.amount;
          }
        });
      });
    }

    await persistState();
    updateLanguageUI();
    renderAll();
    if (navigator.onLine && appState.settings.autoSyncRates !== false) {
      fetchLiveMarketRates(false);
    }
    showToast(`${appState.settings.currency} ${tr('تم تحديث العملة الأساسية', 'Currency Updated', 'Moneda actualizada')}`);
  });

  document.getElementById("includeOnlineToggle").addEventListener("change", (e) => {
    appState.settings.includeOnline = e.target.checked;
    persistState();
    renderAll();
    showToast(appState.settings.includeOnline 
      ? tr('تم دمج أرباح العمل أونلاين بالسيولة', 'Online earnings merged into liquidity', 'Ganancias online integradas en la liquidez')
      : tr('تم فصل أرباح العمل أونلاين', 'Online earnings decoupled', 'Ganancias online desvinculadas')
    );
  });

  const persistRatesDebounced = debounce(async () => {
    await persistState();
  }, 220);

  const onRateChange = () => {
    appState.rates.usd = Math.max(0, parseFloat(document.getElementById("rateInputUsd").value) || 0);
    appState.rates.eur = Math.max(0, parseFloat(document.getElementById("rateInputEur").value) || 0);
    appState.rates.gold = Math.max(0, parseFloat(document.getElementById("rateInputGold").value) || 0);
    renderAll();
    persistRatesDebounced();
  };
  document.getElementById("rateInputUsd").addEventListener("input", onRateChange);
  document.getElementById("rateInputEur").addEventListener("input", onRateChange);
  document.getElementById("rateInputGold").addEventListener("input", onRateChange);

  // Live Rate Sync Buttons & Auto-Sync Toggle
  document.getElementById("btnSyncRatesNow")?.addEventListener("click", () => fetchLiveMarketRates(true));
  document.getElementById("btnQuickSyncHeader")?.addEventListener("click", () => fetchLiveMarketRates(true));
  document.getElementById("autoSyncRatesToggle")?.addEventListener("change", (e) => {
    appState.settings.autoSyncRates = e.target.checked;
    persistState();
    if (e.target.checked) fetchLiveMarketRates(true);
  });

  document.getElementById("btnSaveRole").addEventListener("click", () => {
    appState.settings.freelanceRole = document.getElementById("freelanceRoleInput").value.trim();
    persistState();
    showToast(tr('تم حفظ المسمى الوظيفي', 'Role title saved', 'Título profesional guardado'));
  });

  document.getElementById("btnAddIncomeCat").addEventListener("click", () => {
    const inp = document.getElementById("newIncomeCatInput");
    const val = inp.value.trim();
    if (val && !appState.freelanceCats.income.includes(val)) {
      appState.freelanceCats.income.push(val);
      inp.value = "";
      persistState();
      renderAll();
      showToast(tr('تمت إضافة التصنيف', 'Category added', 'Categoría agregada'));
    }
  });
  document.getElementById("btnAddExpenseCat").addEventListener("click", () => {
    const inp = document.getElementById("newExpenseCatInput");
    const val = inp.value.trim();
    if (val && !appState.freelanceCats.expense.includes(val)) {
      appState.freelanceCats.expense.push(val);
      inp.value = "";
      persistState();
      renderAll();
      showToast(tr('تمت إضافة التصنيف', 'Category added', 'Categoría agregada'));
    }
  });

  document.getElementById("channelFilterSelect").addEventListener("change", () => {
    paginationState.creatorTxPage = 1;
    renderAll();
  });

  const onIncomesSearch = debounce(() => {
    paginationState.incomesPage = 1;
    renderAll();
  }, 180);
  document.getElementById("searchIncomesInput")?.addEventListener("input", onIncomesSearch);

  const onObligationsSearch = debounce(() => {
    paginationState.obligationsPage = 1;
    renderAll();
  }, 180);
  document.getElementById("searchObligationsInput")?.addEventListener("input", onObligationsSearch);

  const onAssetsSearch = debounce(() => {
    paginationState.assetsPage = 1;
    renderAll();
  }, 180);
  document.getElementById("searchAssetsInput")?.addEventListener("input", onAssetsSearch);

  const onCreatorTxSearch = debounce(() => {
    paginationState.creatorTxPage = 1;
    renderAll();
  }, 180);
  document.getElementById("searchCreatorTxInput")?.addEventListener("input", onCreatorTxSearch);

  const onFreelanceTxSearch = debounce(() => {
    paginationState.freelanceTxPage = 1;
    renderAll();
  }, 180);
  document.getElementById("searchFreelanceTxInput")?.addEventListener("input", onFreelanceTxSearch);

  document.getElementById("btnAddPersonalIncomeCatDirect")?.addEventListener("click", () => {
    const inp = document.getElementById("newPersonalIncomeCatDirectInput");
    const val = inp?.value.trim();
    if (!appState.customPersonalCats) appState.customPersonalCats = { income: [], expense: [] };
    if (val && !appState.customPersonalCats.income.includes(val)) {
      appState.customPersonalCats.income.push(val);
      inp.value = "";
      persistState();
      renderAll();
      showToast(tr('تمت إضافة التصنيف الشخصي', 'Custom category added', 'Categoría personalizada agregada'));
    }
  });

  document.getElementById("btnAddPersonalExpenseCatDirect")?.addEventListener("click", () => {
    const inp = document.getElementById("newPersonalExpenseCatDirectInput");
    const val = inp?.value.trim();
    if (!appState.customPersonalCats) appState.customPersonalCats = { income: [], expense: [] };
    if (val && !appState.customPersonalCats.expense.includes(val)) {
      appState.customPersonalCats.expense.push(val);
      inp.value = "";
      persistState();
      renderAll();
      showToast(tr('تمت إضافة التصنيف الشخصي', 'Custom category added', 'Categoría personalizada agregada'));
    }
  });

  document.getElementById("cashflowPeriodSelect")?.addEventListener("change", (e) => {
    paginationState.selectedPeriod = e.target.value;
    paginationState.incomesPage = 1;
    paginationState.obligationsPage = 1;
    paginationState.creatorTxPage = 1;
    paginationState.freelanceTxPage = 1;
    renderAll();
  });

  // Modal Backdrop Click Dismissal
  document.querySelectorAll(".modal-backdrop").forEach(modal => {
    modal.addEventListener("click", (e) => {
      if (e.target === modal) {
        dismissDialogById(modal);
      }
    });
  });

  // Global Keyboard Navigation: Escape Dismissal, Focus Trap & Quick Shortcuts (N / 1-5)
  window.addEventListener("keydown", (e) => {
    const openDialogs = [...document.querySelectorAll('[role="dialog"]:not(.hidden)')];
    const topDialog = openDialogs[openDialogs.length - 1];

    if (e.key === "Escape" && topDialog) {
      e.preventDefault();
      dismissDialogById(topDialog);
      return;
    }

    if (e.key === "Tab" && topDialog) {
      const focusables = getFocusableElements(topDialog);
      if (focusables.length > 0) {
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
      return;
    }

    // Shortcuts only fire when no dialog is open and user isn't typing in a field
    if (topDialog || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (document.activeElement?.tagName || "").toLowerCase();
    if (["input", "textarea", "select"].includes(tag) || document.activeElement?.isContentEditable) return;

    if (e.code === "KeyN" || e.key === "n" || e.key === "N" || e.key === "ى") {
      e.preventDefault();
      openQuickLog();
    } else {
      const digitMap = {
        Digit1: 0, Numpad1: 0, "1": 0,
        Digit2: 1, Numpad2: 1, "2": 1,
        Digit3: 2, Numpad3: 2, "3": 2,
        Digit4: 3, Numpad4: 3, "4": 3,
        Digit5: 4, Numpad5: 4, "5": 4
      };
      const tabIdx = digitMap[e.code] ?? digitMap[e.key];
      if (tabIdx !== undefined) {
        const map = ["tab-overview", "tab-personal", "tab-assets", "tab-studio", "tab-settings"];
        if (map[tabIdx]) activateWorkspace(map[tabIdx]);
      }
    }
  });

  document.querySelectorAll(".close-modal").forEach(btn => {
    btn.addEventListener("click", () => {
      const modal = btn.closest('[role="dialog"]');
      if (modal) dismissDialogById(modal);
    });
  });

  // Delegated Passphrase / PIN Visibility Eye Toggles
  document.addEventListener("click", (e) => {
    const toggleBtn = e.target.closest("[data-toggle-password]");
    if (!toggleBtn) return;
    const targetId = toggleBtn.getAttribute("data-toggle-password");
    const inp = document.getElementById(targetId);
    if (!inp) return;
    const isPassword = inp.type === "password";
    inp.type = isPassword ? "text" : "password";
    const icon = toggleBtn.querySelector("i");
    if (icon) {
      icon.className = isPassword ? "fa-regular fa-eye-slash text-xs" : "fa-regular fa-eye text-xs";
    }
  });

  // Unified Delegated Action Dispatcher (No inline onclick string interpolation)
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.getAttribute("data-action");
    const id = btn.getAttribute("data-id");

    switch (action) {
      case "paginate":
        changePaginationPage(btn.getAttribute("data-target"), parseInt(btn.getAttribute("data-page"), 10));
        break;
      case "edit-personal":
        openEditPersonalTxModal(btn.getAttribute("data-tx-type"), id);
        break;
      case "delete-income":
        deletePersonalIncome(id);
        break;
      case "delete-obligation":
        deletePersonalObligation(id);
        break;
      case "edit-asset":
        openEditAssetModal(id);
        break;
      case "delete-asset":
        deleteAsset(id);
        break;
      case "edit-channel":
        openEditChannelModal(id);
        break;
      case "delete-channel":
        deleteChannel(id);
        break;
      case "mark-creator-paid":
        markCreatorTxPaid(id);
        break;
      case "edit-creator-tx":
        openEditCreatorTxModal(id);
        break;
      case "delete-creator-tx":
        deleteCreatorTx(id);
        break;
      case "mark-fl-paid":
        markFreelanceTxPaid(id);
        break;
      case "edit-fl-tx":
        openEditFreelanceTxModal(id);
        break;
      case "delete-fl-tx":
        deleteFreelanceTx(id);
        break;
      case "pay-debt":
        payDebtInstallment(id);
        break;
      case "edit-debt":
        openEditDebtModal(id);
        break;
      case "delete-debt":
        deleteDebt(id);
        break;
      case "edit-goal":
        openEditGoalModal(id);
        break;
      case "delete-goal":
        deleteGoal(id);
        break;
      case "add-project-pmt":
        openProjectPaymentModal(id);
        break;
      case "edit-project":
        openEditProjectModal(id);
        break;
      case "archive-project":
        toggleArchiveProject(id);
        break;
      case "delete-project":
        deleteFreelanceProject(id);
        break;
      case "delete-project-pmt":
        deleteProjectPayment(id, btn.getAttribute("data-pmt-id"));
        break;
      case "edit-cert":
        window.openEditCertModal?.(id);
        break;
      case "collect-cert-yield":
        window.collectCertificateYield?.(id);
        break;
      case "redeem-cert":
        window.openRedeemCertModal?.(id);
        break;
      case "delete-cert":
        window.deleteCertificate?.(id);
        break;
      case "invoice-project":
        if (typeof openFreelanceInvoiceModal === "function") openFreelanceInvoiceModal(id);
        break;
      case "edit-account":
        window.openAccountModal?.(id);
        break;
      case "delete-account":
        window.deleteWalletAccount?.(id);
        break;
      case "delete-transfer":
        window.deleteAccountTransfer?.(id);
        break;
      case "run-template":
        if (typeof executeQuickTemplate === "function") executeQuickTemplate(id);
        break;
      case "delete-template":
        window.deleteQuickTemplate?.(id);
        break;
      case "alert-sync-fx":
        closeAccessibleModal(document.getElementById("alertsModal"));
        fetchLiveMarketRates(true);
        break;
      case "ics-cert": {
        const crt = (appState.certificates || []).find(x => x.id === id);
        if (crt) {
          downloadCalendarEvent({
            uid: `cert-${crt.id}`,
            dateStr: crt.maturityDate,
            title: `${tr('موعد فك شهادة بنكية:', 'Certificate Maturity:', 'Vencimiento Certificado:')} ${crt.bankName}`,
            description: `${crt.name || crt.bankName} — ${crt.principal} ${crt.currency || appState.settings.currency}`
          });
        }
        break;
      }
      case "ics-debt": {
        const dbt = (appState.debts || []).find(x => x.id === id);
        if (dbt && dbt.dueDate) {
          const remAmt = Math.max(0, Number(dbt.totalAmount || 0) - Number(dbt.paidAmount || 0));
          downloadCalendarEvent({
            uid: `debt-${dbt.id}`,
            dateStr: dbt.dueDate,
            title: `${tr('استحقاق دين/قسط:', 'Debt / Installment Due:', 'Vencimiento Deuda:')} ${dbt.title}`,
            description: `${dbt.party || ''} — ${remAmt} ${appState.settings.currency}`
          });
        }
        break;
      }
      case "alert-log-salary":
        closeAccessibleModal(document.getElementById("alertsModal"));
        activateWorkspace("tab-personal");
        openTxModal("income", "salary");
        break;
      case "alert-ack-salary":
        appState.settings.lastSalaryAckMonth = getLocalTodayStr().slice(0, 7);
        persistState();
        renderAll();
        break;
    }
  });

  // Delegated Inline Asset Quantity / Price Updates
  document.addEventListener("change", (e) => {
    const qtyInput = e.target.closest("[data-inline-asset-qty]");
    if (qtyInput) {
      updateAssetQtyInline(qtyInput.getAttribute("data-inline-asset-qty"), qtyInput.value);
      return;
    }
    const priceInput = e.target.closest("[data-inline-asset-price]");
    if (priceInput) {
      updateAssetPriceInline(priceInput.getAttribute("data-inline-asset-price"), priceInput.value);
    }
  });

  // Delegated click handler for safe category removal without inline string escaping issues
  document.addEventListener("click", (e) => {
    const btn = e.target.closest(".btn-remove-fl-cat");
    if (!btn) return;
    const type = btn.getAttribute("data-cat-type");
    const idx = parseInt(btn.getAttribute("data-cat-idx"), 10);
    if (type && !isNaN(idx) && appState.freelanceCats[type] && appState.freelanceCats[type][idx]) {
      appState.freelanceCats[type].splice(idx, 1);
      persistState();
      renderAll();
      showToast(tr('تم حذف التصنيف', 'Category removed', 'Categoría eliminada'));
    }
  });

  document.addEventListener("click", (e) => {
    const btn = e.target.closest(".btn-remove-personal-cat");
    if (!btn) return;
    const type = btn.getAttribute("data-pcat-type");
    const idx = parseInt(btn.getAttribute("data-pcat-idx"), 10);
    if (type && !isNaN(idx) && appState.customPersonalCats?.[type]?.[idx]) {
      appState.customPersonalCats[type].splice(idx, 1);
      persistState();
      renderAll();
      showToast(tr('تم حذف التصنيف المخصص', 'Custom category removed', 'Categoría personalizada eliminada'));
    }
  });

  const txModal = document.getElementById("txModal");
  const txModalTitle = document.getElementById("txModalTitle");
  const txTypeInput = document.getElementById("txType");
  const txCatSelect = document.getElementById("txCategorySelect");

  function updateTxConversionPreview(useStoredRate = false) {
    const currSelect = document.getElementById("txCurrencySelect");
    const amtInput = document.getElementById("txAmountInput");
    const infoBox = document.getElementById("txConversionInfo");
    const convertedVal = document.getElementById("txConvertedVal");
    const rateInput = document.getElementById("txHistRateInput");
    if (!currSelect || !amtInput || !infoBox || !convertedVal) return;

    const curr = currSelect.value;
    const amt = parseFloat(amtInput.value);

    if (curr === "BASE" || curr === appState.settings.currency) {
      infoBox.classList.add("hidden");
      return;
    }

    const defaultRate = curr === "USD" ? (Number(appState.rates.usd) || 1) : (Number(appState.rates.eur) || 1);
    if (rateInput && !useStoredRate) {
      rateInput.value = String(defaultRate);
    }
    const activeRate = (rateInput && parseFloat(rateInput.value) > 0) ? parseFloat(rateInput.value) : defaultRate;
    const baseEq = !isNaN(amt) && amt > 0 ? (amt * activeRate) : 0;
    const dec = typeof getCurrencyDecimals === "function" ? getCurrencyDecimals(appState.settings.currency) : 2;
    convertedVal.textContent = !isNaN(amt) && amt > 0
      ? `≈ ${baseEq.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })} ${appState.settings.currency}`
      : `0 ${appState.settings.currency}`;
    infoBox.classList.remove("hidden");
  }

  document.getElementById("txAmountInput")?.addEventListener("input", () => updateTxConversionPreview(true));
  document.getElementById("txHistRateInput")?.addEventListener("input", () => updateTxConversionPreview(true));
  document.getElementById("txCurrencySelect")?.addEventListener("change", () => updateTxConversionPreview(false));

  function openTxModal(type, defaultCategory = null) {
    txTypeInput.value = type;
    document.getElementById("txEditId").value = "";
    const lang = appState.settings.lang;
    const isIncome = type === "income";

    txModalTitle.textContent = isIncome 
      ? (lang === 'ar' ? 'إضافة مصدر دخل مالي' : lang === 'es' ? 'Agregar Fuente de Ingreso' : 'Add Financial Income')
      : (lang === 'ar' ? 'إضافة التزام مالي شهري' : lang === 'es' ? 'Agregar Obligación Mensual' : 'Add Monthly Obligation');

    populatePersonalCats(type, defaultCategory);

    document.getElementById("txTitleInput").value = "";
    document.getElementById("txAmountInput").value = "";
    document.getElementById("txDateInput").value = getLocalTodayStr();
    const currSelect = document.getElementById("txCurrencySelect");
    if (currSelect) currSelect.value = "BASE";
    const rateInput = document.getElementById("txHistRateInput");
    if (rateInput) rateInput.value = "";
    document.getElementById("txConversionInfo")?.classList.add("hidden");
    document.getElementById("newPersonalCatBox")?.classList.add("hidden");
    populateAccountSelect("txAccountSelect");
    const tplWrap = document.getElementById("txSaveAsTemplateWrap");
    const tplChk = document.getElementById("txSaveAsTemplateCheck");
    if (tplWrap) tplWrap.classList.remove("hidden");
    if (tplChk) tplChk.checked = false;
    openAccessibleModal(txModal, document.getElementById("txTitleInput"));
  }

  function populatePersonalCats(type, selectedVal = null) {
    const lang = appState.settings.lang;
    const isIncome = type === "income";
    const catSource = isIncome ? categoriesMap.personal_income : categoriesMap.personal_expense;
    const customList = (appState.customPersonalCats && appState.customPersonalCats[type]) || [];

    txCatSelect.innerHTML = "";
    Object.keys(catSource).forEach(k => {
      const opt = new Option(catSource[k][lang] || catSource[k].en, k);
      txCatSelect.add(opt);
    });

    if (customList.length > 0) {
      const group = document.createElement("optgroup");
      group.label = lang === "ar" ? "تصنيفات مخصصة" : lang === "es" ? "Personalizadas" : "Custom Categories";
      customList.forEach(c => {
        const opt = new Option(c, c);
        group.appendChild(opt);
      });
      txCatSelect.appendChild(group);
    }

    if (selectedVal) {
      if (![...txCatSelect.options].some(o => o.value === selectedVal)) {
        txCatSelect.add(new Option(selectedVal, selectedVal));
      }
      txCatSelect.value = selectedVal;
    }
  }

  window.openEditPersonalTxModal = function(type, id) {
    const isIncome = type === "income";
    const list = isIncome ? appState.personalIncomes : appState.personalObligations;
    const item = list.find(i => i.id === id);
    if (!item) return;

    const lang = appState.settings.lang;
    txTypeInput.value = type;
    document.getElementById("txEditId").value = item.id;

    txModalTitle.textContent = isIncome 
      ? (lang === 'ar' ? 'تعديل مصدر الدخل' : lang === 'es' ? 'Editar Ingreso' : 'Edit Income')
      : (lang === 'ar' ? 'تعديل الالتزام المالي' : lang === 'es' ? 'Editar Obligación' : 'Edit Obligation');

    populatePersonalCats(type, item.category);

    document.getElementById("txTitleInput").value = item.title;
    const currSelect = document.getElementById("txCurrencySelect");
    const rateInput = document.getElementById("txHistRateInput");
    if ((item.currency === "USD" || item.currency === "EUR") && item.currency !== appState.settings.currency && item.foreignAmount) {
      if (currSelect) currSelect.value = item.currency;
      document.getElementById("txAmountInput").value = item.foreignAmount;
      if (rateInput) rateInput.value = String(item.exchangeRate || (item.currency === "USD" ? appState.rates.usd : appState.rates.eur) || 1);
      updateTxConversionPreview(true);
    } else {
      if (currSelect) currSelect.value = "BASE";
      document.getElementById("txAmountInput").value = item.amount;
      if (rateInput) rateInput.value = "";
      updateTxConversionPreview(false);
    }
    document.getElementById("txDateInput").value = item.date;
    document.getElementById("newPersonalCatBox")?.classList.add("hidden");
    populateAccountSelect("txAccountSelect", item.accountId);
    const tplWrap = document.getElementById("txSaveAsTemplateWrap");
    const tplChk = document.getElementById("txSaveAsTemplateCheck");
    if (tplWrap) tplWrap.classList.add("hidden");
    if (tplChk) tplChk.checked = false;
    openAccessibleModal(txModal, document.getElementById("txTitleInput"));
  };

  document.getElementById("btnToggleNewPersonalCat")?.addEventListener("click", () => {
    const box = document.getElementById("newPersonalCatBox");
    if (!box) return;
    box.classList.toggle("hidden");
    if (!box.classList.contains("hidden")) {
      document.getElementById("newPersonalCatInput")?.focus();
    }
  });

  document.getElementById("btnSavePersonalCat")?.addEventListener("click", () => {
    const inp = document.getElementById("newPersonalCatInput");
    const val = inp?.value.trim();
    const type = txTypeInput.value || "income";
    if (!appState.customPersonalCats) appState.customPersonalCats = { income: [], expense: [] };
    if (!appState.customPersonalCats[type]) appState.customPersonalCats[type] = [];

    if (val && !appState.customPersonalCats[type].includes(val)) {
      appState.customPersonalCats[type].push(val);
      persistState();
      populatePersonalCats(type, val);
      inp.value = "";
      document.getElementById("newPersonalCatBox")?.classList.add("hidden");
      showToast(tr('تمت إضافة التصنيف المخصص', 'Custom category added', 'Categoría personalizada agregada'));
    }
  });

  document.getElementById("btnOpenAddIncome").addEventListener("click", () => openTxModal("income"));
  document.getElementById("btnOpenAddExpense").addEventListener("click", () => openTxModal("expense"));

  document.getElementById("txForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const type = txTypeInput.value;
    const editId = document.getElementById("txEditId").value;
    const isIncome = type === "income";
    const title = document.getElementById("txTitleInput").value.trim();
    const rawAmount = parseFloat(document.getElementById("txAmountInput").value);
    const date = document.getElementById("txDateInput").value;
    const category = txCatSelect.value;
    const lang = appState.settings.lang;

    // Defensive input validation
    if (!title || isNaN(rawAmount) || rawAmount <= 0) {
      showToast(tr('يرجى إدخال وصف ومبلغ صحيح أكبر من الصفر', 'Please enter a valid title and amount greater than zero', 'Ingrese una descripción y un monto válidos mayores a cero'), 'error');
      return;
    }

    const currCode = document.getElementById("txCurrencySelect")?.value || "BASE";
    const baseCurr = appState.settings.currency;
    const rBase = (v) => (typeof roundCurrency === "function" ? roundCurrency(v, baseCurr) : Number(Number(v || 0).toFixed(2)));
    const histRateVal = parseFloat(document.getElementById("txHistRateInput")?.value);
    let finalBaseAmount = rBase(rawAmount);
    let currency = baseCurr;
    let foreignAmount = null;
    let exchangeRate = 1;

    if ((currCode === "USD" || currCode === "EUR") && baseCurr !== currCode) {
      currency = currCode;
      const liveDefault = currCode === "USD" ? (Number(appState.rates.usd) || 1) : (Number(appState.rates.eur) || 1);
      exchangeRate = (!isNaN(histRateVal) && histRateVal > 0) ? histRateVal : liveDefault;
      foreignAmount = rBase(rawAmount);
      finalBaseAmount = rBase(rawAmount * exchangeRate);
    }

    const accountId = document.getElementById("txAccountSelect")?.value || undefined;
    if (editId) {
      const list = isIncome ? appState.personalIncomes : appState.personalObligations;
      const item = list.find(i => i.id === editId);
      if (item) {
        item.title = title;
        item.amount = finalBaseAmount;
        item.date = date;
        item.category = category;
        item.currency = currency;
        item.foreignAmount = foreignAmount;
        item.exchangeRate = exchangeRate;
        item.accountId = accountId;
      }
      showToast(tr('تم تعديل المعاملة بنجاح', 'Transaction updated', 'Transacción actualizada con éxito'));
    } else {
      const item = {
        id: generateUniqueId(isIncome ? 'inc' : 'exp'),
        title,
        amount: finalBaseAmount,
        date,
        category,
        currency,
        foreignAmount,
        exchangeRate,
        accountId
      };
      if (isIncome) {
        appState.personalIncomes.unshift(item);
        paginationState.incomesPage = 1;
        if (category === "salary" && date) {
          appState.settings.lastSalaryAckMonth = date.slice(0, 7);
        }
      } else {
        appState.personalObligations.unshift(item);
        paginationState.obligationsPage = 1;
      }
      if (document.getElementById("txSaveAsTemplateCheck")?.checked) {
        if (!Array.isArray(appState.quickTemplates)) appState.quickTemplates = [];
        appState.quickTemplates.unshift({
          id: generateUniqueId("tpl"),
          kind: isIncome ? "income" : "expense",
          title,
          amount: rBase(rawAmount),
          category,
          currency: currCode === "USD" || currCode === "EUR" ? currCode : "BASE",
          accountId
        });
      }
      showToast(tr('تم تسجيل المعاملة بنجاح', 'Transaction saved', 'Transacción guardada con éxito'));
    }

    appState.personalIncomes.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    appState.personalObligations.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    await persistState();
    trackOperationAndRemind();
    closeAccessibleModal(txModal);
    renderAll();
  });

  const assetModal = document.getElementById("assetModal");
  const assetCatSelect = document.getElementById("assetCategorySelect");
  const assetUnitPriceInput = document.getElementById("assetUnitPriceInput");
  const goldKaratBox = document.getElementById("goldKaratBox");
  const assetGoldKaratSelect = document.getElementById("assetGoldKaratSelect");
  const assetPurchasePriceInput = document.getElementById("assetPurchasePriceInput");

  // Uses global getCalculatedGoldRate(karat)

  window.openEditAssetModal = function(id) {
    const ast = appState.assets.find(a => a.id === id);
    if (!ast) return;
    const lang = appState.settings.lang;
    const titleEl = document.getElementById("assetModalTitle");
    if (titleEl) titleEl.textContent = (i18n[lang] || i18n.en).modal_asset_edit || (lang === 'ar' ? 'تعديل الأصل' : 'Edit Asset');

    document.getElementById("assetEditId").value = ast.id;
    document.getElementById("assetNameInput").value = ast.name || "";
    assetCatSelect.value = ast.category || "usd";
    document.getElementById("assetQtyInput").value = ast.quantity;

    if (ast.category === "gold") {
      goldKaratBox?.classList.remove("hidden");
      if (assetGoldKaratSelect) assetGoldKaratSelect.value = ast.karat || "24k";
      assetUnitPriceInput.value = getCalculatedGoldRate(ast.karat || "24k");
    } else if (ast.category === "usd") {
      goldKaratBox?.classList.add("hidden");
      assetUnitPriceInput.value = appState.rates.usd;
    } else if (ast.category === "eur") {
      goldKaratBox?.classList.add("hidden");
      assetUnitPriceInput.value = appState.rates.eur;
    } else {
      goldKaratBox?.classList.add("hidden");
      assetUnitPriceInput.value = ast.unitPrice;
    }

    if (assetPurchasePriceInput) {
      assetPurchasePriceInput.value = (ast.purchasePrice !== undefined && ast.purchasePrice !== null) ? ast.purchasePrice : (ast.unitPrice || "");
    }
    const deductWrap = document.getElementById("assetDeductCashWrap");
    const deductCheck = document.getElementById("assetDeductCashCheck");
    if (deductWrap) deductWrap.classList.add("hidden");
    if (deductCheck) deductCheck.checked = false;

    openAccessibleModal(assetModal, document.getElementById("assetNameInput"));
  };

  document.getElementById("btnOpenAddAsset").addEventListener("click", () => {
    const lang = appState.settings.lang;
    const titleEl = document.getElementById("assetModalTitle");
    if (titleEl) titleEl.textContent = (i18n[lang] || i18n.en).modal_asset_title || (lang === 'ar' ? 'تسجيل أصل استثماري' : 'Register Asset');

    document.getElementById("assetEditId").value = "";
    document.getElementById("assetNameInput").value = "";
    document.getElementById("assetQtyInput").value = "";
    assetCatSelect.value = "usd";
    goldKaratBox?.classList.add("hidden");
    assetUnitPriceInput.value = appState.rates.usd;
    if (assetPurchasePriceInput) assetPurchasePriceInput.value = "";
    const deductWrap = document.getElementById("assetDeductCashWrap");
    const deductCheck = document.getElementById("assetDeductCashCheck");
    if (deductWrap) deductWrap.classList.remove("hidden");
    if (deductCheck) deductCheck.checked = false;
    populateAccountSelect("assetAccountSelect");
    openAccessibleModal(assetModal, document.getElementById("assetNameInput"));
  });

  assetCatSelect.addEventListener("change", (e) => {
    const val = e.target.value;
    if (val === "usd") {
      goldKaratBox?.classList.add("hidden");
      assetUnitPriceInput.value = appState.rates.usd;
    } else if (val === "eur") {
      goldKaratBox?.classList.add("hidden");
      assetUnitPriceInput.value = appState.rates.eur;
    } else if (val === "gold") {
      goldKaratBox?.classList.remove("hidden");
      const karat = assetGoldKaratSelect?.value || "21k";
      if (assetGoldKaratSelect) assetGoldKaratSelect.value = karat;
      assetUnitPriceInput.value = getCalculatedGoldRate(karat);
    } else {
      goldKaratBox?.classList.add("hidden");
      assetUnitPriceInput.value = "";
    }
  });

  assetGoldKaratSelect?.addEventListener("change", (e) => {
    assetUnitPriceInput.value = getCalculatedGoldRate(e.target.value);
  });

  document.getElementById("assetForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const editId = document.getElementById("assetEditId").value;
    const name = document.getElementById("assetNameInput").value.trim();
    const category = assetCatSelect.value;
    const quantity = parseFloat(document.getElementById("assetQtyInput").value);
    const unitPrice = parseFloat(assetUnitPriceInput.value);
    const karat = category === "gold" ? (assetGoldKaratSelect?.value || "24k") : undefined;
    const rawPurchasePrice = parseFloat(assetPurchasePriceInput?.value);
    const purchasePrice = (!isNaN(rawPurchasePrice) && rawPurchasePrice >= 0) ? rawPurchasePrice : unitPrice;
    const lang = appState.settings.lang;

    // Defensive validation
    if (!name || isNaN(quantity) || quantity <= 0 || isNaN(unitPrice) || unitPrice < 0) {
      showToast(tr('يرجى إدخال اسم الأصل وكمية وسعر صحيحين (الكمية أكبر من الصفر)', 'Please enter valid asset details (quantity must be > 0)', 'Ingrese detalles válidos del activo (la cantidad debe ser > 0)'), 'error');
      return;
    }

    if (editId) {
      const ast = appState.assets.find(a => a.id === editId);
      if (ast) {
        ast.name = name;
        ast.category = category;
        ast.quantity = quantity;
        ast.unitPrice = unitPrice;
        ast.karat = karat;
        ast.purchasePrice = purchasePrice;
      }
      showToast((i18n[lang] || i18n.en).asset_updated || tr('تم تعديل الأصل بنجاح', 'Asset updated', 'Activo actualizado con éxito'));
    } else {
      const item = {
        id: generateUniqueId('ast'),
        name,
        category,
        quantity,
        unitPrice,
        karat,
        purchasePrice
      };
      appState.assets.push(item);
      paginationState.assetsPage = 1;
      const shouldDeductCash = Boolean(document.getElementById("assetDeductCashCheck")?.checked);
      const totalCostVal = typeof roundCurrency === "function"
        ? roundCurrency(quantity * purchasePrice, appState.settings.currency)
        : Number((quantity * purchasePrice).toFixed(2));
      if (shouldDeductCash && totalCostVal > 0) {
        appState.personalObligations.unshift({
          id: generateUniqueId('exp'),
          title: `${tr('شراء أصل:', 'Asset Purchase:', 'Compra Activo:')} ${name}`,
          amount: totalCostVal,
          date: getLocalTodayStr(),
          category: "other",
          currency: appState.settings.currency,
          foreignAmount: null,
          exchangeRate: 1,
          accountId: document.getElementById("assetAccountSelect")?.value || undefined,
          entryKind: "capital_transfer"
        });
      }
      showToast(tr('تم تسجيل الأصل وحساب صافي الثروة والعائد', 'Asset added & Net Worth recalculated', 'Activo registrado y patrimonio recalculado'));
    }

    await persistState();
    trackOperationAndRemind();
    closeAccessibleModal(assetModal);
    renderAll();
  });

  const channelModal = document.getElementById("channelModal");
  
  window.openEditChannelModal = function(id) {
    const chn = appState.channels.find(c => c.id === id);
    if (!chn) return;
    const lang = appState.settings.lang;
    const titleEl = document.getElementById("channelModalTitle");
    if (titleEl) titleEl.textContent = (i18n[lang] || i18n.en).modal_channel_edit || (lang === 'ar' ? 'تعديل بيانات القناة' : 'Edit Channel');

    document.getElementById("channelEditId").value = chn.id;
    document.getElementById("channelPlatformSelect").value = chn.platform;
    document.getElementById("channelNameInput").value = chn.name;
    openAccessibleModal(channelModal, document.getElementById("channelNameInput"));
  };

  document.getElementById("btnOpenAddChannel").addEventListener("click", () => {
    const lang = appState.settings.lang;
    const titleEl = document.getElementById("channelModalTitle");
    if (titleEl) titleEl.textContent = (i18n[lang] || i18n.en).modal_channel_title || 'Add Creator Channel';

    document.getElementById("channelEditId").value = "";
    document.getElementById("channelNameInput").value = "";
    document.getElementById("channelPlatformSelect").value = "youtube";
    openAccessibleModal(channelModal, document.getElementById("channelNameInput"));
  });

  document.getElementById("channelForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const editId = document.getElementById("channelEditId").value;
    const platform = document.getElementById("channelPlatformSelect").value;
    const name = document.getElementById("channelNameInput").value.trim();
    const lang = appState.settings.lang;
    if (!name) {
      showToast((i18n[lang] || i18n.en).err_fill_required_fields || tr('يرجى إدخال اسم القناة', 'Please enter channel name', 'Ingrese el nombre del canal'), 'error');
      return;
    }

    if (editId) {
      const chn = appState.channels.find(c => c.id === editId);
      if (chn) {
        chn.platform = platform;
        chn.name = name;
      }
      showToast((i18n[lang] || i18n.en).channel_updated || tr('تم تعديل بيانات القناة بنجاح', 'Channel updated', 'Canal actualizado con éxito'));
    } else {
      const chn = {
        id: generateUniqueId('chn'),
        platform,
        name
      };
      appState.channels.push(chn);
      showToast(tr('تم إنشاء القناة', 'Channel created', 'Canal creado con éxito'));
    }

    await persistState();
    trackOperationAndRemind();
    closeAccessibleModal(channelModal);
    renderAll();
  });

  const creatorTxModal = document.getElementById("creatorTxModal");
  const creatorFlowSelect = document.getElementById("creatorTxFlowSelect");
  const creatorCatSelect = document.getElementById("creatorTxCatSelect");

  function updateCreatorTxConversionPreview(useStoredRate = false) {
    const currSelect = document.getElementById("creatorTxCurrencySelect");
    const amtInput = document.getElementById("creatorTxAmountInput");
    const infoBox = document.getElementById("creatorConversionInfo");
    const convertedVal = document.getElementById("creatorConvertedVal");
    const rateInput = document.getElementById("creatorTxHistRateInput");
    if (!currSelect || !amtInput || !infoBox || !convertedVal) return;

    const curr = currSelect.value;
    const amt = parseFloat(amtInput.value);

    if (curr === "BASE" || curr === appState.settings.currency) {
      infoBox.classList.add("hidden");
      return;
    }

    const defaultRate = curr === "USD" ? (Number(appState.rates.usd) || 1) : (Number(appState.rates.eur) || 1);
    if (rateInput && !useStoredRate) {
      rateInput.value = String(defaultRate);
    }
    const activeRate = (rateInput && parseFloat(rateInput.value) > 0) ? parseFloat(rateInput.value) : defaultRate;
    const baseEq = !isNaN(amt) && amt > 0 ? (amt * activeRate) : 0;
    const dec = typeof getCurrencyDecimals === "function" ? getCurrencyDecimals(appState.settings.currency) : 2;
    convertedVal.textContent = !isNaN(amt) && amt > 0
      ? `≈ ${baseEq.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })} ${appState.settings.currency}`
      : `0 ${appState.settings.currency}`;
    infoBox.classList.remove("hidden");
  }

  document.getElementById("creatorTxAmountInput")?.addEventListener("input", () => updateCreatorTxConversionPreview(true));
  document.getElementById("creatorTxHistRateInput")?.addEventListener("input", () => updateCreatorTxConversionPreview(true));
  document.getElementById("creatorTxCurrencySelect")?.addEventListener("change", () => updateCreatorTxConversionPreview(false));

  function populateCreatorCats() {
    const flow = creatorFlowSelect.value;
    const lang = appState.settings.lang;
    const source = flow === "revenue" ? categoriesMap.creator_revenue : categoriesMap.creator_expense;
    creatorCatSelect.innerHTML = Object.keys(source).map(k => `
      <option value="${k}">${source[k][lang] || source[k].en}</option>
    `).join("");
  }

  window.openEditCreatorTxModal = function(id) {
    const tx = appState.creatorTransactions.find(t => t.id === id);
    if (!tx) return;
    const lang = appState.settings.lang;
    const titleEl = document.getElementById("creatorTxModalTitle");
    if (titleEl) titleEl.textContent = (i18n[lang] || i18n.en).modal_creator_tx_edit || tr('تعديل معاملة القناة', 'Edit Channel Transaction', 'Editar Transacción de Canal');

    document.getElementById("creatorTxEditId").value = tx.id;
    document.getElementById("creatorTxChannelSelect").value = tx.channelId;
    creatorFlowSelect.value = tx.flow;
    populateCreatorCats();
    creatorCatSelect.value = tx.category;
    const cStatEl = document.getElementById("creatorTxStatusSelect");
    if (cStatEl) cStatEl.value = tx.status || "paid";
    document.getElementById("creatorTxTitleInput").value = tx.title;
    const currSelect = document.getElementById("creatorTxCurrencySelect");
    const rateInput = document.getElementById("creatorTxHistRateInput");
    if ((tx.currency === "USD" || tx.currency === "EUR") && tx.currency !== appState.settings.currency && tx.foreignAmount) {
      if (currSelect) currSelect.value = tx.currency;
      document.getElementById("creatorTxAmountInput").value = tx.foreignAmount;
      if (rateInput) rateInput.value = String(tx.exchangeRate || (tx.currency === "USD" ? appState.rates.usd : appState.rates.eur) || 1);
      updateCreatorTxConversionPreview(true);
    } else {
      if (currSelect) currSelect.value = "BASE";
      document.getElementById("creatorTxAmountInput").value = tx.amount;
      if (rateInput) rateInput.value = "";
      updateCreatorTxConversionPreview(false);
    }
    document.getElementById("creatorTxDateInput").value = tx.date;
    populateAccountSelect("creatorTxAccountSelect", tx.accountId);
    openAccessibleModal(creatorTxModal, document.getElementById("creatorTxTitleInput"));
  };

  document.getElementById("btnOpenAddCreatorTx").addEventListener("click", () => {
    if (appState.channels.length === 0) {
      showToast(tr('يرجى إنشاء قناة أولاً', 'Please add a channel first', 'Agregue un canal primero'), 'error');
      return;
    }
    const lang = appState.settings.lang;
    const titleEl = document.getElementById("creatorTxModalTitle");
    if (titleEl) titleEl.textContent = (i18n[lang] || i18n.en).modal_creator_tx_title || 'Log Channel Transaction';

    document.getElementById("creatorTxEditId").value = "";
    document.getElementById("creatorTxFlowSelect").value = "revenue";
    const cStatEl = document.getElementById("creatorTxStatusSelect");
    if (cStatEl) cStatEl.value = "paid";
    populateCreatorCats();
    document.getElementById("creatorTxTitleInput").value = "";
    document.getElementById("creatorTxAmountInput").value = "";
    const currSelect = document.getElementById("creatorTxCurrencySelect");
    if (currSelect) currSelect.value = "BASE";
    document.getElementById("creatorConversionInfo")?.classList.add("hidden");
    document.getElementById("creatorTxDateInput").value = getLocalTodayStr();
    populateAccountSelect("creatorTxAccountSelect");
    openAccessibleModal(creatorTxModal, document.getElementById("creatorTxTitleInput"));
  });

  creatorFlowSelect.addEventListener("change", populateCreatorCats);

  document.getElementById("creatorTxForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const editId = document.getElementById("creatorTxEditId").value;
    const channelId = document.getElementById("creatorTxChannelSelect").value;
    const flow = creatorFlowSelect.value;
    const status = document.getElementById("creatorTxStatusSelect")?.value === "pending" ? "pending" : "paid";
    const category = creatorCatSelect.value;
    const title = document.getElementById("creatorTxTitleInput").value.trim();
    const rawAmount = parseFloat(document.getElementById("creatorTxAmountInput").value);
    const date = document.getElementById("creatorTxDateInput").value;
    const lang = appState.settings.lang;

    // Defensive input validation
    if (!title || isNaN(rawAmount) || rawAmount <= 0) {
      showToast(tr('يرجى إدخال وصف ومبلغ صحيح أكبر من الصفر', 'Please enter a valid title and amount greater than zero', 'Ingrese una descripción y un monto válidos mayores a cero'), 'error');
      return;
    }

    const currCode = document.getElementById("creatorTxCurrencySelect")?.value || "BASE";
    const baseCurr = appState.settings.currency;
    const rBase = (v) => (typeof roundCurrency === "function" ? roundCurrency(v, baseCurr) : Number(Number(v || 0).toFixed(2)));
    const histRateVal = parseFloat(document.getElementById("creatorTxHistRateInput")?.value);
    let finalBaseAmount = rBase(rawAmount);
    let currency = baseCurr;
    let foreignAmount = null;
    let exchangeRate = 1;

    if ((currCode === "USD" || currCode === "EUR") && baseCurr !== currCode) {
      currency = currCode;
      const liveDefault = currCode === "USD" ? (Number(appState.rates.usd) || 1) : (Number(appState.rates.eur) || 1);
      exchangeRate = (!isNaN(histRateVal) && histRateVal > 0) ? histRateVal : liveDefault;
      foreignAmount = rBase(rawAmount);
      finalBaseAmount = rBase(rawAmount * exchangeRate);
    }

    const accountId = document.getElementById("creatorTxAccountSelect")?.value || undefined;
    if (editId) {
      const tx = appState.creatorTransactions.find(t => t.id === editId);
      if (tx) {
        tx.channelId = channelId;
        tx.flow = flow;
        tx.status = status;
        tx.category = category;
        tx.title = title;
        tx.amount = finalBaseAmount;
        tx.date = date;
        tx.currency = currency;
        tx.foreignAmount = foreignAmount;
        tx.exchangeRate = exchangeRate;
        tx.accountId = accountId;
      }
      showToast((i18n[lang] || i18n.en).creator_tx_updated || tr('تم تعديل المعاملة بنجاح', 'Transaction updated', 'Transacción actualizada con éxito'));
    } else {
      const tx = {
        id: generateUniqueId('ctx'),
        channelId,
        flow,
        status,
        category,
        title,
        amount: finalBaseAmount,
        date,
        currency,
        foreignAmount,
        exchangeRate,
        accountId
      };
      appState.creatorTransactions.unshift(tx);
      paginationState.creatorTxPage = 1;
      showToast(tr('تم تسجيل المعاملة بالقناة', 'Channel entry saved', 'Transacción registrada en el canal'));
    }

    appState.creatorTransactions.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    await persistState();
    trackOperationAndRemind();
    closeAccessibleModal(creatorTxModal);
    renderAll();
  });

  const flTxModal = document.getElementById("freelanceTxModal");
  const flFlowSelect = document.getElementById("flTxFlowSelect");
  const flCatSelect = document.getElementById("flTxCategorySelect");

  function updateFlTxConversionPreview(useStoredRate = false) {
    const currSelect = document.getElementById("flTxCurrencySelect");
    const amtInput = document.getElementById("flTxAmountInput");
    const infoBox = document.getElementById("flConversionInfo");
    const convertedVal = document.getElementById("flConvertedVal");
    const rateInput = document.getElementById("flTxHistRateInput");
    if (!currSelect || !amtInput || !infoBox || !convertedVal) return;

    const curr = currSelect.value;
    const amt = parseFloat(amtInput.value);

    if (curr === "BASE" || curr === appState.settings.currency) {
      infoBox.classList.add("hidden");
      return;
    }

    const defaultRate = curr === "USD" ? (Number(appState.rates.usd) || 1) : (Number(appState.rates.eur) || 1);
    if (rateInput && !useStoredRate) {
      rateInput.value = String(defaultRate);
    }
    const activeRate = (rateInput && parseFloat(rateInput.value) > 0) ? parseFloat(rateInput.value) : defaultRate;
    const baseEq = !isNaN(amt) && amt > 0 ? (amt * activeRate) : 0;
    const dec = typeof getCurrencyDecimals === "function" ? getCurrencyDecimals(appState.settings.currency) : 2;
    convertedVal.textContent = !isNaN(amt) && amt > 0
      ? `≈ ${baseEq.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })} ${appState.settings.currency}`
      : `0 ${appState.settings.currency}`;
    infoBox.classList.remove("hidden");
  }

  document.getElementById("flTxAmountInput")?.addEventListener("input", () => updateFlTxConversionPreview(true));
  document.getElementById("flTxHistRateInput")?.addEventListener("input", () => updateFlTxConversionPreview(true));
  document.getElementById("flTxCurrencySelect")?.addEventListener("change", () => updateFlTxConversionPreview(false));

  function populateFreelanceCats(selectedVal = null) {
    const flow = flFlowSelect.value;
    const list = (flow === "income" ? appState.freelanceCats.income : appState.freelanceCats.expense) || [];
    const fallbackLabel = tr('عام', 'General', 'General');
    const effectiveList = list.length > 0 ? list : [fallbackLabel];
    flCatSelect.innerHTML = "";
    effectiveList.forEach(c => {
      flCatSelect.add(new Option(c, c));
    });
    if (selectedVal) {
      if (![...flCatSelect.options].some(o => o.value === selectedVal)) {
        flCatSelect.add(new Option(selectedVal, selectedVal));
      }
      flCatSelect.value = selectedVal;
    }
  }

  window.openEditFreelanceTxModal = function(id) {
    const tx = appState.freelanceTransactions.find(t => t.id === id);
    if (!tx) return;
    const lang = appState.settings.lang;
    const titleEl = document.getElementById("flTxModalTitle");
    if (titleEl) titleEl.textContent = (i18n[lang] || i18n.en).modal_fl_tx_edit || tr('تعديل معاملة العمل الحر', 'Edit Freelance Transaction', 'Editar entrada de freelance');

    document.getElementById("flTxEditId").value = tx.id;
    flFlowSelect.value = tx.flow || "income";
    const flStatEl = document.getElementById("flTxStatusSelect");
    if (flStatEl) flStatEl.value = tx.status || "paid";
    populateFreelanceCats(tx.category);
    document.getElementById("flTxTitleInput").value = tx.title || "";
    const currSelect = document.getElementById("flTxCurrencySelect");
    const rateInput = document.getElementById("flTxHistRateInput");
    if ((tx.currency === "USD" || tx.currency === "EUR") && tx.currency !== appState.settings.currency && tx.foreignAmount) {
      if (currSelect) currSelect.value = tx.currency;
      document.getElementById("flTxAmountInput").value = tx.foreignAmount;
      if (rateInput) rateInput.value = String(tx.exchangeRate || (tx.currency === "USD" ? appState.rates.usd : appState.rates.eur) || 1);
      updateFlTxConversionPreview(true);
    } else {
      if (currSelect) currSelect.value = "BASE";
      document.getElementById("flTxAmountInput").value = tx.amount;
      if (rateInput) rateInput.value = "";
      updateFlTxConversionPreview(false);
    }
    document.getElementById("flTxDateInput").value = tx.date;
    populateAccountSelect("flTxAccountSelect", tx.accountId);
    openAccessibleModal(flTxModal, document.getElementById("flTxTitleInput"));
  };

  document.getElementById("btnOpenAddFreelanceTx").addEventListener("click", () => {
    const lang = appState.settings.lang;
    const titleEl = document.getElementById("flTxModalTitle");
    if (titleEl) titleEl.textContent = (i18n[lang] || i18n.en).modal_fl_tx_title || (lang === 'ar' ? 'تسجيل معاملة عمل حر' : 'Log Freelance Transaction');

    document.getElementById("flTxEditId").value = "";
    flFlowSelect.value = "income";
    const flStatEl = document.getElementById("flTxStatusSelect");
    if (flStatEl) flStatEl.value = "paid";
    populateFreelanceCats();
    document.getElementById("flTxTitleInput").value = "";
    document.getElementById("flTxAmountInput").value = "";
    const currSelect = document.getElementById("flTxCurrencySelect");
    if (currSelect) currSelect.value = "BASE";
    document.getElementById("flConversionInfo")?.classList.add("hidden");
    document.getElementById("flTxDateInput").value = getLocalTodayStr();
    populateAccountSelect("flTxAccountSelect");
    openAccessibleModal(flTxModal, document.getElementById("flTxTitleInput"));
  });

  flFlowSelect.addEventListener("change", () => populateFreelanceCats());

  document.getElementById("freelanceTxForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const editId = document.getElementById("flTxEditId").value;
    const flow = flFlowSelect.value;
    const status = document.getElementById("flTxStatusSelect")?.value === "pending" ? "pending" : "paid";
    const category = flCatSelect.value || tr("عام", "General", "General");
    const title = document.getElementById("flTxTitleInput").value.trim();
    const rawAmount = parseFloat(document.getElementById("flTxAmountInput").value);
    const date = document.getElementById("flTxDateInput").value;
    const lang = appState.settings.lang;

    // Defensive input validation
    if (!title || isNaN(rawAmount) || rawAmount <= 0) {
      showToast(tr('يرجى إدخال وصف ومبلغ صحيح أكبر من الصفر', 'Please enter a valid title and amount greater than zero', 'Ingrese una descripción y un monto válidos mayores a cero'), 'error');
      return;
    }

    const currCode = document.getElementById("flTxCurrencySelect")?.value || "BASE";
    const baseCurr = appState.settings.currency;
    const rBase = (v) => (typeof roundCurrency === "function" ? roundCurrency(v, baseCurr) : Number(Number(v || 0).toFixed(2)));
    const histRateVal = parseFloat(document.getElementById("flTxHistRateInput")?.value);
    let finalBaseAmount = rBase(rawAmount);
    let currency = baseCurr;
    let foreignAmount = null;
    let exchangeRate = 1;

    if ((currCode === "USD" || currCode === "EUR") && baseCurr !== currCode) {
      currency = currCode;
      const liveDefault = currCode === "USD" ? (Number(appState.rates.usd) || 1) : (Number(appState.rates.eur) || 1);
      exchangeRate = (!isNaN(histRateVal) && histRateVal > 0) ? histRateVal : liveDefault;
      foreignAmount = rBase(rawAmount);
      finalBaseAmount = rBase(rawAmount * exchangeRate);
    }

    const accountId = document.getElementById("flTxAccountSelect")?.value || undefined;
    if (editId) {
      const tx = appState.freelanceTransactions.find(t => t.id === editId);
      if (tx) {
        tx.flow = flow;
        tx.status = status;
        tx.category = category;
        tx.title = title;
        tx.amount = finalBaseAmount;
        tx.date = date;
        tx.currency = currency;
        tx.foreignAmount = foreignAmount;
        tx.exchangeRate = exchangeRate;
        tx.accountId = accountId;
      }
      showToast((i18n[lang] || i18n.en).fl_tx_updated || tr('تم تعديل معاملة العمل الحر بنجاح', 'Freelance transaction updated', 'Transacción freelance actualizada con éxito'));
    } else {
      const tx = {
        id: generateUniqueId('flx'),
        flow,
        status,
        category,
        title,
        amount: finalBaseAmount,
        date,
        currency,
        foreignAmount,
        exchangeRate,
        accountId
      };
      appState.freelanceTransactions.unshift(tx);
      paginationState.freelanceTxPage = 1;
      showToast(tr('تم تسجيل عملية العمل الحر', 'Freelance entry saved', 'Entrada de freelance guardada'));
    }

    appState.freelanceTransactions.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    await persistState();
    trackOperationAndRemind();
    closeAccessibleModal(flTxModal);
    renderAll();
  });

  // Monthly Budget Cap Handlers
  const budgetModal = document.getElementById("budgetModal");
  document.getElementById("btnSetBudget")?.addEventListener("click", () => {
    const budget = appState.monthlyBudget || { enabled: false, amount: 0 };
    document.getElementById("budgetLimitInput").value = budget.amount > 0 ? budget.amount : "";
    document.getElementById("budgetEnabledToggle").checked = budget.enabled !== false;
    openAccessibleModal(budgetModal, document.getElementById("budgetLimitInput"));
  });

  document.getElementById("budgetForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const limit = parseFloat(document.getElementById("budgetLimitInput").value) || 0;
    const enabled = document.getElementById("budgetEnabledToggle").checked;
    appState.monthlyBudget = {
      enabled: enabled && limit > 0,
      amount: limit
    };
    await persistState();
    closeAccessibleModal(budgetModal);
    renderAll();
    showToast(tr('تم تحديث سقف الميزانية الشهرية', 'Monthly budget updated', 'Presupuesto mensual actualizado'));
  });

  // Quick Recurring Obligations Clone Handler
  document.getElementById("btnCloneRecurring")?.addEventListener("click", async () => {
    const lang = appState.settings.lang;
    const currentPeriod = paginationState.selectedPeriod === "all"
      ? getLocalTodayStr().slice(0, 7)
      : paginationState.selectedPeriod;

    // Find all distinct months available in personalObligations
    const availableMonths = Array.from(new Set(
      appState.personalObligations
        .map(o => (o.date ? o.date.slice(0, 7) : ""))
        .filter(m => m && m.length === 7)
    )).sort().reverse();

    // Prefer the most recent month strictly before the selected month
    let sourceMonth = availableMonths.find(m => m < currentPeriod);
    if (!sourceMonth && availableMonths.length > 0) {
      sourceMonth = availableMonths.find(m => m !== currentPeriod) || availableMonths[0];
    }

    if (!sourceMonth) {
      showToast(tr('لا توجد التزامات مسجلة في أشهر سابقة لنسخها', 'No previous monthly obligations found to clone', 'No se encontraron obligaciones mensuales previas para clonar'), 'info');
      return;
    }

    const existingInTarget = appState.personalObligations.filter(o => o.date && o.date.startsWith(currentPeriod));
    const prevItems = appState.personalObligations
      .filter(o => o.date && o.date.startsWith(sourceMonth))
      .filter(item => !existingInTarget.some(ex => ex.title === item.title && ex.category === item.category && Number(ex.amount) === Number(item.amount)));

    if (prevItems.length === 0) {
      showToast(tr('كافة التزامات الشهر السابق منسوخة بالفعل في هذا الشهر', 'All recurring obligations are already cloned into this month', 'Todas las obligaciones recurrentes ya están clonadas en este mes'), 'info');
      return;
    }

    const titleMsg = tr('استنساخ الالتزامات الشهرية', 'Clone Monthly Obligations', 'Clonar Obligaciones Mensuales');
    const textMsg = tr(
      `هل تريد استنساخ ${prevItems.length} التزام من شهر (${sourceMonth}) إلى شهر (${currentPeriod})؟`,
      `Clone ${prevItems.length} recurring obligations from (${sourceMonth}) into (${currentPeriod})?`,
      `¿Desea clonar ${prevItems.length} obligaciones recurrentes de (${sourceMonth}) a (${currentPeriod})?`
    );

    const ok = await requestConfirmation(titleMsg, textMsg);
    if (!ok) return;

    const [targetYear, targetMonth] = currentPeriod.split("-").map(Number);
    const maxDayInMonth = new Date(targetYear, targetMonth, 0).getDate();

    let clonedCount = 0;
    prevItems.forEach(item => {
      const rawDay = parseInt(item.date ? item.date.slice(8, 10) : "1", 10) || 1;
      const clampedDay = String(Math.min(Math.max(1, rawDay), maxDayInMonth)).padStart(2, "0");
      const newTx = {
        id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title: item.title,
        amount: item.amount,
        category: item.category,
        date: `${currentPeriod}-${clampedDay}`,
        currency: item.currency || appState.settings.currency,
        foreignAmount: item.foreignAmount || null,
        exchangeRate: item.exchangeRate || 1
      };
      appState.personalObligations.unshift(newTx);
      clonedCount++;
    });

    appState.personalObligations.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    paginationState.obligationsPage = 1;
    await persistState();
    trackOperationAndRemind();
    renderAll();
    showToast(tr(`تم استنساخ ${clonedCount} التزام بنجاح إلى شهر ${currentPeriod}`, `Cloned ${clonedCount} obligations to ${currentPeriod}`, `Se clonaron ${clonedCount} compromisos con éxito a ${currentPeriod}`));
  });

  document.getElementById("btnExportJson").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(appState, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `PureTech_Wallet_Backup_${getLocalTodayStr()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(tr('تم تحميل ملف النسخة الاحتياطية بنجاح', 'Backup JSON exported successfully', 'Copia de seguridad JSON descargada con éxito'));
  });

  document.getElementById("importJsonInput").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const parsed = JSON.parse(event.target.result);
        if (parsed && typeof parsed === "object" && (parsed.settings || parsed.personalIncomes)) {
          const dict = i18n[appState.settings.lang || "ar"] || i18n.en;
          const ok = await requestConfirmation(
            dict.confirm_restore_title || tr('تأكيد استعادة النسخة', 'Confirm Backup Restore', 'Confirmar Restauración'),
            dict.confirm_restore_msg || tr('سيتم استبدال البيانات الحالية بهذه النسخة الاحتياطية. هل تود المتابعة؟', 'Restore will replace current records. Continue?', 'Se reemplazarán los registros actuales. ¿Continuar?')
          );
          if (!ok) return;
          appState = typeof mergeWithDefaultState === "function" ? mergeWithDefaultState(parsed) : parsed;
          if (typeof ensureHashedPinState === "function") {
            appState = await ensureHashedPinState(appState);
          }
          await persistState();
          updateLanguageUI();
          renderAll();
          checkPinSecurityOnStartup();
          showToast(tr('تمت استعادة البيانات وتنقيتها بنجاح', 'Database restored and sanitized successfully', 'Base de datos restaurada y saneada con éxito'));
        } else {
          showToast(tr('تنسيق ملف JSON غير صالح لمحفظة بيور تك', 'Invalid PureTech Wallet JSON format', 'Formato JSON de PureTech Wallet no válido'), "error");
        }
      } catch (err) {
        showToast(tr('تعذر قراءة ملف JSON — تأكد من سلامة الملف', 'Failed to parse JSON file', 'Error al leer el archivo JSON'), "error");
      } finally {
        e.target.value = "";
      }
    };
    reader.readAsText(file);
  });

  document.getElementById("btnExportCsv").addEventListener("click", () => {
    // تعقيم الحقول لمنع ثغرة حقن صيغ الإكسيل (CSV Formula Injection بما فيها المسبوقة بمسافات)
    function sanitizeCsvCell(value) {
      if (value === null || value === undefined) return '""';
      let str = String(value);
      if (/^[\s\u00A0]*[=\+\-@\t\r]/.test(str)) {
        str = "'" + str;
      }
      return `"${str.replace(/"/g, '""')}"`;
    }

    let csvContent = "\uFEFF";
    csvContent += "Type,Category,Description/Name,BaseAmount,Date/Quantity,BaseCurrency,ForeignAmount,ForeignCurrency\n";

    sortByDateDesc(appState.personalIncomes).forEach(i => {
      const fAmt = (i.currency && i.currency !== appState.settings.currency && i.foreignAmount) ? i.foreignAmount : "";
      const fCurr = (i.currency && i.currency !== appState.settings.currency) ? i.currency : "";
      csvContent += `${sanitizeCsvCell("Personal Income")},${sanitizeCsvCell(i.category)},${sanitizeCsvCell(i.title)},${sanitizeCsvCell(i.amount)},${sanitizeCsvCell(i.date)},${sanitizeCsvCell(appState.settings.currency)},${sanitizeCsvCell(fAmt)},${sanitizeCsvCell(fCurr)}\n`;
    });
    sortByDateDesc(appState.personalObligations).forEach(o => {
      const fAmt = (o.currency && o.currency !== appState.settings.currency && o.foreignAmount) ? -Number(o.foreignAmount) : "";
      const fCurr = (o.currency && o.currency !== appState.settings.currency) ? o.currency : "";
      csvContent += `${sanitizeCsvCell("Personal Obligation")},${sanitizeCsvCell(o.category)},${sanitizeCsvCell(o.title)},${sanitizeCsvCell(-Number(o.amount || 0))},${sanitizeCsvCell(o.date)},${sanitizeCsvCell(appState.settings.currency)},${sanitizeCsvCell(fAmt)},${sanitizeCsvCell(fCurr)}\n`;
    });
    appState.assets.forEach(a => {
      let unitPrice = Number(a.unitPrice || 0);
      if (a.category === "usd") unitPrice = Number(appState.rates.usd || 0);
      if (a.category === "eur") unitPrice = Number(appState.rates.eur || 0);
      if (a.category === "gold") {
        unitPrice = getCalculatedGoldRate(a.karat || "24k");
      }
      const total = Number(a.quantity || 0) * unitPrice;
      const catLabel = a.category === "gold" ? `gold (${(a.karat || "24k").toUpperCase()})` : a.category;
      csvContent += `${sanitizeCsvCell("Asset")},${sanitizeCsvCell(catLabel)},${sanitizeCsvCell(a.name)},${sanitizeCsvCell(total)},${sanitizeCsvCell(`Qty: ${a.quantity}`)},${sanitizeCsvCell(appState.settings.currency)},${sanitizeCsvCell("")},${sanitizeCsvCell("")}\n`;
    });
    sortByDateDesc(appState.creatorTransactions).forEach(t => {
      const isRev = t.flow === "revenue";
      const signedAmt = isRev ? Number(t.amount || 0) : -Number(t.amount || 0);
      const fAmt = (t.currency && t.currency !== appState.settings.currency && t.foreignAmount) ? (isRev ? Number(t.foreignAmount) : -Number(t.foreignAmount)) : "";
      const fCurr = (t.currency && t.currency !== appState.settings.currency) ? t.currency : "";
      csvContent += `${sanitizeCsvCell(`Creator (${t.flow})`)},${sanitizeCsvCell(t.category)},${sanitizeCsvCell(t.title)},${sanitizeCsvCell(signedAmt)},${sanitizeCsvCell(t.date)},${sanitizeCsvCell(appState.settings.currency)},${sanitizeCsvCell(fAmt)},${sanitizeCsvCell(fCurr)}\n`;
    });
    sortByDateDesc(appState.freelanceTransactions).forEach(t => {
      const isInc = t.flow === "income";
      const signedAmt = isInc ? Number(t.amount || 0) : -Number(t.amount || 0);
      const fAmt = (t.currency && t.currency !== appState.settings.currency && t.foreignAmount) ? (isInc ? Number(t.foreignAmount) : -Number(t.foreignAmount)) : "";
      const fCurr = (t.currency && t.currency !== appState.settings.currency) ? t.currency : "";
      csvContent += `${sanitizeCsvCell(`Freelance (${t.flow})`)},${sanitizeCsvCell(t.category)},${sanitizeCsvCell(t.title)},${sanitizeCsvCell(signedAmt)},${sanitizeCsvCell(t.date)},${sanitizeCsvCell(appState.settings.currency)},${sanitizeCsvCell(fAmt)},${sanitizeCsvCell(fCurr)}\n`;
    });

    (appState.freelanceProjects || []).forEach(prj => {
      (prj.payments || []).forEach(pmt => {
        const fAmt = (pmt.currency && pmt.currency !== appState.settings.currency && pmt.foreignAmount) ? pmt.foreignAmount : "";
        const fCurr = (pmt.currency && pmt.currency !== appState.settings.currency) ? pmt.currency : "";
        csvContent += `${sanitizeCsvCell("Freelance Project Payment")},${sanitizeCsvCell(prj.title)},${sanitizeCsvCell(pmt.note || "Milestone Payment")},${sanitizeCsvCell(pmt.amount)},${sanitizeCsvCell(pmt.date)},${sanitizeCsvCell(appState.settings.currency)},${sanitizeCsvCell(fAmt)},${sanitizeCsvCell(fCurr)}\n`;
      });
    });
    (appState.debts || []).forEach(d => {
      const rem = Math.max(0, Number(d.totalAmount || 0) - Number(d.paidAmount || 0));
      csvContent += `${sanitizeCsvCell(`Debt (${d.direction})`)},${sanitizeCsvCell(d.party || "General")},${sanitizeCsvCell(d.title)},${sanitizeCsvCell(d.direction === "owed_by_me" ? -rem : rem)},${sanitizeCsvCell(d.dueDate || "")},${sanitizeCsvCell(appState.settings.currency)},${sanitizeCsvCell("")},${sanitizeCsvCell("")}\n`;
    });
    (appState.savingsGoals || []).forEach(g => {
      csvContent += `${sanitizeCsvCell("Savings Goal")},${sanitizeCsvCell(`Target: ${g.targetAmount}`)},${sanitizeCsvCell(g.title)},${sanitizeCsvCell(g.savedAmount)},${sanitizeCsvCell(g.targetDate || "")},${sanitizeCsvCell(appState.settings.currency)},${sanitizeCsvCell("")},${sanitizeCsvCell("")}\n`;
    });
    (appState.certificates || []).forEach(c => {
      const rateDesc = c.rateType === "tiered" ? `Tiered (${(c.yearlyRates || []).join("%/")})` : `Fixed (${c.fixedRate}%)`;
      csvContent += `${sanitizeCsvCell("Bank Certificate")},${sanitizeCsvCell(c.bankName)},${sanitizeCsvCell(`${c.name || c.bankName} [${rateDesc}]`)},${sanitizeCsvCell(c.principal)},${sanitizeCsvCell(`${c.startDate} -> ${c.maturityDate}`)},${sanitizeCsvCell(c.currency || appState.settings.currency)},${sanitizeCsvCell("")},${sanitizeCsvCell("")}\n`;
    });

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `PureTech_Wallet_Ledger_${getLocalTodayStr()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(tr('تم تصدير ملف الإكسيل بنجاح', 'Excel CSV exported successfully', 'Archivo Excel CSV exportado con éxito'));
  });

  function populatePrintMasthead() {
    const genEl = document.getElementById("printGeneratedAt");
    const usdEl = document.getElementById("printRateUsd");
    const eurEl = document.getElementById("printRateEur");
    const goldEl = document.getElementById("printRateGold");
    const curr = appState?.settings?.currency || "USD";
    if (genEl) genEl.textContent = `${getLocalTodayStr()} • ${curr}`;
    if (usdEl) usdEl.textContent = `${Number(appState?.rates?.usd || 0)} ${curr}`;
    if (eurEl) eurEl.textContent = `${Number(appState?.rates?.eur || 0)} ${curr}`;
    if (goldEl) goldEl.textContent = `${Number(appState?.rates?.gold || 0)} ${curr}`;
  }

  window.addEventListener("beforeprint", () => {
    populatePrintMasthead();
    if (!isPrintMode) {
      isPrintMode = true;
      renderAll();
    }
  });

  window.addEventListener("afterprint", () => {
    if (isPrintMode) {
      isPrintMode = false;
      renderAll();
    }
  });

  document.getElementById("btnExportPdf")?.addEventListener("click", () => {
    populatePrintMasthead();
    isPrintMode = true;
    renderAll();
    activateWorkspace("tab-overview");
    showToast(tr('جاري تجهيز التقرير المالي للطباعة / التصدير كـ PDF…', 'Preparing financial statement for print / PDF…', 'Preparando informe financiero para imprimir / PDF…'), 'info');
    setTimeout(() => {
      window.print();
      // Safety fallback if browser does not fire afterprint
      setTimeout(() => {
        if (isPrintMode) {
          isPrintMode = false;
          renderAll();
        }
      }, 3500);
    }, 450);
  });

  window.addEventListener("online", () => {
    updateOnlineStatusUI();
    showToast(tr('تم الاتصال بالإنترنت - الأسعار جاهزة للتحديث', 'Network restored (Online)', 'Conexión a internet restaurada'), 'info');
    if (appState.settings.autoSyncRates !== false) {
      fetchLiveMarketRates(false);
    }
  });

  window.addEventListener("offline", () => {
    updateOnlineStatusUI();
    showToast(tr('وضع عدم الاتصال: يعمل محلياً 100% بأمان', 'Offline Mode: Running 100% locally', 'Modo sin conexión: Funcionando 100% local'), 'info');
  });

  document.getElementById("btnLoadSampleData").addEventListener("click", async () => {
    const isAr = appState.settings.lang === 'ar';
    const isEs = appState.settings.lang === 'es';
    const ok = await requestConfirmation(
      isAr ? 'شحن البيانات النموذجية' : (isEs ? 'Cargar datos de muestra' : 'Load Sample Data'),
      isAr ? 'سيتم استبدال البيانات الحالية ببيانات تجريبية شاملة وواقعية، هل تود المتابعة؟' : (isEs ? 'Los datos actuales serán reemplazados por registros de prueba completos. ¿Desea continuar?' : 'Current data will be replaced with rich realistic sample records. Proceed?')
    );
    if (ok) {
      appState = getSampleState();
      appState.isDemoMode = true;
      await persistState();
      updateLanguageUI();
      renderAll();
      checkPinSecurityOnStartup();
      showToast(isAr ? 'تم شحن البيانات النموذجية بنجاح' : (isEs ? 'Datos de muestra cargados con éxito' : 'Sample data loaded successfully'));
    }
  });


  // Theme Toggle Listener
  document.getElementById("btnToggleTheme")?.addEventListener("click", async () => {
    appState.settings.theme = appState.settings.theme === "light" ? "dark" : "light";
    updateThemeUI();
    renderCharts(calculateFinancials());
    await persistState();
  });

  // Debts & Installments Controllers
  const debtModal = document.getElementById("debtModal");
  const syncDebtDirectionFields = () => {
    const isOwedToMe = document.getElementById("debtDirectionSelect")?.value === "owed_to_me";
    const wrap = document.getElementById("debtDoubtfulWrap");
    if (wrap) wrap.classList.toggle("hidden", !isOwedToMe);
  };
  document.getElementById("debtDirectionSelect")?.addEventListener("change", syncDebtDirectionFields);

  document.getElementById("btnOpenAddDebt")?.addEventListener("click", () => {
    const dict = i18n[appState.settings.lang || "ar"] || i18n.en;
    const tEl = document.getElementById("debtModalTitle");
    if (tEl) tEl.textContent = dict.modal_debt_title || "Add Debt or Installment";
    document.getElementById("debtEditId").value = "";
    document.getElementById("debtDirectionSelect").value = "owed_by_me";
    document.getElementById("debtTitleInput").value = "";
    document.getElementById("debtPartyInput").value = "";
    document.getElementById("debtTotalInput").value = "";
    document.getElementById("debtPaidInput").value = "0";
    document.getElementById("debtTotalInstInput").value = "1";
    document.getElementById("debtPaidInstInput").value = "0";
    const instDayEl = document.getElementById("debtInstallmentDayInput");
    if (instDayEl) instDayEl.value = "";
    const doubtfulEl = document.getElementById("debtDoubtfulCheck");
    if (doubtfulEl) doubtfulEl.checked = false;
    syncDebtDirectionFields();
    document.getElementById("debtDueDateInput").value = getLocalTodayStr();
    openAccessibleModal(debtModal, document.getElementById("debtTitleInput"));
  });

  window.openEditDebtModal = function(id) {
    const d = (appState.debts || []).find(x => x.id === id);
    if (!d) return;
    const dict = i18n[appState.settings.lang || "ar"] || i18n.en;
    const tEl = document.getElementById("debtModalTitle");
    if (tEl) tEl.textContent = dict.modal_debt_edit || "Edit Debt / Installment";
    document.getElementById("debtEditId").value = d.id;
    document.getElementById("debtDirectionSelect").value = d.direction || "owed_by_me";
    document.getElementById("debtTitleInput").value = d.title || "";
    document.getElementById("debtPartyInput").value = d.party || "";
    document.getElementById("debtTotalInput").value = d.totalAmount;
    document.getElementById("debtPaidInput").value = d.paidAmount;
    document.getElementById("debtTotalInstInput").value = d.totalInstallments || 1;
    document.getElementById("debtPaidInstInput").value = d.paidInstallments || 0;
    const instDayEl = document.getElementById("debtInstallmentDayInput");
    if (instDayEl) instDayEl.value = d.installmentDay ? String(d.installmentDay) : "";
    const doubtfulEl = document.getElementById("debtDoubtfulCheck");
    if (doubtfulEl) doubtfulEl.checked = Boolean(d.doubtful);
    syncDebtDirectionFields();
    document.getElementById("debtDueDateInput").value = d.dueDate || "";
    openAccessibleModal(debtModal, document.getElementById("debtTitleInput"));
  };

  window.payDebtInstallment = async function(id) {
    const d = (appState.debts || []).find(x => x.id === id);
    if (!d) return;
    const baseCurr = appState?.settings?.currency || "USD";
    const rBase = (v) => (typeof roundCurrency === "function" ? roundCurrency(v, baseCurr) : Number(Number(v || 0).toFixed(2)));
    const remAmt = Math.max(0, rBase(Number(d.totalAmount) - Number(d.paidAmount)));
    const remInst = Math.max(1, Number(d.totalInstallments || 1) - Number(d.paidInstallments || 0));
    const oneInstallment = rBase(remAmt / remInst);
    if (oneInstallment <= 0) return;

    const dict = i18n[appState?.settings?.lang || "ar"] || i18n.en;
    const isOwedByMe = d.direction !== "owed_to_me";
    const formattedAmt = formatMoney(oneInstallment, true);
    const shouldAlsoRecordCash = await requestConfirmation(
      dict.btn_pay_installment || tr('تسجيل قسط', 'Record Installment', 'Registrar Cuota'),
      (dict.debt_pay_prompt_msg || "Also record this installment ({amt}) in your cash ledger so Net Worth stays balanced?").replace("{amt}", formattedAmt)
    );

    const todayStr = getLocalTodayStr();
    d.paidAmount = Math.min(Number(d.totalAmount), rBase(Number(d.paidAmount) + oneInstallment));
    d.paidInstallments = Math.min(Number(d.totalInstallments || 1), Number(d.paidInstallments || 0) + 1);
    d.lastInstallmentMonth = todayStr.slice(0, 7);

    if (shouldAlsoRecordCash) {
      if (isOwedByMe) {
        appState.personalObligations.unshift({
          id: generateUniqueId("exp"),
          title: `${tr('سداد قسط:', 'Installment Paid:', 'Pago de cuota:')} ${d.title}`,
          amount: oneInstallment,
          date: todayStr,
          category: "loans",
          currency: baseCurr,
          foreignAmount: null,
          exchangeRate: 1,
          linkedDebtId: d.id
        });
      } else {
        appState.personalIncomes.unshift({
          id: generateUniqueId("inc"),
          title: `${tr('تحصيل دين/مستحق:', 'Debt Collected:', 'Cobro de deuda:')} ${d.title}`,
          amount: oneInstallment,
          date: todayStr,
          category: "returns",
          currency: baseCurr,
          foreignAmount: null,
          exchangeRate: 1
        });
      }
    }

    await persistState();
    renderAll();
    showToast(tr('تم تسجيل سداد القسط بنجاح', 'Installment paid successfully', 'Cuota pagada con éxito'));
  };

  window.deleteDebt = async function(id) {
    const ok = await requestConfirmation(tr('حذف الدين', 'Delete Debt', 'Eliminar Deuda'), tr('هل أنت متأكد من حذف هذا السجل؟', 'Delete this debt record?', '¿Eliminar este registro?'));
    if (ok) {
      appState.debts = (appState.debts || []).filter(d => d.id !== id);
      await persistState();
      renderAll();
      showToast(tr('تم الحذف', 'Deleted', 'Eliminado'));
    }
  };

  document.getElementById("debtForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!appState.debts) appState.debts = [];
    const editId = document.getElementById("debtEditId").value;
    const existingDebt = editId ? appState.debts.find(x => x.id === editId) : null;
    const direction = document.getElementById("debtDirectionSelect").value;
    const title = document.getElementById("debtTitleInput").value.trim();
    const totalAmount = parseFloat(document.getElementById("debtTotalInput").value) || 0;
    if (!title || totalAmount <= 0) {
      showToast((i18n[appState?.settings?.lang || "ar"] || i18n.en).err_positive_amount || tr('يرجى إدخال اسم الدين ومبلغ أكبر من الصفر', 'Enter title and amount > 0', 'Ingrese título y monto > 0'), 'error');
      return;
    }
    const paidAmount = Math.min(totalAmount, Math.max(0, parseFloat(document.getElementById("debtPaidInput").value) || 0));
    const totalInstallments = Math.max(1, parseInt(document.getElementById("debtTotalInstInput").value, 10) || 1);
    const paidInstallments = Math.min(totalInstallments, Math.max(0, parseInt(document.getElementById("debtPaidInstInput").value, 10) || 0));
    const rawInstDay = parseInt(document.getElementById("debtInstallmentDayInput")?.value || "", 10);
    const installmentDay = (!isNaN(rawInstDay) && rawInstDay >= 1 && rawInstDay <= 31) ? rawInstDay : undefined;
    const item = {
      id: editId || generateUniqueId("dbt"),
      direction,
      title,
      party: document.getElementById("debtPartyInput").value.trim(),
      totalAmount,
      paidAmount,
      totalInstallments,
      paidInstallments,
      installmentDay,
      lastInstallmentMonth: existingDebt?.lastInstallmentMonth || "",
      dueDate: document.getElementById("debtDueDateInput").value,
      doubtful: direction === "owed_to_me" ? Boolean(document.getElementById("debtDoubtfulCheck")?.checked) : false
    };
    if (editId) {
      const idx = appState.debts.findIndex(x => x.id === editId);
      if (idx !== -1) appState.debts[idx] = item;
    } else {
      appState.debts.unshift(item);
    }
    await persistState();
    trackOperationAndRemind();
    closeAccessibleModal(debtModal);
    renderAll();
    showToast(tr('تم حفظ سجل الدين بنجاح', 'Debt saved successfully', 'Deuda guardada con éxito'));
  });

  // Savings Goals Controllers
  const goalModal = document.getElementById("goalModal");
  document.getElementById("btnOpenAddGoal")?.addEventListener("click", () => {
    const dict = i18n[appState.settings.lang || "ar"] || i18n.en;
    const tEl = document.getElementById("goalModalTitle");
    if (tEl) tEl.textContent = dict.modal_goal_title || "New Savings Goal";
    document.getElementById("goalEditId").value = "";
    document.getElementById("goalTitleInput").value = "";
    document.getElementById("goalTargetInput").value = "";
    document.getElementById("goalSavedInput").value = "0";
    document.getElementById("goalDateInput").value = getLocalTodayStr();
    openAccessibleModal(goalModal, document.getElementById("goalTitleInput"));
  });

  window.openEditGoalModal = function(id) {
    const g = (appState.savingsGoals || []).find(x => x.id === id);
    if (!g) return;
    const dict = i18n[appState.settings.lang || "ar"] || i18n.en;
    const tEl = document.getElementById("goalModalTitle");
    if (tEl) tEl.textContent = dict.modal_goal_edit || "Edit Savings Goal";
    document.getElementById("goalEditId").value = g.id;
    document.getElementById("goalTitleInput").value = g.title;
    document.getElementById("goalTargetInput").value = g.targetAmount;
    document.getElementById("goalSavedInput").value = g.savedAmount;
    document.getElementById("goalDateInput").value = g.targetDate || "";
    openAccessibleModal(goalModal, document.getElementById("goalTitleInput"));
  };

  window.deleteGoal = async function(id) {
    const ok = await requestConfirmation(tr('حذف الهدف', 'Delete Goal', 'Eliminar Meta'), tr('هل تريد حذف هدف الادخار هذا؟', 'Delete this savings goal?', '¿Eliminar esta meta?'));
    if (ok) {
      appState.savingsGoals = (appState.savingsGoals || []).filter(g => g.id !== id);
      await persistState();
      renderAll();
      showToast(tr('تم حذف الهدف', 'Goal deleted', 'Meta eliminada'));
    }
  };

  document.getElementById("goalForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!appState.savingsGoals) appState.savingsGoals = [];
    const editId = document.getElementById("goalEditId").value;
    const title = document.getElementById("goalTitleInput").value.trim();
    const targetAmount = parseFloat(document.getElementById("goalTargetInput").value) || 0;
    const savedAmount = Math.max(0, parseFloat(document.getElementById("goalSavedInput").value) || 0);
    if (!title || targetAmount <= 0) {
      showToast((i18n[appState?.settings?.lang || "ar"] || i18n.en).err_positive_amount || tr('يرجى إدخال اسم الهدف ومبلغ مستهدف أكبر من الصفر', 'Enter goal title and target > 0', 'Ingrese título y meta > 0'), 'error');
      return;
    }
    const item = {
      id: editId || generateUniqueId("gol"),
      title,
      targetAmount,
      savedAmount,
      targetDate: document.getElementById("goalDateInput").value
    };
    if (editId) {
      const idx = appState.savingsGoals.findIndex(x => x.id === editId);
      if (idx !== -1) appState.savingsGoals[idx] = item;
    } else {
      appState.savingsGoals.unshift(item);
    }
    await persistState();
    trackOperationAndRemind();
    closeAccessibleModal(goalModal);
    renderAll();
    showToast(tr('تم حفظ هدف الادخار', 'Savings goal saved', 'Meta de ahorro guardada'));
  });

  // Freelance Projects & Milestone Payments Controllers
  const projectModal = document.getElementById("projectModal");
  const pmtModal = document.getElementById("projectPaymentModal");

  document.getElementById("btnOpenAddProject")?.addEventListener("click", () => {
    const dict = i18n[appState.settings.lang || "ar"] || i18n.en;
    const tEl = document.getElementById("projectModalTitle");
    if (tEl) tEl.textContent = dict.modal_project_title || "Add New Freelance Project";
    document.getElementById("projectEditId").value = "";
    document.getElementById("projectTitleInput").value = "";
    document.getElementById("projectDescInput").value = "";
    document.getElementById("projectAgreedInput").value = "";
    const baseOpt = document.getElementById("projectCurrencyBaseOpt");
    if (baseOpt) baseOpt.textContent = `${appState.settings.currency} (${tr('الأساسية', 'Base', 'Base')})`;
    document.getElementById("projectCurrencySelect").value = "BASE";
    openAccessibleModal(projectModal, document.getElementById("projectTitleInput"));
  });

  window.openEditProjectModal = function(id) {
    const prj = (appState.freelanceProjects || []).find(p => p.id === id);
    if (!prj) return;
    const dict = i18n[appState.settings.lang || "ar"] || i18n.en;
    const tEl = document.getElementById("projectModalTitle");
    if (tEl) tEl.textContent = dict.modal_project_edit || "Edit Freelance Project";
    document.getElementById("projectEditId").value = prj.id;
    document.getElementById("projectTitleInput").value = prj.title || "";
    document.getElementById("projectDescInput").value = prj.description || "";
    document.getElementById("projectAgreedInput").value = prj.agreedAmount || "";
    const baseOpt = document.getElementById("projectCurrencyBaseOpt");
    if (baseOpt) baseOpt.textContent = `${appState.settings.currency} (${tr('الأساسية', 'Base', 'Base')})`;
    const pCurr = prj.currency || appState.settings.currency;
    document.getElementById("projectCurrencySelect").value = (pCurr === "USD" || pCurr === "EUR") && pCurr !== appState.settings.currency ? pCurr : "BASE";
    openAccessibleModal(projectModal, document.getElementById("projectTitleInput"));
  };

  document.getElementById("projectForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!appState.freelanceProjects) appState.freelanceProjects = [];
    const editId = document.getElementById("projectEditId").value;
    const currSel = document.getElementById("projectCurrencySelect").value;
    const currency = currSel === "BASE" ? appState.settings.currency : currSel;
    const title = document.getElementById("projectTitleInput").value.trim();
    const description = document.getElementById("projectDescInput").value.trim();
    const agreedAmount = parseFloat(document.getElementById("projectAgreedInput").value) || 0;

    if (!title || agreedAmount <= 0) {
      showToast(tr('يرجى إدخال اسم المشروع والمبلغ المتفق عليه', 'Please enter project title and agreed price', 'Ingrese el título y el monto acordado'), 'error');
      return;
    }

    if (editId) {
      const existing = appState.freelanceProjects.find(p => p.id === editId);
      if (existing) {
        existing.title = title;
        existing.description = description;
        existing.agreedAmount = agreedAmount;
        existing.currency = currency;
      }
      showToast(tr('تم تعديل بيانات المشروع بنجاح', 'Project updated successfully', 'Proyecto actualizado con éxito'));
    } else {
      const item = {
        id: generateUniqueId("prj"),
        title,
        description,
        agreedAmount,
        currency,
        payments: []
      };
      appState.freelanceProjects.unshift(item);
      showToast(tr('تم إنشاء المشروع بنجاح', 'Project created', 'Proyecto creado'));
    }

    await persistState();
    trackOperationAndRemind();
    closeAccessibleModal(projectModal);
    renderAll();
  });

  const onProjectsSearch = debounce(() => {
    paginationState.projectsPage = 1;
    renderAll();
  }, 180);
  document.getElementById("searchProjectsInput")?.addEventListener("input", onProjectsSearch);
  document.getElementById("projectStatusFilter")?.addEventListener("change", () => {
    paginationState.projectsPage = 1;
    renderAll();
  });

  window.toggleArchiveProject = async function(id) {
    const prj = (appState.freelanceProjects || []).find(p => p.id === id);
    if (!prj) return;
    prj.archived = !prj.archived;
    await persistState();
    renderAll();
    showToast(prj.archived ? tr('تمت أرشفة المشروع', 'Project archived', 'Proyecto archivado') : tr('تمت استعادة المشروع', 'Project unarchived', 'Proyecto restaurado'));
  };

  window.deleteFreelanceProject = async function(id) {
    const ok = await requestConfirmation(tr('حذف المشروع', 'Delete Project', 'Eliminar Proyecto'), tr('سيتم حذف المشروع وكافة دفعاته المسجلة!', 'Delete this project and all its payments?', '¿Eliminar este proyecto y sus pagos?'));
    if (ok) {
      appState.freelanceProjects = (appState.freelanceProjects || []).filter(p => p.id !== id);
      await persistState();
      renderAll();
      showToast(tr('تم حذف المشروع', 'Project deleted', 'Proyecto eliminado'));
    }
  };

  window.deleteProjectPayment = async function(prjId, pmtId) {
    const prj = (appState.freelanceProjects || []).find(p => p.id === prjId);
    if (!prj) return;
    prj.payments = (prj.payments || []).filter(pm => pm.id !== pmtId);
    await persistState();
    renderAll();
    showToast(tr('تم حذف الدفعة', 'Payment deleted', 'Pago eliminado'));
  };

  function updatePmtConversionPreview() {
    const prjId = document.getElementById("pmtProjectId").value;
    const prj = (appState.freelanceProjects || []).find(p => p.id === prjId);
    const amt = parseFloat(document.getElementById("pmtAmountInput").value);
    const currSel = document.getElementById("pmtCurrencySelect").value;
    const previewEl = document.getElementById("pmtRatePreview");
    if (!prj || !previewEl || isNaN(amt) || amt <= 0) {
      previewEl?.classList.add("hidden");
      return;
    }
    const recCurr = currSel === "BASE" ? appState.settings.currency : currSel;
    const recRate = recCurr === appState.settings.currency ? 1 : (recCurr === "USD" ? (Number(appState.rates.usd) || 1) : (Number(appState.rates.eur) || 1));
    const baseAmt = amt * recRate;
    const agreedCurr = prj.currency || appState.settings.currency;
    const agreedRate = agreedCurr === appState.settings.currency ? 1 : (agreedCurr === "USD" ? (Number(appState.rates.usd) || 1) : (Number(appState.rates.eur) || 1));
    const agreedEq = recCurr === agreedCurr ? amt : (baseAmt / agreedRate);
    previewEl.textContent = `${tr('المكافئ بالسيولة:', 'Base:', 'Base:')} ${formatMoney(baseAmt, true)} | ${tr('يُخصم من عقد المشروع:', 'Project Credit:', 'Abono al proyecto:')} ${agreedEq.toLocaleString("en-US", {maximumFractionDigits: 2})} ${agreedCurr}`;
    previewEl.classList.remove("hidden");
  }

  document.getElementById("pmtAmountInput")?.addEventListener("input", updatePmtConversionPreview);
  document.getElementById("pmtCurrencySelect")?.addEventListener("change", updatePmtConversionPreview);

  window.openProjectPaymentModal = function(prjId) {
    const prj = (appState.freelanceProjects || []).find(p => p.id === prjId);
    if (!prj) return;
    document.getElementById("pmtProjectId").value = prjId;
    const baseOpt = document.getElementById("pmtCurrencyBaseOpt");
    if (baseOpt) baseOpt.textContent = `${appState.settings.currency} (${tr('الأساسية', 'Base', 'Base')})`;
    document.getElementById("pmtCurrencySelect").value = (prj.currency === "USD" || prj.currency === "EUR") && prj.currency !== appState.settings.currency ? prj.currency : "BASE";
    document.getElementById("pmtAmountInput").value = "";
    document.getElementById("pmtDateInput").value = getLocalTodayStr();
    document.getElementById("pmtNoteInput").value = "";
    const collected = (prj.payments || []).reduce((s, p) => s + Number(p.agreedEquivalent || 0), 0);
    const rem = Math.max(0, Number(prj.agreedAmount) - collected);
    document.getElementById("pmtProjectSummary").textContent = `${prj.title} — ${tr('المتبقي:', 'Remaining:', 'Restante:')} ${rem.toLocaleString("en-US", {maximumFractionDigits: 2})} ${prj.currency}`;
    document.getElementById("pmtRatePreview")?.classList.add("hidden");
    populateAccountSelect("pmtAccountSelect");
    openAccessibleModal(pmtModal, document.getElementById("pmtAmountInput"));
  };

  document.getElementById("projectPaymentForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const prjId = document.getElementById("pmtProjectId").value;
    const prj = (appState.freelanceProjects || []).find(p => p.id === prjId);
    if (!prj) return;
    const rawAmt = parseFloat(document.getElementById("pmtAmountInput").value);
    if (isNaN(rawAmt) || rawAmt <= 0) return;

    const currSel = document.getElementById("pmtCurrencySelect").value;
    const baseCurr = appState.settings.currency;
    const rCurr = (v, c) => (typeof roundCurrency === "function" ? roundCurrency(v, c) : Number(Number(v || 0).toFixed(2)));
    const recCurr = currSel === "BASE" ? baseCurr : currSel;
    const recRate = recCurr === baseCurr ? 1 : (recCurr === "USD" ? (Number(appState.rates.usd) || 1) : (Number(appState.rates.eur) || 1));
    const baseAmt = rCurr(rawAmt * recRate, baseCurr);
    const agreedCurr = prj.currency || baseCurr;
    const agreedRate = agreedCurr === baseCurr ? 1 : (agreedCurr === "USD" ? (Number(appState.rates.usd) || 1) : (Number(appState.rates.eur) || 1));
    const agreedEq = recCurr === agreedCurr ? rCurr(rawAmt, agreedCurr) : rCurr(baseAmt / agreedRate, agreedCurr);

    if (!prj.payments) prj.payments = [];
    prj.payments.push({
      id: generateUniqueId("pmt"),
      amount: baseAmt,
      currency: recCurr,
      foreignAmount: recCurr !== appState.settings.currency ? rawAmt : undefined,
      exchangeRate: recRate,
      agreedEquivalent: agreedEq,
      date: document.getElementById("pmtDateInput").value,
      note: document.getElementById("pmtNoteInput").value.trim(),
      accountId: document.getElementById("pmtAccountSelect")?.value || undefined
    });
    await persistState();
    trackOperationAndRemind();
    closeAccessibleModal(pmtModal);
    renderAll();
    showToast(tr('تم تسجيل الدفعة وإضافتها لأرباح العمل الحر', 'Payment logged & added to Freelance inflow', 'Pago registrado'));
  });

  // AES-GCM Encrypted Backup (.PTW) — with Esc Cleanup & Confirmation Passphrase
  function requestBackupPassword(title, desc, requireConfirm = false) {
    return new Promise((resolve) => {
      if (typeof activePwdCleanup === "function") {
        activePwdCleanup(null);
      }
      const modal = document.getElementById("passwordPromptModal");
      document.getElementById("pwdModalTitle").textContent = title;
      document.getElementById("pwdModalDesc").textContent = desc;
      const inp = document.getElementById("pwdPromptInput");
      const confGroup = document.getElementById("pwdConfirmGroup");
      const confInp = document.getElementById("pwdConfirmInput");
      const errEl = document.getElementById("pwdErrorMsg");

      inp.value = "";
      inp.type = "password";
      if (confInp) {
        confInp.value = "";
        confInp.type = "password";
      }
      if (confGroup) confGroup.classList.toggle("hidden", !requireConfirm);
      if (errEl) {
        errEl.textContent = "";
        errEl.classList.add("hidden");
      }

      const form = document.getElementById("pwdPromptForm");
      const btnCancel = document.getElementById("btnPwdCancel");
      const btnCloseX = document.getElementById("btnPwdCloseX");

      const done = (val) => {
        activePwdCleanup = null;
        closeAccessibleModal(modal);
        form.onsubmit = null;
        btnCancel.onclick = null;
        if (btnCloseX) btnCloseX.onclick = null;
        resolve(val);
      };

      activePwdCleanup = done;
      form.onsubmit = (e) => {
        e.preventDefault();
        const dict = i18n[appState.settings.lang || "ar"] || i18n.en;
        const val = inp.value;
        if (requireConfirm) {
          if (val.length < 6) {
            if (errEl) {
              errEl.textContent = dict.err_password_min || "Passphrase must be at least 6 characters";
              errEl.classList.remove("hidden");
            }
            inp.focus();
            return;
          }
          if (confInp && val !== confInp.value) {
            if (errEl) {
              errEl.textContent = dict.err_password_mismatch || "Passphrases do not match";
              errEl.classList.remove("hidden");
            }
            confInp.focus();
            return;
          }
        }
        done(val);
      };
      btnCancel.onclick = () => done(null);
      if (btnCloseX) btnCloseX.onclick = () => done(null);
      openAccessibleModal(modal, inp);
    });
  }

  async function deriveAesKey(password, salt, iterations = 600000) {
    const enc = new TextEncoder();
    const keyMat = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
      keyMat,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  document.getElementById("btnExportEncrypted")?.addEventListener("click", async () => {
    const dict = i18n[appState.settings.lang || "ar"] || i18n.en;
    const pwd = await requestBackupPassword(
      tr('تصدير نسخة مشفرة (AES-GCM)', 'Export Encrypted Backup', 'Exportar Copia Cifrada'),
      tr('أدخل كلمة مرور قوية لتشفير بياناتك المالية بالكامل:', 'Enter a strong passphrase to encrypt your wallet:', 'Ingrese una contraseña segura:'),
      true
    );
    if (!pwd) return;
    const exportBtn = document.getElementById("btnExportEncrypted");
    if (exportBtn) exportBtn.disabled = true;
    showToast(dict.status_encrypting || tr('جاري التشفير…', 'Encrypting vault…', 'Cifrando bóveda…'), 'info');
    try {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const iterations = 600000;
      const key = await deriveAesKey(pwd, salt, iterations);
      const encoded = new TextEncoder().encode(JSON.stringify(appState));
      const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
      const b64 = (buf) => {
        const bytes = new Uint8Array(buf);
        let binary = "";
        for (let i = 0; i < bytes.length; i += 8192) {
          binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
        }
        return btoa(binary);
      };
      const payload = { puretech_encrypted: true, v: 10, kdf: { name: "PBKDF2", hash: "SHA-256", iterations }, salt: b64(salt), iv: b64(iv), data: b64(cipher) };
      const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `PureTech_Wallet_Encrypted_${getLocalTodayStr()}.ptw`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(tr('تم تصدير النسخة المشفرة بنجاح', 'Encrypted backup exported', 'Copia cifrada exportada'));
    } catch (err) {
      showToast(tr('فشل التشفير في هذا المتصفح', 'Encryption failed', 'Error al cifrar'), 'error');
    } finally {
      if (exportBtn) exportBtn.disabled = false;
    }
  });

  document.getElementById("importEncryptedInput")?.addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const parsed = JSON.parse(ev.target.result);
        if (!parsed.puretech_encrypted) {
          showToast(tr('ملف غير مشفر - استخدم استعادة JSON العادية', 'Not an encrypted .ptw file', 'Archivo no cifrado'), 'error');
          return;
        }
        const pwd = await requestBackupPassword(
          tr('فك تشفير النسخة الاحتياطية', 'Decrypt Backup', 'Descifrar Copia'),
          tr('أدخل كلمة المرور المستخدمة عند التشفير:', 'Enter the backup passphrase:', 'Ingrese la contraseña:'),
          false
        );
        if (!pwd) return;
        const fromB64 = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
        const storedIters = Math.min(2000000, Math.max(10000, Number(parsed?.kdf?.iterations || 100000)));
        const key = await deriveAesKey(pwd, fromB64(parsed.salt), storedIters);
        const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(parsed.iv) }, key, fromB64(parsed.data));
        const rawState = JSON.parse(new TextDecoder().decode(decrypted));

        const dict = i18n[appState.settings.lang || "ar"] || i18n.en;
        const ok = await requestConfirmation(
          dict.confirm_restore_title || tr('تأكيد استعادة النسخة', 'Confirm Backup Restore', 'Confirmar Restauración'),
          dict.confirm_restore_msg || tr('سيتم استبدال البيانات الحالية بهذه النسخة. هل تود الاستمرار؟', 'Restore will replace current records. Continue?', 'Se reemplazarán los registros actuales. ¿Continuar?')
        );
        if (!ok) return;

        appState = typeof mergeWithDefaultState === "function" ? mergeWithDefaultState(rawState) : rawState;
        if (typeof ensureHashedPinState === "function") appState = await ensureHashedPinState(appState);
        await persistState();
        updateLanguageUI();
        renderAll();
        checkPinSecurityOnStartup();
        showToast(tr('تم فك التشفير واستعادة المحفظة بنجاح', 'Wallet decrypted & restored', 'Billetera restaurada con éxito'));
      } catch (err) {
        showToast(tr('كلمة المرور غير صحيحة أو الملف تالف', 'Wrong passphrase or corrupted file', 'Contraseña incorrecta'), 'error');
      } finally {
        e.target.value = "";
      }
    };
    reader.readAsText(file);
  });

  // Smart CSV Import Wizard
  let parsedCsvRows = [];
  const csvModal = document.getElementById("csvImportModal");
  document.getElementById("btnOpenCsvImport")?.addEventListener("click", () => {
    parsedCsvRows = [];
    document.getElementById("csvFileInput").value = "";
    document.getElementById("csvPreviewBox")?.classList.add("hidden");
    document.getElementById("btnConfirmCsvImport").disabled = true;
    openAccessibleModal(csvModal, document.getElementById("csvFileInput"));
  });

  function parseCsvFull(text) {
    const clean = String(text || "").replace(/^\uFEFF/, "");
    const rows = [];
    let row = [];
    let cell = "";
    let inQuotes = false;
    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (inQuotes) {
        if (ch === '"') {
          if (clean[i + 1] === '"') {
            cell += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          cell += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell.trim());
        cell = "";
      } else if (ch === '\r') {
        if (clean[i + 1] === '\n') i++;
        row.push(cell.trim());
        if (row.some(Boolean)) rows.push(row);
        row = [];
        cell = "";
      } else if (ch === '\n') {
        row.push(cell.trim());
        if (row.some(Boolean)) rows.push(row);
        row = [];
        cell = "";
      } else {
        cell += ch;
      }
    }
    row.push(cell.trim());
    if (row.some(Boolean)) rows.push(row);
    return rows;
  }

  document.getElementById("csvFileInput")?.addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const allRows = parseCsvFull(ev.target.result);
      if (allRows.length < 2) {
        showToast(tr('الملف فارغ أو لا يحتوي على صفوف كافية', 'CSV file is empty', 'Archivo CSV vacío'), 'error');
        return;
      }
      const headers = allRows[0];
      parsedCsvRows = allRows.slice(1);
      const fillCol = (selId, matchIdx) => {
        const sel = document.getElementById(selId);
        sel.innerHTML = headers.map((h, i) => `<option value="${i}">${escapeHtml(h || `Col ${i+1}`)}</option>`).join("");
        sel.value = String(Math.min(headers.length - 1, matchIdx));
      };
      fillCol("csvColTitle", Math.max(0, headers.findIndex(h => /desc|title|name|بيان|وصف/i.test(h))));
      fillCol("csvColAmount", Math.max(0, headers.findIndex(h => /amount|val|مبلغ|قيمة/i.test(h))));
      fillCol("csvColDate", Math.max(0, headers.findIndex(h => /date|تاريخ/i.test(h))));
      document.getElementById("csvRowsInfo").textContent = `${parsedCsvRows.length} ${tr('صف جاهز للاستيراد (الموجب = دخل، السالب = التزام)', 'rows ready (Positive = Income, Negative = Obligation)', 'filas listas')}`;
      document.getElementById("csvPreviewBox")?.classList.remove("hidden");
      document.getElementById("btnConfirmCsvImport").disabled = false;
    };
    reader.readAsText(file);
  });

  document.getElementById("btnConfirmCsvImport")?.addEventListener("click", async () => {
    const tIdx = parseInt(document.getElementById("csvColTitle").value, 10);
    const aIdx = parseInt(document.getElementById("csvColAmount").value, 10);
    const dIdx = parseInt(document.getElementById("csvColDate").value, 10);
    let imported = 0;
    parsedCsvRows.forEach(row => {
      const title = (row[tIdx] || "").replace(/^'/, "").trim();
      const rawAmt = parseFloat(String(row[aIdx] || "0").replace(/[^0-9.-]/g, ""));
      const rawDate = (row[dIdx] || "").trim();
      const date = /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : getLocalTodayStr();
      if (!title || isNaN(rawAmt) || rawAmt === 0) return;
      const item = {
        id: generateUniqueId(rawAmt > 0 ? "inc" : "exp"),
        title,
        amount: Math.abs(rawAmt),
        date,
        category: "other",
        currency: appState.settings.currency,
        foreignAmount: null,
        exchangeRate: 1
      };
      if (rawAmt > 0) appState.personalIncomes.unshift(item);
      else appState.personalObligations.unshift(item);
      imported++;
    });
    await persistState();
    trackOperationAndRemind();
    closeAccessibleModal(csvModal);
    renderAll();
    showToast(`${tr('تم استيراد', 'Imported', 'Importadas')} ${imported} ${tr('معاملة بنجاح', 'transactions', 'transacciones')}`);
  });

    document.getElementById("btnOpenClearConfirm").addEventListener("click", async () => {
    const isAr = appState.settings.lang === 'ar';
    const isEs = appState.settings.lang === 'es';
    const ok = await requestConfirmation(
      isAr ? 'تصفير المحفظة والبدء من الصفر' : (isEs ? 'Limpiar base de datos' : 'Wipe Database Clean'),
      isAr ? 'تحذير: هذا الإجراء لا يمكن التراجع عنه وسيحذف كافة المصادر والالتزامات والأصول والقنوات نهائياً!' : (isEs ? 'Advertencia: ¡Esta acción no se puede deshacer y borrará permanentemente todos los registros!' : 'Warning: This action cannot be undone and will permanently wipe all entries!')
    );
    if (ok) {
      const currentLang = appState.settings.lang || detectInitialLanguage();
      const currentCurrency = appState.settings.currency || "USD";
      appState = getDefaultCleanState();
      appState.settings.lang = currentLang;
      appState.settings.currency = currentCurrency;
      await persistState();
      updateLanguageUI();
      renderAll();
      checkPinSecurityOnStartup();
      showToast(isAr ? 'تم تصفير المحفظة بالكامل والبدء من الصفر' : (isEs ? 'Base de datos restablecida con éxito' : 'Database successfully wiped clean'));
    }
  });

  // ========================================================================
  // 16. FIRST-TIME MOBILE PWA ONBOARDING TOUR CONTROLLER (UI-Only Guide)
  // ========================================================================
  const TOUR_SUITES = {
    "tab-overview": {
      storageKey: "puretech_wallet_tour_seen_v1",
      steps: [
        {
          selectors: ["#heroTourAnchor"],
          titleKey: "tour_step1_title",
          descKey: "tour_step1_desc",
          padding: 10,
          prefer: "below"
        },
        {
          selectors: ["#globalContextBar"],
          titleKey: "tour_step2_title",
          descKey: "tour_step2_desc",
          padding: 8,
          prefer: "below"
        },
        {
          selectors: ["#workspaceNavTabs"],
          titleKey: "tour_step3_title",
          descKey: "tour_step3_desc",
          padding: 6,
          prefer: "below"
        },
        {
          selectors: ["#headerControlsGroup"],
          titleKey: "tour_step4_title",
          descKey: "tour_step4_desc",
          padding: 6,
          prefer: "below"
        },
        {
          selectors: ["#btnMobileQuickLog", "#btnOpenQuickLog"],
          titleKey: "tour_step5_title",
          descKey: "tour_step5_desc",
          padding: 8,
          prefer: "auto"
        }
      ]
    },
    "tab-personal": {
      storageKey: "puretech_wallet_tour_seen_tab_personal_v1",
      steps: [
        {
          selectors: ["#btnCloneRecurring"],
          titleKey: "tour_personal_s1_title",
          descKey: "tour_personal_s1_desc",
          padding: 8,
          prefer: "below"
        },
        {
          selectors: ["#personalBudgetAnchor"],
          titleKey: "tour_personal_s2_title",
          descKey: "tour_personal_s2_desc",
          padding: 8,
          prefer: "below"
        },
        {
          selectors: ["#debtsTourAnchor"],
          titleKey: "tour_personal_s3_title",
          descKey: "tour_personal_s3_desc",
          padding: 8,
          prefer: "auto"
        }
      ]
    },
    "tab-assets": {
      storageKey: "puretech_wallet_tour_seen_tab_assets_v1",
      steps: [
        {
          selectors: ["#btnSyncRatesNow"],
          titleKey: "tour_assets_s1_title",
          descKey: "tour_assets_s1_desc",
          padding: 8,
          prefer: "below"
        },
        {
          selectors: ["#assetsRatesGrid"],
          titleKey: "tour_assets_s2_title",
          descKey: "tour_assets_s2_desc",
          padding: 8,
          prefer: "auto"
        },
        {
          selectors: ["#assetsPortfolioHeader"],
          titleKey: "tour_assets_s3_title",
          descKey: "tour_assets_s3_desc",
          padding: 8,
          prefer: "auto"
        }
      ]
    },
    "tab-studio": {
      storageKey: "puretech_wallet_tour_seen_tab_studio_v1",
      steps: [
        {
          selectors: ["#studioModeSwitch"],
          titleKey: "tour_studio_s1_title",
          descKey: "tour_studio_s1_desc",
          padding: 8,
          prefer: "below"
        },
        {
          selectors: ["#creatorChannelsHeader", "#freelanceProjectsHeader"],
          titleKey: "tour_studio_s2_title",
          descKey: "tour_studio_s2_desc",
          padding: 8,
          prefer: "auto"
        },
        {
          selectors: ["#creatorNetProfitCard", "#freelanceNetProfitCard"],
          titleKey: "tour_studio_s3_title",
          descKey: "tour_studio_s3_desc",
          padding: 8,
          prefer: "auto"
        }
      ]
    },
    "tab-settings": {
      storageKey: "puretech_wallet_tour_seen_tab_settings_v1",
      steps: [
        {
          selectors: ["#settingsVaultActions"],
          titleKey: "tour_settings_s1_title",
          descKey: "tour_settings_s1_desc",
          padding: 8,
          prefer: "auto"
        },
        {
          selectors: ["#settingsExportActions"],
          titleKey: "tour_settings_s2_title",
          descKey: "tour_settings_s2_desc",
          padding: 8,
          prefer: "auto"
        },
        {
          selectors: ["#settingsPinToggleAnchor"],
          titleKey: "tour_settings_s3_title",
          descKey: "tour_settings_s3_desc",
          padding: 8,
          prefer: "auto"
        }
      ]
    }
  };

  const tourState = {
    active: false,
    tabId: "tab-overview",
    stepIdx: 0,
    prevFocus: null,
    rafId: 0,
    pendingTimer: 0
  };

  function getActiveTourSuite() {
    return TOUR_SUITES[tourState.tabId] || TOUR_SUITES["tab-overview"];
  }

  function resolveVisibleTourTarget(selectors) {
    const hasLayout = typeof window.getComputedStyle === "function" && typeof document.querySelector === "function";
    for (const sel of selectors) {
      const el = document.querySelector?.(sel) || (sel.startsWith("#") ? document.getElementById(sel.slice(1)) : null);
      if (!el) continue;
      if (!hasLayout) return el;
      const cs = window.getComputedStyle(el);
      if (cs && (cs.display === "none" || cs.visibility === "hidden")) continue;
      const rect = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
      if (rect && rect.width > 0 && rect.height > 0) return el;
    }
    return null;
  }

  function isElementFixedOrSticky(el) {
    if (typeof window.getComputedStyle !== "function") return false;
    let cur = el;
    while (cur && cur !== document.body && cur.nodeType === 1) {
      const pos = window.getComputedStyle(cur).position;
      if (pos === "fixed" || pos === "sticky") return pos;
      cur = cur.parentElement;
    }
    return false;
  }

  function getTourInsets(catcher) {
    const fallback = { top: 0, right: 0, bottom: 0, left: 0 };
    if (!catcher || typeof window.getComputedStyle !== "function") return fallback;
    const cs = window.getComputedStyle(catcher);
    return {
      top: parseFloat(cs.paddingTop) || 0,
      right: parseFloat(cs.paddingRight) || 0,
      bottom: parseFloat(cs.paddingBottom) || 0,
      left: parseFloat(cs.paddingLeft) || 0
    };
  }

  function positionTourStep(allowScroll = true) {
    if (!tourState.active) return;
    const layer = document.getElementById("onboardingTourLayer");
    const catcher = document.getElementById("tourBackdropCatcher");
    const spotlight = document.getElementById("tourSpotlight");
    const pointer = document.getElementById("tourPointer");
    const tooltip = document.getElementById("tourTooltip");
    if (!layer || !spotlight || !tooltip) return;

    const suite = getActiveTourSuite();
    const step = suite.steps[tourState.stepIdx];
    if (!step) return;
    const target = resolveVisibleTourTarget(step.selectors);
    if (!target) return;

    const vv = window.visualViewport;
    const vpW = vv?.width || window.innerWidth || 375;
    const vpH = vv?.height || window.innerHeight || 667;
    const vpLeft = vv?.offsetLeft || 0;
    const vpTop = vv?.offsetTop || 0;
    const insets = getTourInsets(catcher);

    const headerEl = document.querySelector?.("header");
    const headerRect = headerEl && typeof headerEl.getBoundingClientRect === "function" ? headerEl.getBoundingClientRect() : null;
    const headerH = headerRect ? headerRect.height : 0;

    const mobileBar = document.getElementById("mobileQuickBar");
    const mobileBarCS = mobileBar && typeof window.getComputedStyle === "function" ? window.getComputedStyle(mobileBar) : null;
    const mobileBarVisible = Boolean(mobileBar && mobileBarCS && mobileBarCS.display !== "none");
    const targetingMobileBar = Boolean(mobileBar && (target === mobileBar || target.id === "btnMobileQuickLog" || mobileBar.contains?.(target)));
    const mobileBarH = (mobileBarVisible && !targetingMobileBar && typeof mobileBar.getBoundingClientRect === "function")
      ? mobileBar.getBoundingClientRect().height
      : 0;

    let rect = typeof target.getBoundingClientRect === "function"
      ? target.getBoundingClientRect()
      : { top: 80, left: 16, right: 340, bottom: 200, width: 324, height: 120 };

    const posMode = isElementFixedOrSticky(target);
    const minVisibleTop = vpTop + insets.top + headerH + 12;
    const maxVisibleBottom = vpTop + vpH - insets.bottom - mobileBarH - 12;

    if (allowScroll && !posMode && typeof window.scrollTo === "function") {
      if (rect.top < minVisibleTop || rect.bottom > maxVisibleBottom) {
        const scrollDelta = rect.top - minVisibleTop;
        window.scrollTo({ top: Math.max(0, (window.scrollY || 0) + scrollDelta), behavior: "auto" });
        if (typeof target.getBoundingClientRect === "function") {
          rect = target.getBoundingClientRect();
        }
      }
    }

    const pad = step.padding || 8;
    const sLeft = Math.max(vpLeft + insets.left + 4, rect.left - pad);
    const sTop = Math.max(vpTop + insets.top + 4, rect.top - pad);
    const sRight = Math.min(vpLeft + vpW - insets.right - 4, rect.right + pad);
    const sBottom = Math.min(vpTop + vpH - insets.bottom - 4, rect.bottom + pad);
    const sWidth = Math.max(24, sRight - sLeft);
    const sHeight = Math.max(24, sBottom - sTop);

    spotlight.style.left = `${Math.round(sLeft)}px`;
    spotlight.style.right = "auto";
    spotlight.style.top = `${Math.round(sTop)}px`;
    spotlight.style.bottom = "auto";
    spotlight.style.width = `${Math.round(sWidth)}px`;
    spotlight.style.height = `${Math.round(sHeight)}px`;

    const ttRect = typeof tooltip.getBoundingClientRect === "function"
      ? tooltip.getBoundingClientRect()
      : { width: 320, height: 220 };
    const maxAllowedW = Math.max(240, vpW - insets.left - insets.right - 24);
    const ttW = Math.min(ttRect.width || 320, maxAllowedW);
    const ttH = ttRect.height || 220;

    const gap = 14;
    const minY = vpTop + insets.top + 8;
    const maxY = vpTop + vpH - insets.bottom - mobileBarH - 8;
    const spaceBelow = maxY - (sTop + sHeight + gap);
    const spaceAbove = (sTop - gap) - minY;

    let placement = "below";
    if (step.prefer === "above") {
      placement = (spaceAbove >= ttH || spaceAbove >= spaceBelow) ? "above" : "below";
    } else if (step.prefer === "below") {
      placement = (spaceBelow >= ttH || spaceBelow >= spaceAbove) ? "below" : "above";
    } else {
      placement = (spaceBelow >= ttH) ? "below" : ((spaceAbove >= ttH || spaceAbove > spaceBelow) ? "above" : "below");
    }

    let desiredTop = placement === "below"
      ? (sTop + sHeight + gap)
      : (sTop - gap - ttH);

    // If neither side fits cleanly on ultra-compact landscape viewports, clamp cleanly within viewport bounds
    const maxTop = Math.max(minY, maxY - ttH);
    const clampedTop = Math.max(minY, Math.min(desiredTop, maxTop));

    const targetCenterX = sLeft + sWidth / 2;
    const minX = vpLeft + insets.left + 12;
    const maxX = Math.max(minX, vpLeft + vpW - insets.right - 12 - ttW);
    const clampedLeft = Math.max(minX, Math.min(targetCenterX - ttW / 2, maxX));

    tooltip.style.left = `${Math.round(clampedLeft)}px`;
    tooltip.style.right = "auto";
    tooltip.style.top = `${Math.round(clampedTop)}px`;
    tooltip.style.bottom = "auto";

    if (pointer) {
      const fitsBelowCleanly = placement === "below" && clampedTop >= (sTop + sHeight + 6);
      const fitsAboveCleanly = placement === "above" && (clampedTop + ttH) <= (sTop - 6);
      if (fitsBelowCleanly || fitsAboveCleanly) {
        const arrowMinX = clampedLeft + 24;
        const arrowMaxX = Math.max(arrowMinX, clampedLeft + ttW - 24);
        const arrowX = Math.max(arrowMinX, Math.min(targetCenterX, arrowMaxX));
        pointer.setAttribute("data-placement", placement);
        pointer.style.left = `${Math.round(arrowX)}px`;
        pointer.style.right = "auto";
        pointer.style.top = placement === "below"
          ? `${Math.round(clampedTop - 13)}px`
          : `${Math.round(clampedTop + ttH - 3)}px`;
        pointer.style.opacity = "1";
      } else {
        pointer.style.opacity = "0";
      }
    }
  }

  function scheduleTourReposition() {
    if (!tourState.active) return;
    if (tourState.rafId && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(tourState.rafId);
    }
    const rafFn = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (fn) => setTimeout(fn, 0);
    tourState.rafId = rafFn(() => positionTourStep(false));
  }

  function renderTourStep(allowScroll = true) {
    if (!tourState.active) return;
    const lang = appState?.settings?.lang || "ar";
    const dict = i18n[lang] || i18n.en;
    const suite = getActiveTourSuite();
    const step = suite.steps[tourState.stepIdx];
    if (!step) return;
    const total = suite.steps.length;
    const isFirst = tourState.stepIdx === 0;
    const isLast = tourState.stepIdx === total - 1;

    const counterEl = document.getElementById("tourStepCounter");
    const titleEl = document.getElementById("tourStepTitle");
    const descEl = document.getElementById("tourStepDesc");
    const dotsEl = document.getElementById("tourDots");
    const prevBtn = document.getElementById("btnTourPrev");
    const nextLabel = document.getElementById("tourNextLabel");
    const nextIcon = document.getElementById("tourNextIcon");

    if (counterEl) counterEl.textContent = `${tourState.stepIdx + 1} / ${total}`;
    if (titleEl) titleEl.textContent = dict[step.titleKey] || "";
    if (descEl) descEl.textContent = dict[step.descKey] || "";

    if (dotsEl) {
      dotsEl.innerHTML = suite.steps.map((_, idx) =>
        `<span class="tour-step-dot${idx === tourState.stepIdx ? " is-active" : ""}"></span>`
      ).join("");
    }

    if (prevBtn) prevBtn.classList.toggle("hidden", isFirst);
    if (nextLabel) nextLabel.textContent = isLast ? (dict.tour_btn_finish || "Get Started") : (dict.tour_btn_next || "Next");
    if (nextIcon) {
      nextIcon.className = isLast
        ? "fa-solid fa-check text-[11px]"
        : "fa-solid fa-arrow-left ltr:rotate-180 text-[11px]";
    }

    positionTourStep(allowScroll);
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => positionTourStep(false));
    }
  }

  function closeOnboardingTour(markSeen = true) {
    if (!tourState.active) return;
    const suite = getActiveTourSuite();
    tourState.active = false;
    if (markSeen) {
      try {
        localStorage.setItem(suite.storageKey, "true");
      } catch (_) {}
    }

    if (tourState.rafId && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(tourState.rafId);
      tourState.rafId = 0;
    }

    window.removeEventListener?.("resize", scheduleTourReposition);
    window.removeEventListener?.("orientationchange", scheduleTourReposition);
    window.removeEventListener?.("scroll", scheduleTourReposition, true);
    window.visualViewport?.removeEventListener?.("resize", scheduleTourReposition);
    window.visualViewport?.removeEventListener?.("scroll", scheduleTourReposition);

    const layer = document.getElementById("onboardingTourLayer");
    const tooltip = document.getElementById("tourTooltip");
    if (tooltip) tooltip.classList.add("hidden");
    if (layer) {
      layer.classList.add("hidden");
      layer.setAttribute("aria-hidden", "true");
    }

    activeTourCloseCleanup = null;
    activeTourRefresh = null;

    if (tourState.prevFocus && typeof tourState.prevFocus.focus === "function" && tourState.prevFocus.isConnected) {
      tourState.prevFocus.focus();
    }
    tourState.prevFocus = null;
  }

  function startOnboardingTour(forceReplay = false, targetTabId = activeWorkspaceId) {
    const tabKey = TOUR_SUITES[targetTabId] ? targetTabId : "tab-overview";
    const suite = TOUR_SUITES[tabKey];
    const layer = document.getElementById("onboardingTourLayer");
    const tooltip = document.getElementById("tourTooltip");
    if (!layer || !tooltip || !suite) return false;

    const lockScreen = document.getElementById("pinLockScreen");
    const vaultScreen = document.getElementById("vaultUnlockModal");
    if ((lockScreen && !lockScreen.classList.contains("hidden")) || (vaultScreen && !vaultScreen.classList.contains("hidden"))) return false;

    const otherOpenDialogs = [...(document.querySelectorAll?.('[role="dialog"]:not(.hidden)') || [])]
      .filter((el) => el.id !== "tourTooltip");
    if (otherOpenDialogs.length > 0) return false;

    if (!forceReplay) {
      try {
        if (localStorage.getItem(suite.storageKey) === "true") return false;
      } catch (_) {}
    }

    if (tourState.active) {
      closeOnboardingTour(false);
    }

    if (activeWorkspaceId !== tabKey) {
      activateWorkspace(tabKey, { skipTourSchedule: true });
    }
    if (typeof window.scrollTo === "function") {
      window.scrollTo({ top: 0, behavior: "auto" });
    }

    tourState.prevFocus = (document.activeElement && document.activeElement !== document.body) ? document.activeElement : null;
    tourState.tabId = tabKey;
    tourState.stepIdx = 0;
    tourState.active = true;

    activeTourCloseCleanup = () => closeOnboardingTour(true);
    activeTourRefresh = () => {
      if (tourState.active) renderTourStep(false);
    };

    layer.classList.remove("hidden");
    layer.setAttribute("aria-hidden", "false");
    tooltip.classList.remove("hidden");

    window.addEventListener?.("resize", scheduleTourReposition);
    window.addEventListener?.("orientationchange", scheduleTourReposition);
    window.addEventListener?.("scroll", scheduleTourReposition, { passive: true, capture: true });
    window.visualViewport?.addEventListener?.("resize", scheduleTourReposition);
    window.visualViewport?.addEventListener?.("scroll", scheduleTourReposition);

    renderTourStep(true);

    const focusTarget = document.getElementById("btnTourNext") || document.getElementById("btnTourSkip");
    if (focusTarget && typeof focusTarget.focus === "function") {
      const rafFn = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (fn) => setTimeout(fn, 0);
      rafFn(() => focusTarget.focus());
    }
    return true;
  }

  scheduleWorkspaceTour = (tabId = activeWorkspaceId, delayMs = 280) => {
    if (tourState.pendingTimer) {
      clearTimeout(tourState.pendingTimer);
      tourState.pendingTimer = 0;
    }
    if (tourState.active && tourState.tabId !== tabId) {
      closeOnboardingTour(false);
    }
    tourState.pendingTimer = setTimeout(() => {
      tourState.pendingTimer = 0;
      startOnboardingTour(false, tabId);
    }, delayMs);
  };

  triggerOnboardingTour = () => startOnboardingTour(false, activeWorkspaceId);

  document.getElementById("tourBackdropCatcher")?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
  });

  document.getElementById("btnTourSkip")?.addEventListener("click", () => {
    closeOnboardingTour(true);
  });

  document.getElementById("btnTourClose")?.addEventListener("click", () => {
    closeOnboardingTour(true);
  });

  document.getElementById("btnTourPrev")?.addEventListener("click", () => {
    if (!tourState.active || tourState.stepIdx <= 0) return;
    tourState.stepIdx -= 1;
    renderTourStep(true);
  });

  document.getElementById("btnTourNext")?.addEventListener("click", () => {
    if (!tourState.active) return;
    const suite = getActiveTourSuite();
    if (tourState.stepIdx >= suite.steps.length - 1) {
      closeOnboardingTour(true);
      return;
    }
    tourState.stepIdx += 1;
    renderTourStep(true);
  });

  document.getElementById("btnReplayTour")?.addEventListener("click", () => {
    Object.values(TOUR_SUITES).forEach((s) => {
      try {
        localStorage.removeItem(s.storageKey);
      } catch (_) {}
    });
    startOnboardingTour(true, "tab-overview");
  });

  scheduleWorkspaceTour(activeWorkspaceId, 240);

  // ========================================================================
  // 17. PAYDAY CHECK-IN, SMART ALERTS HUB & BANK CERTIFICATES CONTROLLERS
  // ========================================================================
  document.getElementById("paydayDayInput")?.addEventListener("change", async (e) => {
    const rawDay = parseInt(e.target.value, 10);
    const clamped = Math.min(31, Math.max(1, isNaN(rawDay) ? 27 : rawDay));
    e.target.value = String(clamped);
    appState.settings.paydayDay = clamped;
    await persistState();
    renderAll();
    showToast(tr(`تم حفظ تاريخ استلام الراتب (يوم ${clamped} شهرياً)`, `Salary payday set to day ${clamped}`, `Día de cobro fijado al ${clamped}`));
  });

  document.getElementById("btnSalaryLogNow")?.addEventListener("click", () => {
    openTxModal("income", "salary");
  });

  document.getElementById("btnSalaryAlreadyLogged")?.addEventListener("click", async () => {
    appState.settings.lastSalaryAckMonth = getLocalTodayStr().slice(0, 7);
    await persistState();
    renderAll();
    showToast(tr('تم تأكيد راتب هذا الشهر', 'Monthly salary check-in completed', 'Salario del mes confirmado'));
  });

  document.getElementById("btnSalarySnooze")?.addEventListener("click", async () => {
    appState.settings.lastSalarySnoozeDate = getLocalTodayStr();
    await persistState();
    renderAll();
  });

  const alertsModal = document.getElementById("alertsModal");
  document.getElementById("btnOpenAlerts")?.addEventListener("click", () => {
    renderSmartAlertsAndPayday(calculateFinancials());
    openAccessibleModal(alertsModal);
  });

  document.getElementById("btnEnablePwaAlerts")?.addEventListener("click", async () => {
    const dict = i18n[appState?.settings?.lang || "ar"] || i18n.en;
    if (typeof window.Notification !== "function") {
      showToast(tr('المتصفح لا يدعم إشعارات النظام', 'System notifications not supported in this browser', 'Notificaciones no soportadas'), 'error');
      return;
    }
    try {
      const permission = await window.Notification.requestPermission();
      if (permission === "granted") {
        appState.settings.pwaAlertsEnabled = true;
        await persistState();
        renderAll();
        showToast(dict.pwa_alerts_enabled || 'PWA alerts enabled');
      } else {
        appState.settings.pwaAlertsEnabled = false;
        await persistState();
        renderSmartAlertsAndPayday(calculateFinancials());
        showToast(dict.pwa_alerts_denied || 'Notification permission denied', 'info');
      }
    } catch (_) {
      showToast(dict.pwa_alerts_denied || 'Notification permission error', 'error');
    }
  });

  // Bank & Investment Certificates CRUD + Dynamic Multi-Year Step-up UI
  const certModal = document.getElementById("certModal");
  const certRateTypeSel = document.getElementById("certRateTypeSelect");
  const certFixedBox = document.getElementById("certFixedRateBox");
  const certTieredBox = document.getElementById("certTieredRatesBox");
  const certYearlyList = document.getElementById("certYearlyRatesList");

  function syncCertRateBoxes() {
    const isTiered = certRateTypeSel?.value === "tiered";
    if (certFixedBox) certFixedBox.classList.toggle("hidden", isTiered);
    if (certTieredBox) certTieredBox.classList.toggle("hidden", !isTiered);
    updateCertLivePreview();
  }

  function renderCertYearInputs(rates = [19, 17, 15]) {
    if (!certYearlyList) return;
    const dict = i18n[appState?.settings?.lang || "ar"] || i18n.en;
    const yearLbl = dict.cert_year_label || "Year";
    certYearlyList.innerHTML = rates.map((val, idx) => `
      <div class="flex items-center gap-1.5 bg-surface p-2 rounded-xl border border-hairline">
        <label for="certTierYear_${idx}" class="text-[11px] font-bold text-subink shrink-0">${escapeHtml(yearLbl)} ${idx + 1}:</label>
        <input type="number" step="0.01" min="0" max="100" id="certTierYear_${idx}" name="cert_year_${idx}" autocomplete="off" inputmode="decimal" value="${Number(val || 0)}" class="cert-tier-input flex-1 min-w-0 atlas-input px-2 py-1 text-base sm:text-xs font-mono" aria-label="${escapeHtml(yearLbl)} ${idx + 1} (%)" />
        <span class="text-xs font-mono text-subink shrink-0">%</span>
        ${rates.length > 1 ? `<button type="button" data-remove-cert-year="${idx}" aria-label="${escapeHtml(dict.aria_delete_item || 'Remove year')}" class="w-7 h-7 flex items-center justify-center rounded-lg text-subink hover:text-negative shrink-0"><i class="fa-solid fa-xmark text-xs" aria-hidden="true"></i></button>` : ''}
      </div>
    `).join("");
  }

  function readCertYearlyRates() {
    const inputs = [...document.querySelectorAll(".cert-tier-input")];
    const parsed = inputs.map(inp => Math.max(0, Math.min(100, parseFloat(inp.value) || 0)));
    return parsed.length > 0 ? parsed : [17];
  }

  function updateCertLivePreview() {
    const previewEl = document.getElementById("certLivePreview");
    if (!previewEl) return;
    const principal = parseFloat(document.getElementById("certPrincipalInput")?.value) || 0;
    if (principal <= 0) {
      previewEl.classList.add("hidden");
      return;
    }
    const currSel = document.getElementById("certCurrencySelect")?.value || "BASE";
    const cCurr = currSel === "BASE" ? (appState?.settings?.currency || "EGP") : currSel;
    const draft = {
      principal,
      currency: cCurr,
      rateType: certRateTypeSel?.value || "fixed",
      fixedRate: parseFloat(document.getElementById("certFixedRateInput")?.value) || 0,
      yearlyRates: readCertYearlyRates(),
      startDate: document.getElementById("certStartDateInput")?.value || getLocalTodayStr(),
      maturityDate: document.getElementById("certMaturityDateInput")?.value || getLocalTodayStr(),
      status: "active"
    };
    const m = typeof getCertificateMetrics === "function" ? getCertificateMetrics(draft, getLocalTodayStr()) : null;
    if (!m) {
      previewEl.classList.add("hidden");
      return;
    }
    previewEl.textContent = `${tr('العائد الشهري الآن:', 'Est. Monthly:', 'Mensual Est.:')} +${formatForeignMoney(m.monthlyYield, cCurr, true)} · ${tr('إجمالي أرباح المدة:', 'Total Term Yield:', 'Rendimiento Total:')} +${formatForeignMoney(m.projectedTotalInterest, cCurr, true)}`;
    previewEl.classList.remove("hidden");
  }

  window.openCertModal = function(editId = "") {
    const dict = i18n[appState?.settings?.lang || "ar"] || i18n.en;
    const titleEl = document.getElementById("certModalTitle");
    const existing = editId ? (appState.certificates || []).find(c => c.id === editId) : null;
    if (titleEl) {
      titleEl.textContent = existing
        ? (dict.modal_cert_edit || "Edit Bank Certificate")
        : (dict.modal_cert_title || "Register Bank Certificate");
    }

    const baseOpt = document.getElementById("certCurrencyBaseOpt");
    if (baseOpt) baseOpt.textContent = `${appState.settings.currency} (${tr('الأساسية', 'Base', 'Base')})`;

    document.getElementById("certEditId").value = existing ? existing.id : "";
    document.getElementById("certBankInput").value = existing ? (existing.bankName || "") : "";
    document.getElementById("certNameInput").value = existing ? (existing.name || "") : "";
    document.getElementById("certPrincipalInput").value = existing ? existing.principal : "";
    document.getElementById("certCurrencySelect").value = (existing && (existing.currency === "USD" || existing.currency === "EUR") && existing.currency !== appState.settings.currency) ? existing.currency : "BASE";
    document.getElementById("certPayoutFreqSelect").value = existing ? (existing.payoutFreq || "monthly") : "monthly";

    const todayStr = getLocalTodayStr();
    const defaultEnd = getLocalTodayStr(new Date(Date.now() + 3 * 365 * 86400000));
    document.getElementById("certStartDateInput").value = existing ? (existing.startDate || todayStr) : todayStr;
    document.getElementById("certMaturityDateInput").value = existing ? (existing.maturityDate || defaultEnd) : defaultEnd;

    certRateTypeSel.value = existing ? (existing.rateType || "fixed") : "fixed";
    document.getElementById("certFixedRateInput").value = existing ? (existing.fixedRate ?? 17) : "17";
    renderCertYearInputs(existing && Array.isArray(existing.yearlyRates) && existing.yearlyRates.length > 0 ? existing.yearlyRates : [19, 17, 15]);
    populateAccountSelect("certAccountSelect", existing?.accountId || "");
    const deductWrap = document.getElementById("certDeductCashWrap");
    const deductCheck = document.getElementById("certDeductCashCheck");
    if (deductWrap) deductWrap.classList.toggle("hidden", Boolean(existing));
    if (deductCheck) deductCheck.checked = false;
    syncCertRateBoxes();
    openAccessibleModal(certModal, document.getElementById("certBankInput"));
  };

  window.openEditCertModal = (id) => window.openCertModal(id);

  function resolveBaseAmountForCert(amtForeignOrBase, certCurr) {
    const baseCurr = appState?.settings?.currency || "EGP";
    const rBase = (v) => (typeof roundCurrency === "function" ? roundCurrency(v, baseCurr) : Number(Number(v || 0).toFixed(2)));
    let fxMultiplier = 1;
    if (certCurr && certCurr !== baseCurr) {
      if (certCurr === "USD") fxMultiplier = Number(appState.rates?.usd) || 1;
      else if (certCurr === "EUR") fxMultiplier = Number(appState.rates?.eur) || 1;
    }
    return {
      baseAmount: rBase(Number(amtForeignOrBase || 0) * fxMultiplier),
      fxRate: fxMultiplier,
      isForeign: Boolean(certCurr && certCurr !== baseCurr)
    };
  }

  window.collectCertificateYield = async function(id) {
    const crt = (appState.certificates || []).find(c => c.id === id);
    if (!crt || crt.status === "redeemed") return;
    const todayStr = getLocalTodayStr();
    const m = typeof getCertificateMetrics === "function" ? getCertificateMetrics(crt, todayStr) : null;
    if (!m) return;
    const baseCurr = appState?.settings?.currency || "EGP";
    const cCurr = crt.currency || baseCurr;
    const couponAmtCurr = typeof getCertPayoutAmount === "function"
      ? getCertPayoutAmount(crt, m, baseCurr)
      : m.monthlyYield;
    if (couponAmtCurr <= 0) return;

    const conv = resolveBaseAmountForCert(couponAmtCurr, cCurr);
    const label = crt.name ? `${crt.bankName} — ${crt.name}` : crt.bankName;
    appState.personalIncomes.unshift({
      id: generateUniqueId("inc"),
      title: `${tr('عائد شهادة:', 'Certificate Yield:', 'Rendimiento Certificado:')} ${label}`,
      category: "returns",
      amount: conv.baseAmount,
      date: todayStr,
      currency: cCurr,
      foreignAmount: conv.isForeign ? couponAmtCurr : undefined,
      exchangeRate: conv.isForeign ? conv.fxRate : 1,
      accountId: crt.accountId || undefined,
      linkedCertId: crt.id
    });
    const rCert = (v) => (typeof roundCurrency === "function" ? roundCurrency(v, cCurr) : Number(Number(v || 0).toFixed(2)));
    crt.collectedYieldTotal = rCert(Number(crt.collectedYieldTotal || 0) + couponAmtCurr);
    crt.lastYieldCollectedDate = todayStr;
    await persistState();
    trackOperationAndRemind();
    renderAll();
    showToast(`${tr('تم تحصيل عائد الشهادة وإضافته للدخل:', 'Yield collected to Income:', 'Rendimiento cobrado:')} +${formatMoney(conv.baseAmount)}`);
  };

  let pendingRedeemCertId = "";
  const certRedeemModal = document.getElementById("certRedeemModal");

  window.openRedeemCertModal = function(id) {
    const crt = (appState.certificates || []).find(c => c.id === id);
    if (!crt) return;
    if (!certRedeemModal) {
      window.redeemCertificate(id, false);
      return;
    }
    pendingRedeemCertId = crt.id;
    const sumEl = document.getElementById("certRedeemSummary");
    const cCurr = crt.currency || appState?.settings?.currency || "EGP";
    if (sumEl) {
      sumEl.textContent = `${crt.bankName}${crt.name ? ` — ${crt.name}` : ""} · ${formatForeignMoney(crt.principal, cCurr, true)}`;
    }
    populateAccountSelect("certRedeemAccountSelect", crt.accountId || "");
    openAccessibleModal(certRedeemModal, document.getElementById("btnRedeemWithCash"));
  };

  window.redeemCertificate = async function(id, alsoReturnToCash = false, targetAccountId = "") {
    const crt = (appState.certificates || []).find(c => c.id === id);
    if (!crt) return;
    crt.status = "redeemed";
    if (alsoReturnToCash) {
      const todayStr = getLocalTodayStr();
      const cCurr = crt.currency || appState?.settings?.currency || "EGP";
      const conv = resolveBaseAmountForCert(crt.principal, cCurr);
      const label = crt.name ? `${crt.bankName} — ${crt.name}` : crt.bankName;
      appState.personalIncomes.unshift({
        id: generateUniqueId("inc"),
        title: `${tr('استرداد أصل شهادة:', 'Certificate Redeemed:', 'Capital Certificado:')} ${label}`,
        category: "returns",
        amount: conv.baseAmount,
        date: todayStr,
        currency: cCurr,
        foreignAmount: conv.isForeign ? Number(crt.principal) : undefined,
        exchangeRate: conv.isForeign ? conv.fxRate : 1,
        accountId: targetAccountId || crt.accountId || undefined,
        linkedCertId: crt.id,
        entryKind: "capital_transfer"
      });
    }
    await persistState();
    renderAll();
    showToast(alsoReturnToCash
      ? tr('تم فك الشهادة وإرجاع أصل المبلغ إلى السيولة (قيد متوازن)', 'Certificate redeemed & principal returned to cash', 'Certificado cobrado y capital devuelto')
      : tr('تم تسجيل فك الشهادة البنكية بنجاح', 'Certificate marked as redeemed', 'Certificado marcado como cobrado'));
  };

  document.getElementById("btnRedeemWithCash")?.addEventListener("click", async () => {
    const id = pendingRedeemCertId;
    const accId = document.getElementById("certRedeemAccountSelect")?.value || "";
    closeAccessibleModal(certRedeemModal);
    pendingRedeemCertId = "";
    if (id) await window.redeemCertificate(id, true, accId);
  });

  document.getElementById("btnRedeemStatusOnly")?.addEventListener("click", async () => {
    const id = pendingRedeemCertId;
    closeAccessibleModal(certRedeemModal);
    pendingRedeemCertId = "";
    if (id) await window.redeemCertificate(id, false);
  });

  window.deleteCertificate = async function(id) {
    const ok = await requestConfirmation(
      tr('حذف الشهادة البنكية', 'Delete Certificate', 'Eliminar Certificado'),
      tr('هل أنت متأكد من حذف هذه الشهادة؟', 'Delete this certificate record?', '¿Eliminar este certificado?')
    );
    if (ok) {
      appState.certificates = (appState.certificates || []).filter(c => c.id !== id);
      await persistState();
      renderAll();
      showToast(tr('تم حذف الشهادة', 'Certificate deleted', 'Certificado eliminado'));
    }
  };

  document.getElementById("btnOpenAddCert")?.addEventListener("click", () => window.openCertModal(""));
  certRateTypeSel?.addEventListener("change", syncCertRateBoxes);

  document.getElementById("btnAddCertYear")?.addEventListener("click", () => {
    const cur = readCertYearlyRates();
    if (cur.length >= 20) return;
    const lastVal = cur[cur.length - 1] ?? 15;
    cur.push(lastVal);
    renderCertYearInputs(cur);
    updateCertLivePreview();
  });

  certYearlyList?.addEventListener("click", (e) => {
    const rmBtn = e.target.closest("[data-remove-cert-year]");
    if (!rmBtn) return;
    const idx = parseInt(rmBtn.getAttribute("data-remove-cert-year"), 10);
    const cur = readCertYearlyRates();
    if (cur.length <= 1 || isNaN(idx)) return;
    cur.splice(idx, 1);
    renderCertYearInputs(cur);
    updateCertLivePreview();
  });

  certYearlyList?.addEventListener("input", updateCertLivePreview);
  ["certPrincipalInput", "certCurrencySelect", "certFixedRateInput", "certStartDateInput", "certMaturityDateInput"].forEach(id => {
    document.getElementById(id)?.addEventListener("input", updateCertLivePreview);
    document.getElementById(id)?.addEventListener("change", updateCertLivePreview);
  });

  document.getElementById("certForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!appState.certificates) appState.certificates = [];
    const editId = document.getElementById("certEditId").value;
    const existingCert = editId ? appState.certificates.find(c => c.id === editId) : null;
    const bankName = document.getElementById("certBankInput").value.trim();
    const name = document.getElementById("certNameInput").value.trim();
    const principal = parseFloat(document.getElementById("certPrincipalInput").value) || 0;
    const currSel = document.getElementById("certCurrencySelect").value;
    const currency = currSel === "BASE" ? appState.settings.currency : currSel;
    const payoutFreq = document.getElementById("certPayoutFreqSelect").value || "monthly";
    const startDate = document.getElementById("certStartDateInput").value;
    const maturityDate = document.getElementById("certMaturityDateInput").value;
    const rateType = certRateTypeSel.value === "tiered" ? "tiered" : "fixed";
    const fixedRate = Math.max(0, Math.min(100, parseFloat(document.getElementById("certFixedRateInput").value) || 0));
    const yearlyRates = rateType === "tiered" ? readCertYearlyRates() : [fixedRate];
    const accountId = document.getElementById("certAccountSelect")?.value || undefined;

    if (!bankName || principal <= 0 || !startDate || !maturityDate || maturityDate < startDate) {
      showToast(tr('يرجى التحقق من اسم البنك والمبلغ المودع وتاريخ الربط والفك', 'Check bank name, principal > 0, and maturity >= start date', 'Verifica banco, capital y fechas'), 'error');
      return;
    }

    const item = {
      id: editId || generateUniqueId("crt"),
      bankName,
      name,
      principal,
      currency,
      rateType,
      fixedRate: rateType === "fixed" ? fixedRate : (yearlyRates[0] || 0),
      yearlyRates,
      startDate,
      maturityDate,
      payoutFreq,
      status: existingCert ? (existingCert.status || "active") : "active",
      accountId,
      collectedYieldTotal: existingCert ? Number(existingCert.collectedYieldTotal || 0) : 0,
      lastYieldCollectedDate: existingCert ? (existingCert.lastYieldCollectedDate || "") : ""
    };

    if (editId) {
      const idx = appState.certificates.findIndex(c => c.id === editId);
      if (idx !== -1) appState.certificates[idx] = item;
      showToast(tr('تم تعديل الشهادة البنكية بنجاح', 'Certificate updated', 'Certificado actualizado'));
    } else {
      appState.certificates.unshift(item);
      const shouldDeduct = Boolean(document.getElementById("certDeductCashCheck")?.checked);
      if (shouldDeduct) {
        const conv = resolveBaseAmountForCert(principal, currency);
        if (conv.baseAmount > 0) {
          appState.personalObligations.unshift({
            id: generateUniqueId("exp"),
            title: `${tr('ربط شهادة بنكية:', 'Bank Certificate Funded:', 'Certificado Bancario:')} ${name || bankName}`,
            amount: conv.baseAmount,
            date: startDate || getLocalTodayStr(),
            category: "other",
            currency,
            foreignAmount: conv.isForeign ? principal : undefined,
            exchangeRate: conv.isForeign ? conv.fxRate : 1,
            accountId,
            linkedCertId: item.id,
            entryKind: "capital_transfer"
          });
        }
      }
      showToast(tr('تم تسجيل الشهادة البنكية وإضافتها لأصولك', 'Bank certificate added to Assets', 'Certificado agregado a Activos'));
    }

    await persistState();
    trackOperationAndRemind();
    closeAccessibleModal(certModal);
    renderAll();
  });

  // ========================================================================
  // 18. MULTI-WALLET ACCOUNTS, TRANSFERS, QUICK TEMPLATES & INVOICE PDF
  // ========================================================================
  const accountModal = document.getElementById("accountModal");
  window.openAccountModal = function(editId = "") {
    const existing = editId ? (appState.accounts || []).find(a => a.id === editId) : null;
    const dict = i18n[appState?.settings?.lang || "ar"] || i18n.en;
    const tEl = document.getElementById("accountModalTitle");
    if (tEl) {
      tEl.textContent = existing
        ? (dict.modal_account_edit || tr('تعديل حساب السيولة', 'Edit Account', 'Editar Cuenta'))
        : (dict.modal_account_title || tr('إضافة حساب / محفظة جديدة', 'Add Cash Account', 'Nueva Cuenta'));
    }
    document.getElementById("accountEditId").value = existing ? existing.id : "";
    document.getElementById("accountNameInput").value = existing ? (existing.name || "") : "";
    document.getElementById("accountTypeSelect").value = existing ? (existing.type || "bank") : "bank";
    openAccessibleModal(accountModal, document.getElementById("accountNameInput"));
  };

  document.getElementById("btnOpenAddAccount")?.addEventListener("click", () => window.openAccountModal(""));

  document.getElementById("accountForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!Array.isArray(appState.accounts)) appState.accounts = [];
    const editId = document.getElementById("accountEditId").value;
    const name = document.getElementById("accountNameInput").value.trim();
    const type = document.getElementById("accountTypeSelect").value || "other";
    if (!name) return;

    if (editId) {
      const acc = appState.accounts.find(a => a.id === editId);
      if (acc) {
        acc.name = name;
        acc.type = type;
      }
    } else {
      appState.accounts.push({ id: generateUniqueId("acc"), name, type, archived: false });
    }
    await persistState();
    closeAccessibleModal(accountModal);
    renderAll();
    showToast(tr('تم حفظ حساب السيولة بنجاح', 'Account saved', 'Cuenta guardada'));
  });

  window.deleteWalletAccount = async function(id) {
    const active = (appState.accounts || []).filter(a => !a.archived);
    if (active.length <= 1 || id === "acc-cash") {
      showToast(tr('لا يمكن حذف الحساب الأساسي أو الحساب الوحيد', 'Cannot delete primary or sole account', 'No se puede eliminar la cuenta principal'), 'error');
      return;
    }
    const ok = await requestConfirmation(
      tr('حذف حساب السيولة', 'Delete Account', 'Eliminar Cuenta'),
      tr('سيتم نقل رصيد ومعاملات هذا الحساب تلقائياً إلى الحساب الأساسي لحفظ توازن السيولة. هل تريد المتابعة؟', 'Transactions under this account will safely reassign to your primary Cash account to preserve totals. Continue?', 'Las transacciones pasarán a la cuenta principal. ¿Continuar?')
    );
    if (!ok) return;
    const fallbackId = active.find(a => a.id !== id)?.id || "acc-cash";
    [
      ...(appState.personalIncomes || []),
      ...(appState.personalObligations || []),
      ...(appState.creatorTransactions || []),
      ...(appState.freelanceTransactions || []),
      ...(appState.certificates || []),
      ...(appState.quickTemplates || [])
    ].forEach((rec) => {
      if (rec.accountId === id) rec.accountId = fallbackId;
    });
    (appState.freelanceProjects || []).forEach(p => (p.payments || []).forEach(pmt => {
      if (pmt.accountId === id) pmt.accountId = fallbackId;
    }));
    appState.accountTransfers = (appState.accountTransfers || []).filter(t => t.fromAccountId !== id && t.toAccountId !== id);
    appState.accounts = appState.accounts.filter(a => a.id !== id);
    await persistState();
    renderAll();
    showToast(tr('تم حذف الحساب وتوحيد الرصيد بالأساسي', 'Account removed safely', 'Cuenta eliminada'));
  };

  const transferModal = document.getElementById("transferModal");
  window.openTransferModal = function() {
    const accounts = (appState.accounts || []).filter(a => !a.archived);
    if (accounts.length < 2) {
      showToast(tr('أضف حساباً ثانياً أولاً للتحويل بينهما', 'Add a second account first to transfer between wallets', 'Agrega otra cuenta primero'), 'info');
      return;
    }
    populateAccountSelect("transferFromSelect", accounts[0].id);
    populateAccountSelect("transferToSelect", accounts[1].id);
    document.getElementById("transferAmountInput").value = "";
    document.getElementById("transferDateInput").value = getLocalTodayStr();
    document.getElementById("transferNoteInput").value = "";
    openAccessibleModal(transferModal, document.getElementById("transferAmountInput"));
  };

  document.getElementById("btnOpenTransferModal")?.addEventListener("click", () => window.openTransferModal());

  document.getElementById("transferForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fromId = document.getElementById("transferFromSelect").value;
    const toId = document.getElementById("transferToSelect").value;
    const rawAmt = parseFloat(document.getElementById("transferAmountInput").value) || 0;
    const date = document.getElementById("transferDateInput").value || getLocalTodayStr();
    const note = document.getElementById("transferNoteInput").value.trim();

    if (!fromId || !toId || fromId === toId || rawAmt <= 0) {
      showToast(tr('اختر حسابين مختلفين ومبلغاً أكبر من الصفر', 'Select two distinct accounts and amount > 0', 'Elige dos cuentas distintas y monto > 0'), 'error');
      return;
    }
    const baseCurr = appState?.settings?.currency || "EGP";
    const amount = typeof roundCurrency === "function" ? roundCurrency(rawAmt, baseCurr) : rawAmt;
    if (!Array.isArray(appState.accountTransfers)) appState.accountTransfers = [];
    appState.accountTransfers.unshift({
      id: generateUniqueId("trf"),
      fromAccountId: fromId,
      toAccountId: toId,
      amount,
      date,
      note
    });
    await persistState();
    closeAccessibleModal(transferModal);
    renderAll();
    showToast(tr('تم التحويل الداخلي بين الحسابات دون التأثير على الدخل أو المصروفات', 'Internal transfer recorded cleanly', 'Transferencia interna registrada'));
  });

  window.deleteAccountTransfer = async function(id) {
    appState.accountTransfers = (appState.accountTransfers || []).filter(t => t.id !== id);
    await persistState();
    renderAll();
    showToast(tr('تم إلغاء سجل التحويل', 'Transfer removed', 'Transferencia eliminada'));
  };

  // Quick Recurring Templates Modal & Delete
  const templateModal = document.getElementById("templateModal");
  document.getElementById("btnOpenAddTemplate")?.addEventListener("click", () => {
    document.getElementById("tplKindSelect").value = "expense";
    document.getElementById("tplTitleInput").value = "";
    document.getElementById("tplAmountInput").value = "";
    const baseOpt = document.getElementById("tplCurrencyBaseOpt");
    if (baseOpt) baseOpt.textContent = `${appState.settings.currency} (${tr('الأساسية', 'Base', 'Base')})`;
    document.getElementById("tplCurrencySelect").value = "BASE";
    populateAccountSelect("tplAccountSelect");
    openAccessibleModal(templateModal, document.getElementById("tplTitleInput"));
  });

  document.getElementById("templateForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const kind = document.getElementById("tplKindSelect").value === "income" ? "income" : "expense";
    const title = document.getElementById("tplTitleInput").value.trim();
    const amount = parseFloat(document.getElementById("tplAmountInput").value) || 0;
    const currency = document.getElementById("tplCurrencySelect").value || "BASE";
    const accountId = document.getElementById("tplAccountSelect").value || undefined;
    if (!title || amount <= 0) {
      showToast(tr('أدخل اسم القالب ومبلغاً أكبر من الصفر', 'Enter template name and amount > 0', 'Ingresa nombre y monto > 0'), 'error');
      return;
    }
    if (!Array.isArray(appState.quickTemplates)) appState.quickTemplates = [];
    appState.quickTemplates.unshift({
      id: generateUniqueId("tpl"),
      kind,
      title,
      amount,
      category: kind === "income" ? "salary" : "bills",
      currency,
      accountId
    });
    await persistState();
    closeAccessibleModal(templateModal);
    renderAll();
    showToast(tr('تم حفظ القالب السريع', 'Quick template saved', 'Plantilla rápida guardada'));
  });

  window.deleteQuickTemplate = async function(id) {
    appState.quickTemplates = (appState.quickTemplates || []).filter(t => t.id !== id);
    await persistState();
    renderAll();
    showToast(tr('تم حذف القالب', 'Template removed', 'Plantilla eliminada'));
  };

  // Standalone Freelance Invoice PDF Form
  document.getElementById("invoiceForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    if (typeof printFreelanceClientInvoice === "function") {
      printFreelanceClientInvoice();
    }
  });
});

// Register PWA Service Worker & Provide Interactive One-Click Update Prompt
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    const showUpdatePrompt = (waitingWorker = null) => {
      const banner = document.getElementById("pwaUpdateBanner");
      const reloadBtn = document.getElementById("btnPwaReloadNow");
      const dismissBtn = document.getElementById("btnPwaDismissBanner");
      if (banner) {
        banner.classList.remove("hidden");
        if (reloadBtn) {
          reloadBtn.onclick = () => {
            if (waitingWorker) {
              try { waitingWorker.postMessage({ type: "SKIP_WAITING" }); } catch (_) {}
            }
            window.location.reload();
          };
        }
        if (dismissBtn) {
          dismissBtn.onclick = () => banner.classList.add("hidden");
        }
      } else if (typeof showToast === "function") {
        const dict = (typeof i18n !== "undefined" && i18n[appState?.settings?.lang || "ar"]) || {};
        showToast(dict.pwa_update_toast || "New app update installed! Refresh to apply.", "info");
      }
    };

    let controllerNotified = false;
    navigator.serviceWorker.addEventListener?.("controllerchange", () => {
      if (controllerNotified) return;
      controllerNotified = true;
      showUpdatePrompt(null);
    });

    navigator.serviceWorker.register("./sw.js")
      .then((reg) => {
        console.log("[PWA] Service Worker registered in scope:", reg.scope);
        if (reg.waiting && navigator.serviceWorker.controller) {
          showUpdatePrompt(reg.waiting);
        }
        reg.addEventListener?.("updatefound", () => {
          const newWorker = reg.installing;
          if (!newWorker) return;
          newWorker.addEventListener?.("statechange", () => {
            if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
              showUpdatePrompt(newWorker);
            }
          });
        });
      })
      .catch((err) => {
        console.warn("[PWA] Service Worker registration skipped:", err);
      });
  });
}
