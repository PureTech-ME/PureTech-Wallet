/**
 * PureTech Wallet - Quick Recurring Templates & Standalone Freelance PDF Invoice Generator
 */

function renderQuickTemplatesBar() {
  const listEl = document.getElementById("quickTemplatesList");
  if (!listEl) return;
  const tpls = appState?.quickTemplates || [];
  const dict = i18n[appState?.settings?.lang || "ar"] || i18n.en;

  if (tpls.length === 0) {
    listEl.innerHTML = `<span class="text-[11px] text-subink">${escapeHtml(
      dict.tpl_empty || tr('احفظ مصروفاتك أو مداخيلك المتكررة (كالإيجار والإنترنت) لتسجيلها لاحقاً بضغطة واحدة.', 'Save recurring bills or salaries for 1-tap logging.', 'Guarda pagos recurrentes para registrarlos en un toque.')
    )}</span>`;
    return;
  }

  const baseCurr = appState?.settings?.currency || "EGP";
  listEl.innerHTML = tpls.map(t => {
    const isInc = t.kind === "income";
    const tCurr = t.currency && t.currency !== "BASE" ? t.currency : baseCurr;
    return `
      <div class="inline-flex items-center rounded-xl border ${isInc ? 'bg-positive-soft text-positive' : 'bg-well border-hairline text-ink'} text-xs overflow-hidden">
        <button type="button" data-action="run-template" data-id="${escapeHtml(t.id)}" class="px-3 py-1.5 flex items-center gap-1.5 font-bold hover:opacity-85 transition-opacity">
          <i class="fa-solid ${isInc ? 'fa-plus' : 'fa-bolt'} text-[10px] ${isInc ? 'text-positive' : 'text-copper'}" aria-hidden="true"></i>
          <span>${escapeHtml(t.title)}</span>
          <span class="font-mono text-[11px] opacity-85 blur-sensitive">${formatForeignMoney(t.amount, tCurr)}</span>
        </button>
        <button type="button" data-action="delete-template" data-id="${escapeHtml(t.id)}" aria-label="${escapeHtml(dict.aria_delete_item || 'Delete template')}" class="px-2 py-1.5 border-s border-hairline/70 text-subink hover:text-negative transition-colors">
          <i class="fa-solid fa-xmark text-[10px]" aria-hidden="true"></i>
        </button>
      </div>
    `;
  }).join("");
}

async function executeQuickTemplate(tplId) {
  const tpl = (appState?.quickTemplates || []).find(t => t.id === tplId);
  if (!tpl) return;
  const isIncome = tpl.kind === "income";
  const baseCurr = appState?.settings?.currency || "USD";
  const rBase = (v) => (typeof roundCurrency === "function" ? roundCurrency(v, baseCurr) : Number(Number(v || 0).toFixed(2)));
  const rawAmt = Number(tpl.amount || 0);
  if (rawAmt <= 0) return;

  let finalBaseAmt = rBase(rawAmt);
  let foreignAmount = null;
  let exchangeRate = 1;
  let currency = baseCurr;
  const tplCurr = (tpl.currency && tpl.currency !== "BASE") ? tpl.currency : baseCurr;
  if ((tplCurr === "USD" || tplCurr === "EUR") && tplCurr !== baseCurr) {
    currency = tplCurr;
    exchangeRate = tplCurr === "USD" ? (Number(appState.rates?.usd) || 1) : (Number(appState.rates?.eur) || 1);
    foreignAmount = rBase(rawAmt);
    finalBaseAmt = rBase(rawAmt * exchangeRate);
  }

  const todayStr = getLocalTodayStr();
  const item = {
    id: generateUniqueId(isIncome ? "inc" : "exp"),
    title: tpl.title,
    amount: finalBaseAmt,
    date: todayStr,
    category: tpl.category || "other",
    currency,
    foreignAmount,
    exchangeRate,
    accountId: tpl.accountId || undefined
  };

  if (isIncome) {
    appState.personalIncomes.unshift(item);
    if (tpl.category === "salary") appState.settings.lastSalaryAckMonth = todayStr.slice(0, 7);
  } else {
    appState.personalObligations.unshift(item);
  }

  await persistState();
  trackOperationAndRemind?.();
  renderAll();
  showToast(`${tr('تم تسجيل القالب:', 'Logged:', 'Registrado:')} ${tpl.title} (${formatMoney(finalBaseAmt)})`);
}

