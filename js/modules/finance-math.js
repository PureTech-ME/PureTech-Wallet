/**
 * PureTech Wallet - Financial Accounting & Multi-Account Math Engine
 * Pure domain calculations in integer minor units (cents/piasters/fils).
 */

function sortByDateDesc(list) {
  if (!Array.isArray(list)) return [];
  return [...list].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
}

function getCalculatedGoldRate(karat = "24k", stateOverride = null) {
  const st = stateOverride || (typeof appState !== "undefined" ? appState : null);
  const base24k = Number(st?.rates?.gold || 0);
  const factor = karat === "21k" ? (21 / 24) : (karat === "18k" ? (18 / 24) : 1);
  const rawPrice = base24k * factor;
  const curr = st?.settings?.currency || "USD";
  const dec = typeof getCurrencyDecimals === "function" ? getCurrencyDecimals(curr) : 2;
  return (curr === "USD" || curr === "EUR" || dec >= 3 || base24k < 1000)
    ? Number(rawPrice.toFixed(dec))
    : Math.round(rawPrice);
}

function getFxRateStalenessDays(ratesObj, todayStrOverride = null) {
  const lastSyncDate = String(ratesObj?.lastSyncDate || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(lastSyncDate)) return null;
  const todayStr = todayStrOverride || (typeof getLocalTodayStr === "function" ? getLocalTodayStr() : new Date().toISOString().slice(0, 10));
  const parseUtc = (ymd) => {
    const [y, m, d] = ymd.split("-").map(Number);
    return Date.UTC(y, (m || 1) - 1, d || 1);
  };
  const diffDays = Math.floor((parseUtc(todayStr) - parseUtc(lastSyncDate)) / 86400000);
  return Math.max(0, diffDays);
}

/**
 * Computes exact liquid cash balances per wallet account using minor units.
 * Mathematical invariant: Sum of all account balances === liquidCash.
 */
function computeAccountBalances(stateOverride = null) {
  const st = stateOverride || (typeof appState !== "undefined" ? appState : null);
  if (!st) return [];
  const baseCurr = st?.settings?.currency || "USD";
  const toMinor = (v) => (typeof toMinorUnits === "function" ? toMinorUnits(v, baseCurr) : Math.round(Number(v || 0) * 100));
  const fromMinor = (m) => (typeof fromMinorUnits === "function" ? fromMinorUnits(m, baseCurr) : (m / 100));

  const fallbackDefaults = (typeof DEFAULT_WALLET_ACCOUNTS !== "undefined" && Array.isArray(DEFAULT_WALLET_ACCOUNTS))
    ? DEFAULT_WALLET_ACCOUNTS
    : [{ id: "acc-cash", name: "Cash Wallet", type: "cash" }];

  const rawAccounts = Array.isArray(st.accounts) && st.accounts.length > 0 ? st.accounts : fallbackDefaults;
  const accounts = rawAccounts.map(a => ({ ...a }));
  const knownIds = new Set(accounts.map(a => a.id));
  const defaultAccId = (accounts.find(a => !a.archived) || accounts[0]).id;

  const minorMap = Object.create(null);
  accounts.forEach((a) => { minorMap[a.id] = 0; });

  const resolveAcc = (id) => (id && knownIds.has(id) ? id : defaultAccId);
  const addFlow = (accId, amt, sign) => {
    const target = resolveAcc(accId);
    minorMap[target] += sign * toMinor(Number(amt || 0));
  };

  (st.personalIncomes || []).forEach(item => addFlow(item.accountId, item.amount, 1));
  (st.personalObligations || []).forEach(item => addFlow(item.accountId, item.amount, -1));

  if (st?.settings?.includeOnline !== false) {
    (st.creatorTransactions || []).forEach((tx) => {
      if (tx.status === "pending") return;
      addFlow(tx.accountId, tx.amount, tx.flow === "revenue" ? 1 : -1);
    });
    (st.freelanceTransactions || []).forEach((tx) => {
      if (tx.status === "pending") return;
      addFlow(tx.accountId, tx.amount, tx.flow === "income" ? 1 : -1);
    });
    (st.freelanceProjects || []).forEach((prj) => {
      (prj.payments || []).forEach(pmt => addFlow(pmt.accountId, pmt.amount, 1));
    });
  }

  (st.accountTransfers || []).forEach((tr) => {
    const fromId = resolveAcc(tr.fromAccountId);
    const toId = resolveAcc(tr.toAccountId);
    const minor = toMinor(Number(tr.amount || 0));
    if (minor > 0 && fromId !== toId) {
      minorMap[fromId] -= minor;
      minorMap[toId] += minor;
    }
  });

  return accounts.map(a => ({
    ...a,
    balance: fromMinor(minorMap[a.id] || 0)
  }));
}

