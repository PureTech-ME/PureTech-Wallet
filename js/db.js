/**
 * PureTech Wallet - Local Database Engine (IndexedDB Primary + Safe LocalStorage) & Sample State
 */

const DB_NAME = "PureTechWalletDB";
const DB_VERSION = 1;
const STORE_NAME = "state_store";
const STORAGE_KEY = "puretech_wallet_state_v1";
const SETTINGS_KEY = "puretech_wallet_settings_v1";

let dbInstance = null;

const VALID_CURRENCIES = new Set(["USD", "EUR", "EGP", "SAR", "AED", "KWD", "QAR", "OMR", "TND", "MAD", "TRY", "GEL"]);
const THREE_DECIMAL_CURRENCIES = new Set(["KWD", "OMR", "BHD"]);

function getCurrencyDecimals(curr = "USD") {
  return THREE_DECIMAL_CURRENCIES.has(String(curr || "").toUpperCase()) ? 3 : 2;
}

function roundCurrency(val, curr = "USD") {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  const dec = getCurrencyDecimals(curr);
  const factor = Math.pow(10, dec);
  const adjusted = num >= 0 ? (num * factor + 1e-9) : (num * factor - 1e-9);
  return Math.round(adjusted) / factor;
}

function toMinorUnits(val, curr = "USD") {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  const factor = Math.pow(10, getCurrencyDecimals(curr));
  return Math.round((num + (num >= 0 ? 1e-9 : -1e-9)) * factor);
}

function fromMinorUnits(minor, curr = "USD") {
  const num = Number(minor);
  if (!Number.isFinite(num)) return 0;
  const factor = Math.pow(10, getCurrencyDecimals(curr));
  return num / factor;
}

function sumCurrencyValues(values, curr = "USD") {
  if (!Array.isArray(values) || values.length === 0) return 0;
  let totalMinor = 0;
  for (let i = 0; i < values.length; i++) {
    totalMinor += toMinorUnits(values[i], curr);
  }
  return fromMinorUnits(totalMinor, curr);
}