function buildFreelanceInvoiceHtml(prj, meta) {
  const pCurr = prj.currency || appState?.settings?.currency || "USD";
  const payments = prj.payments || [];
  const collectedAgreed = payments.reduce((s, p) => s + Number(p.agreedEquivalent || 0), 0);
  const remainingAgreed = Math.max(0, Number(prj.agreedAmount || 0) - collectedAgreed);
  const dict = i18n[appState?.settings?.lang || "ar"] || i18n.en;
  const fmtCurr = (val) => formatForeignMoney(val, pCurr, true);

  const paymentRows = payments.length > 0
    ? payments.map((pmt, idx) => `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #D9EAE7;">${idx + 1}</td>
        <td style="padding:8px;border-bottom:1px solid #D9EAE7;font-family:monospace;">${escapeHtml(pmt.date || "")}</td>
        <td style="padding:8px;border-bottom:1px solid #D9EAE7;">${escapeHtml(pmt.note || dict.inv_milestone_default || "Milestone Payment")}</td>
        <td style="padding:8px;border-bottom:1px solid #D9EAE7;text-align:end;font-family:monospace;font-weight:700;">${escapeHtml(fmtCurr(pmt.agreedEquivalent || 0))}</td>
      </tr>
    `).join("")
    : `<tr><td colspan="4" style="padding:12px;text-align:center;color:#3F5356;">${escapeHtml(dict.inv_no_payments || "No payments recorded yet.")}</td></tr>`;

  return `
    <div style="font-family:'Readex Pro','DM Sans',system-ui,sans-serif;color:#0F2426;max-width:780px;margin:0 auto;padding:24px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0F766E;padding-bottom:16px;margin-bottom:20px;gap:16px;flex-wrap:wrap;">
        <div>
          <h1 style="margin:0;font-size:22px;font-weight:700;color:#0F766E;">${escapeHtml(dict.inv_doc_title || "INVOICE / STATEMENT OF ACCOUNT")}</h1>
          <p style="margin:4px 0 0;font-size:13px;font-weight:600;">${escapeHtml(meta.issuer || "Freelancer")}</p>
        </div>
        <div style="text-align:end;font-family:monospace;font-size:12px;">
          <div><strong>${escapeHtml(dict.inv_number_label || "Invoice #")}:</strong> ${escapeHtml(meta.invoiceNumber)}</div>
          <div><strong>${escapeHtml(dict.inv_date_label || "Issue Date")}:</strong> ${escapeHtml(meta.issueDate)}</div>
          ${meta.dueDate ? `<div><strong>${escapeHtml(dict.inv_due_label || "Due Date")}:</strong> ${escapeHtml(meta.dueDate)}</div>` : ''}
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;background:#F4F8F7;padding:14px;border-radius:10px;border:1px solid #CDDFDB;margin-bottom:20px;font-size:12px;">
        <div>
          <div style="color:#3F5356;font-size:11px;margin-bottom:4px;">${escapeHtml(dict.inv_bill_to || "Bill To / Client")}:</div>
          <div style="font-weight:700;font-size:14px;">${escapeHtml(meta.clientName || prj.title)}</div>
        </div>
        <div>
          <div style="color:#3F5356;font-size:11px;margin-bottom:4px;">${escapeHtml(dict.inv_project_label || "Project / Scope")}:</div>
          <div style="font-weight:700;font-size:14px;">${escapeHtml(prj.title)}</div>
          ${prj.description ? `<div style="color:#3F5356;margin-top:2px;">${escapeHtml(prj.description)}</div>` : ''}
        </div>
      </div>

      <table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:20px;">
        <thead>
          <tr style="background:#E6F0EE;text-align:start;">
            <th style="padding:8px;border-bottom:2px solid #0F766E;">#</th>
            <th style="padding:8px;border-bottom:2px solid #0F766E;">${escapeHtml(dict.modal_tx_date || "Date")}</th>
            <th style="padding:8px;border-bottom:2px solid #0F766E;">${escapeHtml(dict.inv_description_col || "Description")}</th>
            <th style="padding:8px;border-bottom:2px solid #0F766E;text-align:end;">${escapeHtml(dict.modal_tx_amount || "Amount")}</th>
          </tr>
        </thead>
        <tbody>${paymentRows}</tbody>
      </table>

      <div style="display:flex;justify-content:flex-end;margin-bottom:20px;">
        <div style="min-width:260px;background:#F4F8F7;border:1px solid #CDDFDB;border-radius:10px;padding:12px;font-size:12px;">
          <div style="display:flex;justify-content:space-between;padding:4px 0;">
            <span>${escapeHtml(dict.inv_contract_total || "Agreed Contract Total")}:</span>
            <strong style="font-family:monospace;">${escapeHtml(fmtCurr(prj.agreedAmount))}</strong>
          </div>
          <div style="display:flex;justify-content:space-between;padding:4px 0;color:#047857;">
            <span>${escapeHtml(dict.inv_total_paid || "Total Paid")}:</span>
            <strong style="font-family:monospace;">-${escapeHtml(fmtCurr(collectedAgreed))}</strong>
          </div>
          <div style="display:flex;justify-content:space-between;padding:8px 0 2px;margin-top:6px;border-top:2px solid #0F766E;font-size:14px;color:#9A3412;">
            <strong>${escapeHtml(dict.inv_balance_due || "Balance Due")}:</strong>
            <strong style="font-family:monospace;">${escapeHtml(fmtCurr(remainingAgreed))}</strong>
          </div>
        </div>
      </div>

      ${meta.notes ? `<div style="border-top:1px solid #CDDFDB;padding-top:12px;font-size:11px;color:#3F5356;"><strong>${escapeHtml(dict.inv_notes_label || "Payment Notes")}:</strong> ${escapeHtml(meta.notes)}</div>` : ''}
    </div>
  `;
}