function calculateFinancials(stateOverride = null, periodOverride = undefined) {
  const st = stateOverride || (typeof appState !== "undefined" ? appState : getDefaultCleanState());
  const baseCurr = st?.settings?.currency || "EGP";
  const sumBase = (vals) => (typeof sumCurrencyValues === "function"
    ? sumCurrencyValues(vals, baseCurr)
    : vals.reduce((a, b) => a + Number(b || 0), 0));
  const rBase = (v) => (typeof roundCurrency === "function" ? roundCurrency(v, baseCurr) : Number(v || 0));

  const personalIncomes = st.personalIncomes || [];
  const personalObligations = st.personalObligations || [];
  const creatorTx = st.creatorTransactions || [];
  const freelanceTx = st.freelanceTransactions || [];
  const freelanceProjects = st.freelanceProjects || [];

  // All-time cumulative personal cash totals (includes capital transfers to assets/certs for cash conservation)
  const allTimePersonalIncome = sumBase(personalIncomes.map(item => Number(item.amount || 0)));
  const allTimePersonalObligations = sumBase(personalObligations.map(item => Number(item.amount || 0)));
  const allTimePersonalNet = rBase(allTimePersonalIncome - allTimePersonalObligations);

  const selectedPeriod = periodOverride !== undefined
    ? periodOverride
    : (typeof paginationState !== "undefined" ? paginationState.selectedPeriod : "all");
  const isPeriodFiltered = selectedPeriod && selectedPeriod !== "all";

  const periodIncomes = sortByDateDesc(isPeriodFiltered
    ? personalIncomes.filter(inc => (inc.date || "").startsWith(selectedPeriod))
    : personalIncomes);
  const periodObligations = sortByDateDesc(isPeriodFiltered
    ? personalObligations.filter(exp => (exp.date || "").startsWith(selectedPeriod))
    : personalObligations);

  const personalIncome = sumBase(periodIncomes.map(item => Number(item.amount || 0)));
  const personalObligationsAmt = sumBase(periodObligations.map(item => Number(item.amount || 0)));
  const personalNet = rBase(personalIncome - personalObligationsAmt);

  // Operating Income / Consumption exclude internal capital conversions (buying gold/certs/redeeming principal)
  const operatingPersonalIncome = sumBase(
    periodIncomes.filter(i => i.entryKind !== "capital_transfer").map(item => Number(item.amount || 0))
  );
  const operatingPersonalObligations = sumBase(
    periodObligations.filter(o => o.entryKind !== "capital_transfer").map(item => Number(item.amount || 0))
  );
  const operatingPersonalNet = rBase(operatingPersonalIncome - operatingPersonalObligations);

  let creatorPendingRev = 0;
  const allCRevVals = [];
  const allCExpVals = [];
  const cPendVals = [];
  creatorTx.forEach((tx) => {
    if (tx.flow === "revenue") {
      if (tx.status === "pending") cPendVals.push(Number(tx.amount || 0));
      else allCRevVals.push(Number(tx.amount || 0));
    } else if (tx.status !== "pending") {
      allCExpVals.push(Number(tx.amount || 0));
    }
  });
  const allTimeCreatorRev = sumBase(allCRevVals);
  const allTimeCreatorExp = sumBase(allCExpVals);
  creatorPendingRev = sumBase(cPendVals);
  const allTimeCreatorNet = rBase(allTimeCreatorRev - allTimeCreatorExp);

  const periodCreatorTx = isPeriodFiltered
    ? creatorTx.filter(tx => (tx.date || "").startsWith(selectedPeriod))
    : creatorTx;
  const cRevVals = [];
  const cExpVals = [];
  periodCreatorTx.forEach((tx) => {
    if (tx.status === "pending") return;
    if (tx.flow === "revenue") cRevVals.push(Number(tx.amount || 0));
    else cExpVals.push(Number(tx.amount || 0));
  });
  const creatorRev = sumBase(cRevVals);
  const creatorExp = sumBase(cExpVals);
  const creatorNet = rBase(creatorRev - creatorExp);

  const allFRevVals = [];
  const allFExpVals = [];
  const fPendVals = [];
  freelanceTx.forEach((tx) => {
    if (tx.flow === "income") {
      if (tx.status === "pending") fPendVals.push(Number(tx.amount || 0));
      else allFRevVals.push(Number(tx.amount || 0));
    } else if (tx.status !== "pending") {
      allFExpVals.push(Number(tx.amount || 0));
    }
  });
  freelanceProjects.forEach((prj) => {
    (prj.payments || []).forEach((pmt) => {
      allFRevVals.push(Number(pmt.amount || 0));
    });
  });
  const allTimeFreelanceRev = sumBase(allFRevVals);
  const allTimeFreelanceExp = sumBase(allFExpVals);
  const freelancePendingRev = sumBase(fPendVals);
  const allTimeFreelanceNet = rBase(allTimeFreelanceRev - allTimeFreelanceExp);

  const periodFreelanceTx = isPeriodFiltered
    ? freelanceTx.filter(tx => (tx.date || "").startsWith(selectedPeriod))
    : freelanceTx;
  const fRevVals = [];
  const fExpVals = [];
  periodFreelanceTx.forEach((tx) => {
    if (tx.status === "pending") return;
    if (tx.flow === "income") fRevVals.push(Number(tx.amount || 0));
    else fExpVals.push(Number(tx.amount || 0));
  });
  freelanceProjects.forEach((prj) => {
    (prj.payments || []).forEach((pmt) => {
      if (!isPeriodFiltered || (pmt.date || "").startsWith(selectedPeriod)) {
        fRevVals.push(Number(pmt.amount || 0));
      }
    });
  });
  const freelanceRev = sumBase(fRevVals);
  const freelanceExp = sumBase(fExpVals);
  const freelanceNet = rBase(freelanceRev - freelanceExp);

  const allTimeOnlineNet = rBase(allTimeCreatorNet + allTimeFreelanceNet);
  const onlineNet = rBase(creatorNet + freelanceNet);

  const liquidCash = st.settings?.includeOnline !== false
    ? rBase(allTimePersonalNet + allTimeOnlineNet)
    : allTimePersonalNet;
  const periodLiquidCash = st.settings?.includeOnline !== false
    ? rBase(personalNet + onlineNet)
    : personalNet;

  // Free Spendable Cash vs Goal-Earmarked Savings (does NOT alter totalNetWorth; earmarked cash stays yours)
  const earmarkedGoalsCash = sumBase((st.savingsGoals || []).map(g => Math.max(0, Number(g.savedAmount || 0))));
  const freeLiquidCash = rBase(liquidCash - earmarkedGoalsCash);
  const accountBalances = computeAccountBalances(st);

  let totalAssetsValue = 0;
  let totalAssetsCost = 0;
  const assetValues = {
    usd: 0,
    eur: 0,
    gold: 0,
    stocks: 0,
    realestate: 0,
    certificates: 0,
    other: 0
  };

  (st.assets || []).forEach((asset) => {
    let currentUnitPrice = Number(asset.unitPrice || 0);
    if (asset.category === "usd") currentUnitPrice = Number(st.rates?.usd || 0);
    if (asset.category === "eur") currentUnitPrice = Number(st.rates?.eur || 0);
    if (asset.category === "gold") {
      currentUnitPrice = getCalculatedGoldRate(asset.karat || "24k", st);
    }

    const qty = Number(asset.quantity || 0);
    const val = rBase(qty * currentUnitPrice);
    const purchasePrice = (asset.purchasePrice !== undefined && asset.purchasePrice !== null && asset.purchasePrice !== "")
      ? Number(asset.purchasePrice)
      : ((asset.unitPrice !== undefined && asset.unitPrice !== null && asset.unitPrice !== "") ? Number(asset.unitPrice) : currentUnitPrice);
    totalAssetsCost = rBase(totalAssetsCost + (qty * purchasePrice));

    totalAssetsValue = rBase(totalAssetsValue + val);
    if (assetValues[asset.category] !== undefined) {
      assetValues[asset.category] = rBase(assetValues[asset.category] + val);
    } else {
      assetValues.other = rBase(assetValues.other + val);
    }
  });

  // Active Bank & Investment Certificates
  let certsPrincipalTotal = 0;
  let certMonthlyYieldTotal = 0;
  let certAnnualYieldTotal = 0;
  const todayStr = typeof getLocalTodayStr === "function" ? getLocalTodayStr() : new Date().toISOString().slice(0, 10);
  (st.certificates || []).forEach((cert) => {
    if (cert.status === "redeemed") return;
    const certCurr = cert.currency || baseCurr;
    let fxMultiplier = 1;
    if (certCurr !== baseCurr) {
      if (certCurr === "USD") fxMultiplier = Number(st.rates?.usd) || 1;
      else if (certCurr === "EUR") fxMultiplier = Number(st.rates?.eur) || 1;
    }
    const basePrincipal = rBase(Number(cert.principal || 0) * fxMultiplier);
    certsPrincipalTotal = rBase(certsPrincipalTotal + basePrincipal);
    assetValues.certificates = rBase(assetValues.certificates + basePrincipal);
    totalAssetsValue = rBase(totalAssetsValue + basePrincipal);
    totalAssetsCost = rBase(totalAssetsCost + basePrincipal);

    const metrics = typeof getCertificateMetrics === "function" ? getCertificateMetrics(cert, todayStr) : null;
    if (metrics) {
      certMonthlyYieldTotal = rBase(certMonthlyYieldTotal + (metrics.monthlyYield * fxMultiplier));
      certAnnualYieldTotal = rBase(certAnnualYieldTotal + (metrics.annualYield * fxMultiplier));
    }
  });

  // Debts & Installments Net Impact (Excludes doubtful receivables from Net Worth)
  let totalOwedByMe = 0;
  let totalOwedToMe = 0;
  let totalDoubtfulReceivables = 0;
  (st.debts || []).forEach((d) => {
    const rem = Math.max(0, rBase(Number(d.totalAmount || 0) - Number(d.paidAmount || 0)));
    if (d.direction === "owed_to_me") {
      if (d.doubtful) totalDoubtfulReceivables = rBase(totalDoubtfulReceivables + rem);
      else totalOwedToMe = rBase(totalOwedToMe + rem);
    } else {
      totalOwedByMe = rBase(totalOwedByMe + rem);
    }
  });

  const totalNetWorth = rBase(liquidCash + totalAssetsValue + totalOwedToMe - totalOwedByMe);

  // Month-over-Month (MoM) Insights Calculation
  const nowDate = new Date();
  const curYM = isPeriodFiltered ? selectedPeriod : getLocalTodayStr(nowDate).slice(0, 7);
  const [cy, cm] = curYM.split("-").map(Number);
  const prevDateObj = new Date(cy, (cm || 1) - 2, 1);
  const prevYM = `${prevDateObj.getFullYear()}-${String(prevDateObj.getMonth() + 1).padStart(2, "0")}`;

  const sumByMonth = (list, ym, pred = () => true) =>
    sumBase(list.filter(i => (i.date || "").startsWith(ym) && pred(i)).map(i => Number(i.amount || 0)));

  const curMoInc = sumByMonth(personalIncomes, curYM, i => i.entryKind !== "capital_transfer");
  const prevMoInc = sumByMonth(personalIncomes, prevYM, i => i.entryKind !== "capital_transfer");
  const curMoExp = sumByMonth(personalObligations, curYM, o => o.entryKind !== "capital_transfer");
  const prevMoExp = sumByMonth(personalObligations, prevYM, o => o.entryKind !== "capital_transfer");

  const calcOnlineMo = (ym) => {
    const cRev = sumByMonth(creatorTx, ym, t => t.flow === "revenue" && t.status !== "pending");
    const cExp = sumByMonth(creatorTx, ym, t => t.flow === "expense" && t.status !== "pending");
    const fRev = sumByMonth(freelanceTx, ym, t => t.flow === "income" && t.status !== "pending");
    const fExp = sumByMonth(freelanceTx, ym, t => t.flow === "expense" && t.status !== "pending");
    let pRev = 0;
    freelanceProjects.forEach(p => { pRev += sumByMonth(p.payments || [], ym); });
    return rBase((cRev - cExp) + (fRev + pRev - fExp));
  };
  const curMoOnline = calcOnlineMo(curYM);
  const prevMoOnline = calcOnlineMo(prevYM);

  const pctDelta = (cur, prev) => (prev > 0 ? (((cur - prev) / prev) * 100) : null);
  const incomeMoM = pctDelta(curMoInc, prevMoInc);
  const obligationsMoM = pctDelta(curMoExp, prevMoExp);
  const onlineMoM = pctDelta(curMoOnline, prevMoOnline);

  // Financial Health Intelligence Indicators (True operating savings ratio)
  const savingsBase = operatingPersonalIncome > 0 ? operatingPersonalIncome : personalIncome;
  const savingsRate = savingsBase > 0 ? ((operatingPersonalNet / savingsBase) * 100) : 0;

  // Monthly Budget Cap always evaluates strictly against operating consumption in active/target month
  const targetBudgetMonth = curYM;
  const budgetPeriodObligations = curMoExp;

  const operatingAllTimeObs = personalObligations.filter(o => o.entryKind !== "capital_transfer");
  const distinctObligationMonths = new Set(
    operatingAllTimeObs.map(o => (o.date || "").slice(0, 7)).filter(Boolean)
  ).size;
  const allTimeOperatingBurn = sumBase(operatingAllTimeObs.map(o => Number(o.amount || 0)));
  const avgMonthlyBurn = distinctObligationMonths > 0
    ? (allTimeOperatingBurn / distinctObligationMonths)
    : operatingPersonalObligations;
  const monthlyBurn = operatingPersonalObligations > 0 ? operatingPersonalObligations : avgMonthlyBurn;

  let runwayMonths = null;
  if (monthlyBurn > 0) {
    const rawRunway = liquidCash / monthlyBurn;
    runwayMonths = rawRunway < 0 ? -1 : rawRunway;
  } else if (liquidCash > 0) {
    runwayMonths = 999;
  } else if (liquidCash < 0) {
    runwayMonths = -1;
  } else {
    runwayMonths = null;
  }

  const fxStaleDays = getFxRateStalenessDays(st.rates, todayStr);

  return {
    personalIncome,
    personalObligations: personalObligationsAmt,
    personalNet,
    operatingPersonalIncome,
    operatingPersonalObligations,
    operatingPersonalNet,
    budgetPeriodObligations,
    targetBudgetMonth,
    allTimePersonalIncome,
    allTimePersonalObligations,
    allTimePersonalNet,
    allTimeCreatorRev,
    allTimeCreatorExp,
    allTimeCreatorNet,
    allTimeFreelanceRev,
    allTimeFreelanceExp,
    allTimeFreelanceNet,
    allTimeOnlineNet,
    creatorRev,
    creatorExp,
    creatorNet,
    freelanceRev,
    freelanceExp,
    freelanceNet,
    onlineNet,
    liquidCash,
    periodLiquidCash,
    earmarkedGoalsCash,
    freeLiquidCash,
    accountBalances,
    totalAssetsValue,
    totalAssetsCost,
    assetValues,
    certsPrincipalTotal,
    certMonthlyYieldTotal,
    certAnnualYieldTotal,
    totalNetWorth,
    savingsRate,
    runwayMonths,
    totalOwedByMe,
    totalOwedToMe,
    totalDoubtfulReceivables,
    creatorPendingRev,
    freelancePendingRev,
    incomeMoM,
    obligationsMoM,
    onlineMoM,
    fxStaleDays
  };
}

if (typeof window !== "undefined") {
  window.PureTechWallet = window.PureTechWallet || {};
  window.PureTechWallet.math = {
    sortByDateDesc,
    getCalculatedGoldRate,
    getFxRateStalenessDays,
    computeAccountBalances,
    calculateFinancials
  };
}