// توليد معرف فريد آمن يمنع التصادم حتى عند الإضافة السريعة أو الاستيراد
function generateUniqueId(prefix = "id") {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

// تشفير رمز الـ PIN بخوارزمية SHA-256 (للتوافق الخلفي مع الحسابات القديمة)
async function hashPinCode(pin) {
  const clean = String(pin || "").trim();
  if (!clean) return "";
  if (/^[a-f0-9]{64}$/i.test(clean) || clean.startsWith("pbkdf2_v2$")) return clean;
  const salted = `puretech_v7_salt_${clean}`;
  try {
    if (typeof crypto !== "undefined" && crypto.subtle && crypto.subtle.digest) {
      const msgBuffer = new TextEncoder().encode(salted);
      const hashBuffer = await crypto.subtle.digest("SHA-256", msgBuffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
    }
  } catch (e) {
    // fallback if non-secure context
  }
  let h1 = 0xdeadbeef ^ salted.length, h2 = 0x41c6ce57 ^ salted.length;
  for (let i = 0, ch; i < salted.length; i++) {
    ch = salted.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(64, "0");
}

// تشفير قوي بـ Salt عشوائي و PBKDF2-HMAC-SHA256 لرموز المرور الجديدة
async function createSaltedPinHash(pin) {
  const clean = String(pin || "").trim();
  if (!clean) return "";
  try {
    if (typeof crypto !== "undefined" && crypto.subtle && crypto.getRandomValues) {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const saltHex = Array.from(salt).map(b => b.toString(16).padStart(2, "0")).join("");
      const keyMat = await crypto.subtle.importKey("raw", new TextEncoder().encode(clean), "PBKDF2", false, ["deriveBits"]);
      const bits = await crypto.subtle.deriveBits(
        { name: "PBKDF2", salt, iterations: 150000, hash: "SHA-256" },
        keyMat,
        256
      );
      const hashHex = Array.from(new Uint8Array(bits)).map(b => b.toString(16).padStart(2, "0")).join("");
      return `pbkdf2_v2$${saltHex}$${hashHex}`;
    }
  } catch (e) {
    // Fallback to SHA-256 if deriveBits unavailable
  }
  return hashPinCode(clean);
}

function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyPinCode(enteredPin, storedCode) {
  const clean = String(enteredPin || "").trim();
  const stored = String(storedCode || "").trim();
  if (!clean || !stored) return false;

  if (stored.startsWith("pbkdf2_v2$")) {
    const parts = stored.split("$");
    if (parts.length !== 3) return false;
    const saltHex = parts[1];
    const expectedHex = parts[2];
    if (!/^[a-f0-9]+$/i.test(saltHex) || saltHex.length % 2 !== 0) return false;
    try {
      const saltBytes = new Uint8Array(saltHex.match(/.{2}/g).map(h => parseInt(h, 16)));
      const keyMat = await crypto.subtle.importKey("raw", new TextEncoder().encode(clean), "PBKDF2", false, ["deriveBits"]);
      const bits = await crypto.subtle.deriveBits(
        { name: "PBKDF2", salt: saltBytes, iterations: 150000, hash: "SHA-256" },
        keyMat,
        256
      );
      const derivedHex = Array.from(new Uint8Array(bits)).map(b => b.toString(16).padStart(2, "0")).join("");
      return constantTimeEqual(derivedHex, expectedHex);
    } catch (e) {
      return false;
    }
  }

  const legacyHash = await hashPinCode(clean);
  return constantTimeEqual(clean, stored) || constantTimeEqual(legacyHash, stored);
}

// دالة مساعدة للحصول على التاريخ المحلي بصيغة YYYY-MM-DD بدقة دون انزياح التوقيت العالمي UTC
function getLocalTodayStr(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

// الكشف الذكي عن لغة جهاز المتصفح (الإنجليزية عالمياً، العربية لأجهزة الناطقين بالعربية، والإسبانية)
function detectInitialLanguage() {
  try {
    if (typeof navigator !== "undefined" && navigator.language) {
      const navLang = navigator.language.toLowerCase();
      if (navLang.startsWith("ar")) return "ar";
      if (navLang.startsWith("es")) return "es";
    }
  } catch (e) {
    // fallback
  }
  return "en"; // الإنجليزية هي الافتراضية عالمياً
}

// الحالة الابتدائية النظيفة تماماً للمستخدم الجديد (خالية 100% من أي بيانات وهمية)
function getDefaultCleanState() {
  const initialLang = detectInitialLanguage();
  const isAr = initialLang === "ar";
  const isEs = initialLang === "es";

  return {
    isDemoMode: false,
    settings: {
      lang: initialLang,
      currency: "USD",
      includeOnline: true,
      autoSyncRates: true,
      freelanceRole: isAr 
        ? "مهندس برمجيات / عمل حر" 
        : (isEs ? "Ingeniero de Software / Freelance" : "Software Engineer / Freelancer"),
      privacyMode: false,
      theme: "dark",
      pinEnabled: false,
      pinCode: "",
      paydayDay: 27,
      lastSalaryAckMonth: "",
      lastSalarySnoozeDate: "",
      pwaAlertsEnabled: false
    },
    rates: {
      usd: 1.00,
      eur: 1.08,
      gold: 85,
      lastSyncDate: "",
      lastSyncTime: ""
    },
    personalIncomes: [],
    personalObligations: [],
    assets: [],
    certificates: [],
    channels: [],
    creatorTransactions: [],
    freelanceCats: {
      income: isAr 
        ? ["تطوير برمجيات ومواقع", "تصميم واجهات UI/UX", "استشارات ودعم تقني", "عقود عمل حر بالساعة"]
        : (isEs 
            ? ["Desarrollo de Software y Web", "Diseño UI/UX", "Consultoría y Soporte Técnico", "Contratos Freelance por Hora"]
            : ["Software & Web Development", "UI/UX Design", "Consulting & Tech Support", "Hourly Freelance Contracts"]),
      expense: isAr
        ? ["استضافة وسيرفرات سحابية", "اشتراكات برمجيات وذكاء اصطناعي", "عمولات منصات العمل الحر", "معدات وتراخيص"]
        : (isEs
            ? ["Hosting y Servidores Cloud", "Suscripciones de Software e IA", "Comisiones de Plataformas Freelance", "Equipamiento y Licencias"]
            : ["Cloud Hosting & Servers", "Software & AI Subscriptions", "Freelance Platform Fees", "Hardware & Licenses"])
    },
    customPersonalCats: {
      income: isAr
        ? ["مكافآت وحوافز", "عوائد استثمارات", "أعمال إضافية", "أخرى"]
        : (isEs
            ? ["Bonos e Incentivos", "Rendimientos de Inversión", "Trabajos Adicionales", "Otros"]
            : ["Bonuses & Incentives", "Investment Returns", "Side Gigs", "Other"]),
      expense: isAr
        ? ["فواتير وخدمات منزلية", "أقساط والتزامات تمويلية", "رعاية صحية وتأمين", "تعليم وتدريب", "صيانة ومواصلات"]
        : (isEs
            ? ["Facturas y Servicios del Hogar", "Cuotas y Compromisos Financieros", "Salud y Seguros", "Educación y Formación", "Mantenimiento y Transporte"]
            : ["Bills & Utilities", "Installments & Loan Payments", "Healthcare & Insurance", "Education & Training", "Maintenance & Transport"])
    },
    monthlyBudget: {
      enabled: false,
      amount: 0
    },
    debts: [],
    savingsGoals: [],
    freelanceProjects: [],
    freelanceTransactions: []
  };
}


// القواميس الافتراضية للمسمى الوظيفي والتصنيفات المبدئية لترجمتها تلقائياً عند تغيير اللغة إذا لم يعدلها المستخدم
const DEFAULT_LOCALIZED_PRESETS = {
  roles: {
    ar: "مهندس برمجيات / عمل حر",
    en: "Software Engineer / Freelancer",
    es: "Ingeniero de Software / Freelance"
  },
  freelanceIncome: {
    ar: ["تطوير برمجيات ومواقع", "تصميم واجهات UI/UX", "استشارات ودعم تقني", "عقود عمل حر بالساعة"],
    en: ["Software & Web Development", "UI/UX Design", "Consulting & Tech Support", "Hourly Freelance Contracts"],
    es: ["Desarrollo de Software y Web", "Diseño UI/UX", "Consultoría y Soporte Técnico", "Contratos Freelance por Hora"]
  },
  freelanceExpense: {
    ar: ["استضافة وسيرفرات سحابية", "اشتراكات برمجيات وذكاء اصطناعي", "عمولات منصات العمل الحر", "معدات وتراخيص"],
    en: ["Cloud Hosting & Servers", "Software & AI Subscriptions", "Freelance Platform Fees", "Hardware & Licenses"],
    es: ["Hosting y Servidores Cloud", "Suscripciones de Software e IA", "Comisiones de Plataformas Freelance", "Equipamiento y Licencias"]
  },
  personalIncome: {
    ar: ["مكافآت وحوافز", "عوائد استثمارات", "أعمال إضافية", "أخرى"],
    en: ["Bonuses & Incentives", "Investment Returns", "Side Gigs", "Other"],
    es: ["Bonos e Incentivos", "Rendimientos de Inversión", "Trabajos Adicionales", "Otros"]
  },
  personalExpense: {
    ar: ["فواتير وخدمات منزلية", "أقساط والتزامات تمويلية", "رعاية صحية وتأمين", "تعليم وتدريب", "صيانة ومواصلات"],
    en: ["Bills & Utilities", "Installments & Loan Payments", "Healthcare & Insurance", "Education & Training", "Maintenance & Transport"],
    es: ["Facturas y Servicios del Hogar", "Cuotas y Compromisos Financieros", "Salud y Seguros", "Educación y Formación", "Mantenimiento y Transporte"]
  }
};

function syncDefaultLocalizedStrings(state, targetLang) {
  if (!state || !["ar", "en", "es"].includes(targetLang)) return;
  const allRoles = Object.values(DEFAULT_LOCALIZED_PRESETS.roles);
  if (allRoles.includes(state.settings?.freelanceRole)) {
    state.settings.freelanceRole = DEFAULT_LOCALIZED_PRESETS.roles[targetLang];
  }

  const translateArrayIfDefault = (arr, presetGroup) => {
    if (!Array.isArray(arr)) return;
    const targetList = presetGroup[targetLang];
    const langs = ["ar", "en", "es"];
    return arr.map((item) => {
      for (const l of langs) {
        const idx = presetGroup[l].indexOf(item);
        if (idx !== -1 && targetList[idx]) {
          return targetList[idx];
        }
      }
      return item;
    });
  };

  if (state.freelanceCats) {
    state.freelanceCats.income = translateArrayIfDefault(state.freelanceCats.income, DEFAULT_LOCALIZED_PRESETS.freelanceIncome);
    state.freelanceCats.expense = translateArrayIfDefault(state.freelanceCats.expense, DEFAULT_LOCALIZED_PRESETS.freelanceExpense);
  }
  if (state.customPersonalCats) {
    state.customPersonalCats.income = translateArrayIfDefault(state.customPersonalCats.income, DEFAULT_LOCALIZED_PRESETS.personalIncome);
    state.customPersonalCats.expense = translateArrayIfDefault(state.customPersonalCats.expense, DEFAULT_LOCALIZED_PRESETS.personalExpense);
  }
}

function getSampleState() {
  return {
    isDemoMode: true,
    settings: {
      lang: "ar",
      currency: "EGP",
      includeOnline: true,
      autoSyncRates: true,
      freelanceRole: "مهندس برمجيات ومصمم واجهات Full-Stack",
      privacyMode: false,
      theme: "dark",
      pinEnabled: false,
      pinCode: "",
      paydayDay: 27,
      lastSalaryAckMonth: "",
      lastSalarySnoozeDate: "",
      pwaAlertsEnabled: false
    },
    rates: {
      usd: 48.50,
      eur: 52.20,
      gold: 3750,
      lastSyncDate: "",
      lastSyncTime: ""
    },
    personalIncomes: [
      { id: "inc-1", title: "راتب شركة التكنولوجيا الأساسي", category: "salary", amount: 45000, date: "2026-11-01" },
      { id: "inc-2", title: "عائد تأجير استوديو عقاري", category: "returns", amount: 12000, date: "2026-11-03" },
      { id: "inc-3", title: "مكافأة إنجاز مشروع سنوي", category: "bonus", amount: 8500, date: "2026-11-05" }
    ],
    personalObligations: [
      { id: "exp-1", title: "إيجار الشقة السكنية", category: "rent", amount: 14000, date: "2026-11-01" },
      { id: "exp-2", title: "قسط السيارة الشهري", category: "loans", amount: 8200, date: "2026-11-02" },
      { id: "exp-3", title: "فواتير الكهرباء والمياه والغاز", category: "bills", amount: 2300, date: "2026-11-03" },
      { id: "exp-4", title: "مشتريات وبقالة البيت الشهرية", category: "groceries", amount: 9500, date: "2026-11-04" },
      { id: "exp-5", title: "تأمين طبي واحتياجات أسرية", category: "health", amount: 3500, date: "2026-11-05" }
    ],
    assets: [
      { id: "ast-1", name: "سيولة نقدية احتياطية (USD Cash)", category: "usd", quantity: 3000, unitPrice: 48.50, purchasePrice: 47.00 },
      { id: "ast-2", name: "سبائك ذهب سويسري عيار 24", category: "gold", karat: "24k", quantity: 50, unitPrice: 3750, purchasePrice: 3500 },
      { id: "ast-5", name: "جنيهات ذهب بي تي سي عيار 21", category: "gold", karat: "21k", quantity: 32, unitPrice: 3281, purchasePrice: 3100 },
      { id: "ast-3", name: "أسهم محفظة تكنولوجيا S&P 500", category: "stocks", quantity: 120, unitPrice: 1850, purchasePrice: 1700 },
      { id: "ast-4", name: "مقدم استثمار عقاري تجاري", category: "realestate", quantity: 1, unitPrice: 450000, purchasePrice: 450000 }
    ],
    certificates: [
      {
        id: "crt-1",
        bankName: "البنك الأهلي المصري",
        name: "الشهادة البلاتينية الثابتة",
        principal: 100000,
        currency: "EGP",
        rateType: "fixed",
        fixedRate: 17,
        yearlyRates: [17, 17, 17],
        startDate: getLocalTodayStr(new Date(Date.now() - 180 * 86400000)),
        maturityDate: getLocalTodayStr(new Date(Date.now() + 915 * 86400000)),
        payoutFreq: "monthly",
        status: "active"
      },
      {
        id: "crt-2",
        bankName: "بنك مصر",
        name: "شهادة استثمارية متدرجة 3 سنوات",
        principal: 60000,
        currency: "EGP",
        rateType: "tiered",
        fixedRate: 19,
        yearlyRates: [19, 17, 15],
        startDate: getLocalTodayStr(new Date(Date.now() - 1085 * 86400000)),
        maturityDate: getLocalTodayStr(new Date(Date.now() + 10 * 86400000)),
        payoutFreq: "annual",
        status: "active"
      }
    ],
    channels: [
      { id: "chn-1", platform: "youtube", name: "@PureTechInsights" },
      { id: "chn-2", platform: "tiktok", name: "@PureTechQuick" }
    ],
    creatorTransactions: [
      { id: "ctx-1", channelId: "chn-1", flow: "revenue", category: "sponsorship", title: "رعاية حلقة أدوات الذكاء الاصطناعي", amount: 22000, date: "2026-11-02" },
      { id: "ctx-2", channelId: "chn-1", flow: "revenue", category: "adsense", title: "أرباح إعلانات أدسنس الشهرية", amount: 16500, date: "2026-11-04" },
      { id: "ctx-3", channelId: "chn-1", flow: "expense", category: "editor", title: "أتعاب مونتاج 4 حلقات يوتيوب", amount: 7000, date: "2026-11-03" },
      { id: "ctx-4", channelId: "chn-1", flow: "expense", category: "thumbnail", title: "تصميم 4 صور مصغرة (Thumbnails)", amount: 1800, date: "2026-11-03" },
      { id: "ctx-5", channelId: "chn-1", flow: "expense", category: "internet", title: "فاتورة ألياف ضوئية فائقة السرعة للرفع", amount: 1200, date: "2026-11-04" },
      { id: "ctx-6", channelId: "chn-2", flow: "revenue", category: "affiliate", title: "عمولات تسويق منتجات تقنية", amount: 5400, date: "2026-11-05" },
      { id: "ctx-7", channelId: "chn-2", flow: "expense", category: "ads", title: "حملة إعلانات ممولة لزيادة المتابعين", amount: 1500, date: "2026-11-05" }
    ],
    freelanceCats: {
      income: ["تطوير مواقع ويب (Web Dev)", "تصميم واجهات UI/UX", "استشارات أداء الأنظمة", "عقد Upwork بالساعة"],
      expense: ["سيرفرات واستضافة Cloud", "اشتراكات AI (OpenAI & Claude)", "عمولات منصات العمل الحر", "رخص أدوات التصميم (Figma)"]
    },
    customPersonalCats: {
      income: ["مكافآت وتكريمات", "عوائد استشارات"],
      expense: ["أقساط وتمويل", "أدوية وعلاج", "تعليم وتدريب", "صيانة سيارة"]
    },
    monthlyBudget: {
      enabled: false,
      amount: 0
    },
    debts: [
      { id: "dbt-1", direction: "owed_by_me", title: "تمويل سيارة (أقساط بنكية)", party: "بنك مصر", totalAmount: 240000, paidAmount: 96000, totalInstallments: 30, paidInstallments: 12, dueDate: "2028-05-01" },
      { id: "dbt-2", direction: "owed_to_me", title: "مستحقات تطوير نظام لمؤسسة", party: "شركة النور للتجارة", totalAmount: 18000, paidAmount: 8000, totalInstallments: 2, paidInstallments: 1, dueDate: "2026-12-01" }
    ],
    savingsGoals: [
      { id: "gol-1", title: "صندوق طوارئ 6 أشهر", targetAmount: 150000, savedAmount: 85000, targetDate: "2027-06-01" },
      { id: "gol-2", title: "شراء معدات تصوير وإضاءة", targetAmount: 45000, savedAmount: 31500, targetDate: "2027-01-15" }
    ],
    freelanceProjects: [
      {
        id: "prj-1",
        title: "برنامج محاسبة متكامل للشركات",
        description: "تطوير نظام فواتير ومخازن متكامل مع تقارير ضريبية",
        agreedAmount: 1000,
        currency: "USD",
        payments: [
          { id: "pmt-1", amount: 9700, currency: "USD", foreignAmount: 200, exchangeRate: 48.50, agreedEquivalent: 200, date: "2026-11-01", note: "دفعة مقدمة عند التعاقد" }
        ]
      }
    ],
    freelanceTransactions: [
      { id: "flx-1", flow: "income", status: "paid", category: "تطوير مواقع ويب (Web Dev)", title: "تسليم المرحلة الأولى لمتجر إلكتروني", amount: 28000, date: "2026-11-02" },
      { id: "flx-2", flow: "income", status: "pending", category: "تصميم واجهات UI/UX", title: "تصميم نظام تصميم (Design System) لتطبيق", amount: 15000, date: "2026-11-04" },
      { id: "flx-3", flow: "expense", status: "paid", category: "اشتراكات AI (OpenAI & Claude)", title: "تجديد باقة نماذج الذكاء الاصطناعي", amount: 1950, date: "2026-11-03" },
      { id: "flx-4", flow: "expense", status: "paid", category: "سيرفرات واستضافة Cloud", title: "استضافة السيرفرات السحابية وقواعد البيانات", amount: 2400, date: "2026-11-04" }
    ]
  };
}

// طلب الحماية ضد مسح المتصفح التلقائي للبيانات
async function requestPersistentStorage() {
  if (navigator.storage && navigator.storage.persist) {
    try {
      const isPersisted = await navigator.storage.persisted();
      if (!isPersisted) {
        const granted = await navigator.storage.persist();
        console.log(`[Storage] Persistent storage granted: ${granted}`);
      }
    } catch (e) {
      console.warn("[Storage] Persistent storage request error:", e);
    }
  }
}

// حساب مقاييس وعوائد الشهادة البنكية أو الاستثمارية بدقة (ثابتة أو متغيرة سنوياً)
function getCertificateMetrics(cert, todayStr = getLocalTodayStr()) {
  if (!cert || typeof cert !== "object") return null;
  const principal = Math.max(0, Number(cert.principal || 0));
  const rateType = cert.rateType === "tiered" ? "tiered" : "fixed";
  const yearlyRates = Array.isArray(cert.yearlyRates) && cert.yearlyRates.length > 0
    ? cert.yearlyRates.map(r => Math.max(0, Math.min(100, Number(r || 0))))
    : [Math.max(0, Math.min(100, Number(cert.fixedRate || 0)))];
  const fixedRate = Math.max(0, Math.min(100, Number(cert.fixedRate || yearlyRates[0] || 0)));

  const parseYmdUtc = (ymd) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(ymd || ""))) return null;
    const [y, m, d] = ymd.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };

  const msToday = parseYmdUtc(todayStr) ?? Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
  const msStart = parseYmdUtc(cert.startDate) ?? msToday;
  const msEnd = parseYmdUtc(cert.maturityDate) ?? (msStart + 365 * 86400000);

  const dayMs = 86400000;
  const totalDays = Math.max(1, Math.round((msEnd - msStart) / dayMs));
  const elapsedDays = Math.max(0, Math.round((msToday - msStart) / dayMs));
  const daysUntilMaturity = Math.round((msEnd - msToday) / dayMs);
  const progressPct = Math.max(0, Math.min(100, Math.round((elapsedDays / totalDays) * 100)));

  let currentYearIdx = 0;
  if (msStart <= msToday) {
    const startParts = String(cert.startDate || todayStr).split("-").map(Number);
    const curParts = String(todayStr).split("-").map(Number);
    let fullYears = curParts[0] - startParts[0];
    if (curParts[1] < startParts[1] || (curParts[1] === startParts[1] && curParts[2] < startParts[2])) {
      fullYears -= 1;
    }
    currentYearIdx = Math.max(0, fullYears);
  }

  const effectiveIdx = Math.min(currentYearIdx, Math.max(0, yearlyRates.length - 1));
  const currentAnnualRate = rateType === "tiered" ? yearlyRates[effectiveIdx] : fixedRate;
  const annualYield = (principal * currentAnnualRate) / 100;
  const monthlyYield = annualYield / 12;

  let projectedTotalInterest = 0;
  const approxYears = Math.max(1, Math.round(totalDays / 365));
  if (rateType === "tiered") {
    for (let y = 0; y < approxYears; y++) {
      const r = yearlyRates[Math.min(y, yearlyRates.length - 1)];
      projectedTotalInterest += (principal * r) / 100;
    }
  } else {
    projectedTotalInterest = (principal * fixedRate / 100) * (totalDays / 365);
  }

  let computedStatus = "active";
  if (cert.status === "redeemed") computedStatus = "redeemed";
  else if (daysUntilMaturity <= 0) computedStatus = "matured";
  else if (daysUntilMaturity <= 14) computedStatus = "maturing_soon";

  return {
    principal,
    rateType,
    fixedRate,
    yearlyRates,
    currentYearNumber: currentYearIdx + 1,
    currentAnnualRate,
    annualYield,
    monthlyYield,
    projectedTotalInterest,
    daysUntilMaturity,
    totalDays,
    progressPct,
    computedStatus
  };
}

// تدقيق وتطهير البيانات لمنع الثغرات أو إدخال عناصر مشوهة من ملفات الـ JSON
function sanitizeState(raw) {
  const def = getDefaultCleanState();
  if (!raw || typeof raw !== "object") return def;

  const cleanString = (val, fallback = "") => {
    if (typeof val === "string") return val.trim().slice(0, 500);
    if (typeof val === "number" && !isNaN(val)) return String(val).trim();
    return fallback;
  };
  const cleanId = (val, fallback = "") => cleanString(val, fallback).replace(/[^a-zA-Z0-9_-]/g, "");
  const cleanNumber = (val, fallback = 0, min = 0) => {
    const num = Number(val);
    return (Number.isFinite(num) && num >= min) ? num : fallback;
  };
  const cleanIsoCurrency = (val, fallback = "") => {
    const c = cleanString(val).toUpperCase();
    if (!c) return fallback;
    return (VALID_CURRENCIES.has(c) || /^[A-Z]{3}$/.test(c)) ? c : fallback;
  };
  const cleanDate = (val) => {
    if (typeof val === "string" && /^\d{4}-\d{2}-\d{2}$/.test(val.slice(0, 10))) {
      return val.substring(0, 10);
    }
    return getLocalTodayStr();
  };
  const cleanOptionalDate = (val) => {
    if (typeof val === "string" && /^\d{4}-\d{2}-\d{2}/.test(val.trim())) {
      const candidate = val.trim().slice(0, 10);
      return /^\d{4}-\d{2}-\d{2}$/.test(candidate) ? candidate : "";
    }
    return "";
  };

  const sanitizeList = (list, validator) => {
    if (!Array.isArray(list)) return [];
    return list.slice(0, 10000).map(validator).filter(Boolean);
  };

  const cleanIncomes = sanitizeList(raw.personalIncomes, (item, idx) => {
    if (!item || typeof item !== "object") return null;
    const amount = cleanNumber(item.amount, 0, 0);
    const title = cleanString(item.title);
    if (!title || amount <= 0) return null;
    return {
      id: cleanId(item.id, `inc-${Date.now()}-${idx}`),
      title: title || "Income",
      category: cleanString(item.category, "other"),
      amount,
      date: cleanDate(item.date),
      currency: cleanIsoCurrency(item.currency) || undefined,
      foreignAmount: cleanNumber(item.foreignAmount) || undefined,
      exchangeRate: cleanNumber(item.exchangeRate) || undefined
    };
  });

  const cleanObligations = sanitizeList(raw.personalObligations, (item, idx) => {
    if (!item || typeof item !== "object") return null;
    const amount = cleanNumber(item.amount, 0, 0);
    const title = cleanString(item.title);
    if (!title || amount <= 0) return null;
    return {
      id: cleanId(item.id, `exp-${Date.now()}-${idx}`),
      title: title || "Obligation",
      category: cleanString(item.category, "other"),
      amount,
      date: cleanDate(item.date),
      currency: cleanIsoCurrency(item.currency) || undefined,
      foreignAmount: cleanNumber(item.foreignAmount) || undefined,
      exchangeRate: cleanNumber(item.exchangeRate) || undefined,
      linkedDebtId: cleanId(item.linkedDebtId) || undefined
    };
  });

  const cleanAssets = sanitizeList(raw.assets, (item, idx) => {
    if (!item || typeof item !== "object") return null;
    const name = cleanString(item.name);
    if (!name) return null;
    const qty = cleanNumber(item.quantity, 1, 0);
    const unitPrice = cleanNumber(item.unitPrice, 0, 0);
    const purchasePrice = (item.purchasePrice !== undefined && item.purchasePrice !== null && item.purchasePrice !== '') ? cleanNumber(item.purchasePrice, unitPrice, 0) : unitPrice;
    return {
      id: cleanId(item.id, `ast-${Date.now()}-${idx}`),
      name,
      category: cleanString(item.category, "other"),
      quantity: qty,
      unitPrice,
      purchasePrice,
      karat: item.category === "gold" ? (["24k", "21k", "18k"].includes(item.karat) ? item.karat : "24k") : undefined
    };
  });

  const cleanCertificates = sanitizeList(raw.certificates, (item, idx) => {
    if (!item || typeof item !== "object") return null;
    const bankName = cleanString(item.bankName);
    const principal = cleanNumber(item.principal, 0, 0);
    if (!bankName || principal <= 0) return null;
    const rateType = item.rateType === "tiered" ? "tiered" : "fixed";
    const fixedRate = Math.min(100, cleanNumber(item.fixedRate, 0, 0));
    const yearlyRates = Array.isArray(item.yearlyRates)
      ? item.yearlyRates.slice(0, 20).map(r => Math.min(100, cleanNumber(r, 0, 0)))
      : [fixedRate];
    return {
      id: cleanId(item.id, `crt-${Date.now()}-${idx}`),
      bankName,
      name: cleanString(item.name, ""),
      principal,
      currency: cleanIsoCurrency(item.currency, cleanIsoCurrency(raw.settings?.currency, def.settings.currency)),
      rateType,
      fixedRate: rateType === "fixed" ? fixedRate : (yearlyRates[0] || fixedRate),
      yearlyRates: yearlyRates.length > 0 ? yearlyRates : [fixedRate],
      startDate: cleanDate(item.startDate),
      maturityDate: cleanDate(item.maturityDate || item.startDate),
      payoutFreq: ["monthly", "quarterly", "annual", "maturity"].includes(item.payoutFreq) ? item.payoutFreq : "monthly",
      status: item.status === "redeemed" ? "redeemed" : "active"
    };
  });

  const cleanChannels = sanitizeList(raw.channels, (item, idx) => {
    if (!item || typeof item !== "object") return null;
    const name = cleanString(item.name);
    if (!name) return null;
    return {
      id: cleanId(item.id, `chn-${Date.now()}-${idx}`),
      platform: cleanString(item.platform, "youtube"),
      name
    };
  });

  const cleanCreatorTx = sanitizeList(raw.creatorTransactions, (item, idx) => {
    if (!item || typeof item !== "object") return null;
    const title = cleanString(item.title);
    const amount = cleanNumber(item.amount, 0, 0);
    if (!title || amount <= 0) return null;
    return {
      id: cleanId(item.id, `ctx-${Date.now()}-${idx}`),
      channelId: cleanString(item.channelId),
      flow: item.flow === "expense" ? "expense" : "revenue",
      status: item.status === "pending" ? "pending" : "paid",
      category: cleanString(item.category, "other"),
      title: title || "Creator Tx",
      amount,
      date: cleanDate(item.date),
      currency: cleanIsoCurrency(item.currency) || undefined,
      foreignAmount: cleanNumber(item.foreignAmount) || undefined,
      exchangeRate: cleanNumber(item.exchangeRate) || undefined
    };
  });

  const cleanFreelanceTx = sanitizeList(raw.freelanceTransactions, (item, idx) => {
    if (!item || typeof item !== "object") return null;
    const title = cleanString(item.title);
    const amount = cleanNumber(item.amount, 0, 0);
    if (!title || amount <= 0) return null;
    return {
      id: cleanId(item.id, `flx-${Date.now()}-${idx}`),
      flow: item.flow === "expense" ? "expense" : "income",
      status: item.status === "pending" ? "pending" : "paid",
      category: cleanString(item.category, "general"),
      title: title || "Freelance Tx",
      amount,
      date: cleanDate(item.date),
      currency: cleanIsoCurrency(item.currency) || undefined,
      foreignAmount: cleanNumber(item.foreignAmount) || undefined,
      exchangeRate: cleanNumber(item.exchangeRate) || undefined
    };
  });

  const cleanDebts = sanitizeList(raw.debts, (item, idx) => {
    if (!item || typeof item !== "object") return null;
    const title = cleanString(item.title);
    const totalAmount = cleanNumber(item.totalAmount, 0, 0);
    if (!title || totalAmount <= 0) return null;
    return {
      id: cleanId(item.id, `dbt-${Date.now()}-${idx}`),
      direction: item.direction === "owed_to_me" ? "owed_to_me" : "owed_by_me",
      title,
      party: cleanString(item.party, ""),
      totalAmount,
      paidAmount: Math.min(totalAmount, cleanNumber(item.paidAmount, 0, 0)),
      totalInstallments: Math.max(1, Math.round(cleanNumber(item.totalInstallments, 1, 1))),
      paidInstallments: Math.max(0, Math.round(cleanNumber(item.paidInstallments, 0, 0))),
      dueDate: cleanOptionalDate(item.dueDate)
    };
  });

  const cleanSavingsGoals = sanitizeList(raw.savingsGoals, (item, idx) => {
    if (!item || typeof item !== "object") return null;
    const title = cleanString(item.title);
    const targetAmount = cleanNumber(item.targetAmount, 0, 0);
    if (!title || targetAmount <= 0) return null;
    return {
      id: cleanId(item.id, `gol-${Date.now()}-${idx}`),
      title,
      targetAmount,
      savedAmount: cleanNumber(item.savedAmount, 0, 0),
      targetDate: cleanOptionalDate(item.targetDate)
    };
  });

  const cleanFreelanceProjects = sanitizeList(raw.freelanceProjects, (item, idx) => {
    if (!item || typeof item !== "object") return null;
    const title = cleanString(item.title);
    const agreedAmount = cleanNumber(item.agreedAmount, 0, 0);
    if (!title || agreedAmount <= 0) return null;
    const cleanPayments = sanitizeList(item.payments, (p, pIdx) => {
      if (!p || typeof p !== "object") return null;
      const amt = cleanNumber(p.amount, 0, 0);
      if (amt <= 0) return null;
      return {
        id: cleanId(p.id, `pmt-${Date.now()}-${pIdx}`),
        amount: amt,
        currency: cleanIsoCurrency(p.currency, ""),
        foreignAmount: cleanNumber(p.foreignAmount, 0, 0) || undefined,
        exchangeRate: cleanNumber(p.exchangeRate, 1, 0.0001) || 1,
        agreedEquivalent: cleanNumber(p.agreedEquivalent, amt, 0),
        date: cleanDate(p.date),
        note: cleanString(p.note, "")
      };
    });
    return {
      id: cleanId(item.id, `prj-${Date.now()}-${idx}`),
      title,
      description: cleanString(item.description, ""),
      agreedAmount,
      currency: cleanIsoCurrency(item.currency, def.settings.currency),
      archived: Boolean(item.archived),
      payments: cleanPayments
    };
  });

  const cleanCategoriesArray = (arr, fallbackArr) => {
    if (!Array.isArray(arr)) return fallbackArr;
    const set = new Set();
    arr.slice(0, 200).forEach(c => {
      const s = cleanString(c);
      if (s) set.add(s);
    });
    return Array.from(set);
  };

  const rawPayday = Math.round(cleanNumber(raw.settings?.paydayDay, 27, 1));
  const cleanPayday = Math.min(31, Math.max(1, rawPayday || 27));
  const ackMonth = /^\d{4}-\d{2}$/.test(String(raw.settings?.lastSalaryAckMonth || "")) ? String(raw.settings.lastSalaryAckMonth) : "";

  return {
    isDemoMode: Boolean(raw.isDemoMode),
    settings: {
      lang: ["ar", "en", "es"].includes(raw.settings?.lang) ? raw.settings.lang : def.settings.lang,
      currency: cleanIsoCurrency(raw.settings?.currency, def.settings.currency),
      includeOnline: raw.settings?.includeOnline !== false,
      autoSyncRates: raw.settings?.autoSyncRates !== false,
      freelanceRole: cleanString(raw.settings?.freelanceRole, def.settings.freelanceRole),
      privacyMode: Boolean(raw.settings?.privacyMode),
      theme: raw.settings?.theme === "light" ? "light" : "dark",
      pinEnabled: Boolean(raw.settings?.pinEnabled),
      pinCode: cleanString(raw.settings?.pinCode),
      paydayDay: cleanPayday,
      lastSalaryAckMonth: ackMonth,
      lastSalarySnoozeDate: cleanOptionalDate(raw.settings?.lastSalarySnoozeDate),
      pwaAlertsEnabled: Boolean(raw.settings?.pwaAlertsEnabled)
    },
    rates: {
      usd: cleanNumber(raw.rates?.usd, def.rates.usd, 0.0001),
      eur: cleanNumber(raw.rates?.eur, def.rates.eur, 0.0001),
      gold: cleanNumber(raw.rates?.gold, def.rates.gold, 0.01),
      lastSyncDate: cleanString(raw.rates?.lastSyncDate),
      lastSyncTime: cleanString(raw.rates?.lastSyncTime)
    },
    personalIncomes: cleanIncomes.length > 0 || Array.isArray(raw.personalIncomes) ? cleanIncomes : def.personalIncomes,
    personalObligations: cleanObligations.length > 0 || Array.isArray(raw.personalObligations) ? cleanObligations : def.personalObligations,
    assets: cleanAssets.length > 0 || Array.isArray(raw.assets) ? cleanAssets : def.assets,
    certificates: cleanCertificates.length > 0 || Array.isArray(raw.certificates) ? cleanCertificates : def.certificates,
    channels: cleanChannels.length > 0 || Array.isArray(raw.channels) ? cleanChannels : def.channels,
    creatorTransactions: cleanCreatorTx.length > 0 || Array.isArray(raw.creatorTransactions) ? cleanCreatorTx : def.creatorTransactions,
    freelanceCats: {
      income: cleanCategoriesArray(raw.freelanceCats?.income, def.freelanceCats.income),
      expense: cleanCategoriesArray(raw.freelanceCats?.expense, def.freelanceCats.expense)
    },
    customPersonalCats: {
      income: cleanCategoriesArray(raw.customPersonalCats?.income, def.customPersonalCats.income),
      expense: cleanCategoriesArray(raw.customPersonalCats?.expense, def.customPersonalCats.expense)
    },
    monthlyBudget: {
      enabled: Boolean(raw.monthlyBudget?.enabled),
      amount: cleanNumber(raw.monthlyBudget?.amount, 0, 0)
    },
    debts: cleanDebts.length > 0 || Array.isArray(raw.debts) ? cleanDebts : def.debts,
    savingsGoals: cleanSavingsGoals.length > 0 || Array.isArray(raw.savingsGoals) ? cleanSavingsGoals : def.savingsGoals,
    freelanceProjects: cleanFreelanceProjects.length > 0 || Array.isArray(raw.freelanceProjects) ? cleanFreelanceProjects : def.freelanceProjects,
    freelanceTransactions: cleanFreelanceTx.length > 0 || Array.isArray(raw.freelanceTransactions) ? cleanFreelanceTx : def.freelanceTransactions
  };
}

// دمج البيانات المحفوظة مع المخطط الافتراضي وتنقيتها
function mergeWithDefaultState(saved) {
  return sanitizeState(saved);
}

function openIndexedDB() {
  return new Promise((resolve) => {
    if (!window.indexedDB) {
      resolve(null);
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = (e) => {
      dbInstance = e.target.result;
      requestPersistentStorage();
      resolve(dbInstance);
    };
    request.onerror = () => {
      resolve(null);
    };
  });
}

// التعرف على ما إذا كانت البيانات المخزنة هي البيانات التجريبية القديمة الافتراضية
function isLegacySampleState(state) {
  if (!state || typeof state !== "object") return false;
  if (state.isDemoMode === true) return false;
  const isOldRole = state.settings?.freelanceRole === "مهندس برمجيات ومصمم واجهات Full-Stack";
  const hasSampleInc = Array.isArray(state.personalIncomes) && state.personalIncomes.some(i => i.id === "inc-1" && i.title === "راتب شركة التكنولوجيا الأساسي");
  const hasSampleExp = Array.isArray(state.personalObligations) && state.personalObligations.some(e => e.id === "exp-1" && e.title === "إيجار الشقة السكنية");
  return Boolean(isOldRole && hasSampleInc && hasSampleExp);
}

// كتابة موثوقة تنتظر اكتمال Transaction في IndexedDB لمنع فقد البيانات عند إغلاق تطبيق PWA
async function writeStateToIndexedDB(statePayload) {
  try {
    if (!dbInstance) await openIndexedDB();
    if (!dbInstance) return false;
    return await new Promise((resolve) => {
      const tx = dbInstance.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.put(statePayload, "app_state");
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
  } catch (e) {
    console.warn("IndexedDB write error:", e);
    return false;
  }
}

// تنظيف وتثبيت الحالة الفارغة عند الترحيل
async function persistCleanState(freshState) {
  await writeStateToIndexedDB(freshState);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(freshState));
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({
      settings: freshState.settings,
      rates: freshState.rates
    }));
  } catch (e) {
    console.warn("Clean state localStorage error:", e);
  }
}

async function loadStoredState() {
  try {
    const db = await openIndexedDB();
    if (db) {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get("app_state");
      const result = await new Promise((res) => {
        req.onsuccess = () => res(req.result);
        req.onerror = () => res(null);
      });
      if (result) {
        if (isLegacySampleState(result)) {
          const fresh = getDefaultCleanState();
          await persistCleanState(fresh);
          return fresh;
        }
        return await ensureHashedPinState(mergeWithDefaultState(result));
      }
    }
  } catch (e) {
    console.warn("IndexedDB read fallback:", e);
  }

  try {
    const local = localStorage.getItem(STORAGE_KEY);
    if (local) {
      const parsed = JSON.parse(local);
      if (isLegacySampleState(parsed)) {
        const fresh = getDefaultCleanState();
        await persistCleanState(fresh);
        return fresh;
      }
      return await ensureHashedPinState(mergeWithDefaultState(parsed));
    }
  } catch (e) {
    console.warn("localStorage read fallback:", e);
  }

  return getDefaultCleanState();
}

async function ensureHashedPinState(state) {
  if (state && state.settings && state.settings.pinCode) {
    const rawPin = String(state.settings.pinCode).trim();
    if (/^\d{4,6}$/.test(rawPin)) {
      state.settings.pinCode = await createSaltedPinHash(rawPin);
      await persistCleanState(state);
    }
  }
  return state;
}

async function persistState() {
  // 1. IndexedDB هو المخزن الأساسي (مع انتظار اكتمال المعاملة فعلياً على القرص)
  await writeStateToIndexedDB(appState);

  // 2. LocalStorage يُستخدم بحذر: حفظ الإعدادات الخفيفة دائماً، وحفظ البيانات الكاملة إن أمكن
  try {
    if (appState && appState.settings) {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({
        settings: appState.settings,
        rates: appState.rates
      }));
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
  } catch (e) {
    console.warn("localStorage quota warning (IndexedDB remains safe):", e);
  }
}