function openFreelanceInvoiceModal(prjId) {
  const prj = (appState?.freelanceProjects || []).find(p => p.id === prjId);
  const modal = document.getElementById("invoiceModal");
  if (!prj || !modal) return;

  const todayStr = getLocalTodayStr();
  document.getElementById("invProjectId").value = prj.id;
  document.getElementById("invNumberInput").value = `INV-${todayStr.replace(/-/g, "").slice(2)}-${String(prj.id || "").slice(-4).toUpperCase()}`;
  document.getElementById("invIssuerInput").value = appState?.settings?.freelanceRole || "PureTech Freelancer";
  document.getElementById("invClientInput").value = prj.title || "";
  document.getElementById("invIssueDateInput").value = todayStr;
  document.getElementById("invDueDateInput").value = "";
  document.getElementById("invNotesInput").value = "";

  const previewEl = document.getElementById("invoiceLiveSummary");
  if (previewEl) {
    const pCurr = prj.currency || appState?.settings?.currency || "USD";
    const collected = (prj.payments || []).reduce((s, p) => s + Number(p.agreedEquivalent || 0), 0);
    const rem = Math.max(0, Number(prj.agreedAmount || 0) - collected);
    previewEl.textContent = `${prj.title} · ${tr('المتبقي:', 'Due:', 'Saldo:')} ${formatForeignMoney(rem, pCurr, true)}`;
  }

  openAccessibleModal(modal, document.getElementById("invClientInput"));
}

function printFreelanceClientInvoice() {
  const prjId = document.getElementById("invProjectId")?.value;
  const prj = (appState?.freelanceProjects || []).find(p => p.id === prjId);
  const sheet = document.getElementById("printInvoiceSheet");
  if (!prj || !sheet) return;

  const meta = {
    invoiceNumber: (document.getElementById("invNumberInput")?.value || "INV-001").trim(),
    issuer: (document.getElementById("invIssuerInput")?.value || "").trim(),
    clientName: (document.getElementById("invClientInput")?.value || "").trim(),
    issueDate: document.getElementById("invIssueDateInput")?.value || getLocalTodayStr(),
    dueDate: document.getElementById("invDueDateInput")?.value || "",
    notes: (document.getElementById("invNotesInput")?.value || "").trim()
  };

  sheet.innerHTML = buildFreelanceInvoiceHtml(prj, meta);
  closeAccessibleModal(document.getElementById("invoiceModal"));
  document.body.classList.add("printing-invoice");

  const cleanup = () => {
    document.body.classList.remove("printing-invoice");
  };
  window.addEventListener("afterprint", cleanup, { once: true });
  setTimeout(() => {
    window.print();
    setTimeout(cleanup, 3500);
  }, 150);
}

if (typeof window !== "undefined") {
  window.PureTechWallet = window.PureTechWallet || {};
  window.PureTechWallet.templatesPdf = {
    renderQuickTemplatesBar,
    executeQuickTemplate,
    buildFreelanceInvoiceHtml,
    openFreelanceInvoiceModal,
    printFreelanceClientInvoice
  };
}
