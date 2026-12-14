// Default Budget Configuration
const defaultBudget = {
  monthlyLimit: 500.00,
  categoryLimits: {
    Food: 150.00,
    Home: 100.00,
    Clothing: 80.00,
    Electronics: 100.00,
    Kids: 50.00,
    Health: 50.00,
    General: 50.00,
    Other: 50.00
  }
};

// Application State & Data Management
let appState = {
  currentLang: localStorage.getItem("family_tracker_lang") || "en",
  needs: JSON.parse(localStorage.getItem("family_tracker_needs")) || [
    { id: "1", name: "Winter Coat for Alex", category: "Clothing", estPrice: 85.00, notes: "Size M, warm waterproof", status: "pending", createdAt: new Date().toISOString() },
    { id: "2", name: "Rice (10kg bag)", category: "Food", estPrice: 22.50, notes: "Basmati or Jasmine", status: "bought", createdAt: new Date().toISOString() },
    { id: "3", name: "Electric Kettle", category: "Home", estPrice: 35.00, notes: "Stainless steel 1.7L", status: "pending", createdAt: new Date().toISOString() }
  ],
  purchases: JSON.parse(localStorage.getItem("family_tracker_purchases")) || [
    { id: "p1", needId: "2", itemName: "Rice (10kg bag)", category: "Food", estPrice: 22.50, paidPrice: 20.00, dateBought: "2026-09-15", createdAt: new Date().toISOString() }
  ],
  budget: JSON.parse(localStorage.getItem("family_tracker_budget")) || defaultBudget,
  monthlyPlans: JSON.parse(localStorage.getItem("family_tracker_plans")) || {},
  planMeta: JSON.parse(localStorage.getItem("family_tracker_plan_meta")) || {}, // { "YYYY-MM": { createdDate: "YYYY-MM-DD" } }
  currentTab: "needs", // 'needs', 'purchases', or 'plans'
  searchQuery: "",
  categoryFilter: "ALL"
};

// Save to LocalStorage
function saveState() {
  localStorage.setItem("family_tracker_lang", appState.currentLang);
  localStorage.setItem("family_tracker_needs", JSON.stringify(appState.needs));
  localStorage.setItem("family_tracker_purchases", JSON.stringify(appState.purchases));
  localStorage.setItem("family_tracker_budget", JSON.stringify(appState.budget));
  localStorage.setItem("family_tracker_plans", JSON.stringify(appState.monthlyPlans));
  localStorage.setItem("family_tracker_plan_meta", JSON.stringify(appState.planMeta));
  // Logged in: cloud.js uploads the change to the account
  if (typeof window.onAppStateSaved === "function") window.onAppStateSaved();
}

// Redraw everything after data arrived from another device. The purchase dropdown is
// left alone while its form is open so a sync never resets what is being typed.
function refreshFromState() {
  renderStats();
  renderBudgetUI();
  renderNeedsTable();
  renderPurchasesTable();
  renderMonthlyPlans();
  if (document.getElementById("purchaseModal").classList.contains("hidden")) {
    populatePurchaseSelect();
  }
}

// Get Translation String
function t(key) {
  const langDict = translations[appState.currentLang] || translations.en;
  return langDict[key] || translations.en[key] || key;
}

const CATEGORY_KEYS = {
  General: "categoryGeneral",
  Food: "categoryFood",
  Home: "categoryHome",
  Clothing: "categoryClothing",
  Electronics: "categoryElectronics",
  Kids: "categoryKids",
  Health: "categoryHealth",
  Other: "categoryOther"
};

function categoryLabel(cat) {
  return t(CATEGORY_KEYS[cat] || "categoryOther");
}

const LOCALES = { en: "en-US", ru: "ru-RU", tg: "tg-TJ", tr: "tr-TR" };

// Today's date as YYYY-MM-DD in local time (toISOString would give the UTC date)
function todayLocalISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Apply Translations to UI
function updateLanguageUI() {
  document.getElementById("langSelect").value = appState.currentLang;
  document.documentElement.lang = appState.currentLang;
  document.title = t("appTitle");
  
  // Translate static text elements
  document.querySelectorAll("[data-i18n]").forEach(el => {
    const key = el.getAttribute("data-i18n");
    el.textContent = t(key);
  });

  // Translate placeholders
  document.querySelectorAll("[data-i18n-placeholder]").forEach(el => {
    const key = el.getAttribute("data-i18n-placeholder");
    el.placeholder = t(key);
  });

  // Currency symbols
  const symbol = t("currencySymbol");
  document.getElementById("needCurrencyAddon").textContent = symbol;
  document.getElementById("purchaseCurrencyAddon").textContent = symbol;
  document.querySelectorAll(".budgetCurrencyAddon").forEach(el => el.textContent = symbol);

  // Re-render UI components
  renderStats();
  renderBudgetUI();
  renderNeedsTable();
  renderPurchasesTable();
  populatePurchaseSelect();
  renderMonthlyPlans();
}

// Format Currency
function formatMoney(amount) {
  const symbol = t("currencySymbol");
  const formatted = parseFloat(amount || 0).toLocaleString(LOCALES[appState.currentLang] || "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${formatted} ${symbol}`;
}

// Format Date (Month & Day display)
function formatDateMonthDay(dateStr) {
  if (!dateStr) return "-";
  const [year, month, day] = dateStr.split("-");
  if (!month || !day) return dateStr;
  
  const dateObj = new Date(year, parseInt(month) - 1, day);
  const monthNames = {
    en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    ru: ["Янв", "Фев", "Мар", "Апр", "Май", "Июн", "Июл", "Авг", "Сен", "Окт", "Ноя", "Дек"],
    tg: ["Янв", "Фев", "Мар", "Апр", "Май", "Июн", "Июл", "Авг", "Сен", "Окт", "Ноя", "Дек"],
    tr: ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Ekim", "Kas", "Ara"]
  };

  const list = monthNames[appState.currentLang] || monthNames.en;
  const monthName = list[dateObj.getMonth()];
  if (appState.currentLang === "en") return `${monthName} ${parseInt(day)}, ${year}`;
  return `${parseInt(day)} ${monthName} ${year}`;
}

// Render Stats Dashboard
function renderStats() {
  const pendingItems = appState.needs.filter(n => n.status !== "bought");
  const estimatedTotal = pendingItems.reduce((acc, curr) => acc + (parseFloat(curr.estPrice) || 0), 0);
  const totalSpent = appState.purchases.reduce((acc, curr) => acc + (parseFloat(curr.paidPrice) || 0), 0);

  // Purchased items stay in the needs list, so the card counts every item in it
  document.getElementById("statNeedsCount").textContent = appState.needs.length;
  document.getElementById("statNeedsSub").textContent = `${pendingItems.length} ${t("stillToBuy")}`;
  document.getElementById("statEstimatedCost").textContent = formatMoney(estimatedTotal);
  document.getElementById("statPurchasedCount").textContent = appState.purchases.length;
  document.getElementById("statTotalSpent").textContent = formatMoney(totalSpent);
}

// Render Budget & Spending Progress UI
function renderBudgetUI() {
  const totalSpent = appState.purchases.reduce((acc, curr) => acc + (parseFloat(curr.paidPrice) || 0), 0);
  const monthlyLimit = parseFloat(appState.budget.monthlyLimit) || 0;

  const percentage = monthlyLimit > 0 ? Math.min(Math.round((totalSpent / monthlyLimit) * 100), 999) : 0;
  const remaining = monthlyLimit - totalSpent;

  document.getElementById("budgetSpentAmount").textContent = formatMoney(totalSpent);
  document.getElementById("budgetLimitAmount").textContent = formatMoney(monthlyLimit);
  document.getElementById("budgetPercentText").textContent = `${percentage}% ${t("usedText")}`;
  
  const remainingTextEl = document.getElementById("budgetRemainingText");
  remainingTextEl.textContent = formatMoney(Math.abs(remaining));
  if (remaining < 0) {
    remainingTextEl.className = "text-rose-600 font-bold";
    remainingTextEl.textContent = `-${formatMoney(Math.abs(remaining))}`;
  } else {
    remainingTextEl.className = "text-emerald-600 font-bold";
  }

  // Progress Bar styling & Alert Badges
  const progressBar = document.getElementById("budgetProgressBar");
  const alertBadge = document.getElementById("budgetAlertBadge");

  progressBar.style.width = `${Math.min(percentage, 100)}%`;

  if (percentage >= 100) {
    progressBar.className = "h-full bg-rose-600 rounded-full transition-all duration-500";
    alertBadge.className = "px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-100 text-rose-700 uppercase tracking-wide border border-rose-200 inline-block";
    alertBadge.textContent = t("overBudgetAlert");
  } else if (percentage >= 80) {
    progressBar.className = "h-full bg-amber-500 rounded-full transition-all duration-500";
    alertBadge.className = "px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-800 uppercase tracking-wide border border-amber-200 inline-block";
    alertBadge.textContent = t("nearBudgetAlert");
  } else {
    progressBar.className = "h-full bg-indigo-600 rounded-full transition-all duration-500";
    alertBadge.className = "hidden";
  }

  // Category Breakdown Cards
  const categories = ["Food", "Home", "Clothing", "Electronics", "Kids", "Health", "General", "Other"];

  const grid = document.getElementById("categoryBudgetsGrid");
  grid.innerHTML = categories.map(cat => {
    const catSpent = appState.purchases
      .filter(p => (p.category || "General") === cat)
      .reduce((acc, curr) => acc + (parseFloat(curr.paidPrice) || 0), 0);

    const catLimit = parseFloat((appState.budget.categoryLimits && appState.budget.categoryLimits[cat])) || 0;
    const catPercent = catLimit > 0 ? Math.min(Math.round((catSpent / catLimit) * 100), 999) : 0;
    const catName = categoryLabel(cat);

    let barColor = "bg-emerald-500";
    let textClass = "text-slate-600";
    if (catLimit > 0 && catSpent > catLimit) {
      barColor = "bg-rose-600";
      textClass = "text-rose-600 font-bold";
    } else if (catLimit > 0 && catSpent >= catLimit * 0.8) {
      barColor = "bg-amber-500";
      textClass = "text-amber-700 font-bold";
    }

    return `
      <div class="bg-white rounded-xl p-3 border border-slate-200 shadow-sm">
        <div class="flex items-center justify-between mb-1.5">
          <span class="text-xs font-bold text-slate-800 truncate">${catName}</span>
          <span class="text-[11px] ${textClass}">${formatMoney(catSpent)} ${catLimit > 0 ? `/ ${formatMoney(catLimit)}` : ''}</span>
        </div>
        ${catLimit > 0 ? `
          <div class="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
            <div class="h-full ${barColor} rounded-full transition-all" style="width: ${Math.min(catPercent, 100)}%;"></div>
          </div>
        ` : `
          <div class="text-[10px] text-slate-400 font-medium">${t("noLimitSet")}</div>
        `}
      </div>
    `;
  }).join("");
}

// Category Badge Helper
function getCategoryBadge(catKey) {
  const translatedName = categoryLabel(catKey);
  return `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">${translatedName}</span>`;
}

// Render Needs List Table
function renderNeedsTable() {
  const tbody = document.getElementById("needsTableBody");
  const emptyState = document.getElementById("needsEmptyState");

  let filtered = appState.needs.filter(item => {
    const matchesSearch = item.name.toLowerCase().includes(appState.searchQuery.toLowerCase()) ||
                          (item.notes && item.notes.toLowerCase().includes(appState.searchQuery.toLowerCase()));
    const matchesCategory = appState.categoryFilter === "ALL" || item.category === appState.categoryFilter;
    return matchesSearch && matchesCategory;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = "";
    emptyState.classList.remove("hidden");
    return;
  }

  emptyState.classList.add("hidden");

  tbody.innerHTML = filtered.map(item => {
    const isBought = item.status === "bought";
    const statusClass = isBought ? "badge-bought" : "badge-pending";
    const statusText = isBought ? t("statusBought") : t("statusPending");
    const statusIcon = isBought ? "check-circle-2" : "clock";

    return `
      <tr class="hover:bg-slate-50/80 transition-colors">
        <td class="py-4 px-6 font-semibold text-slate-800">
          <div class="flex flex-col">
            <span class="${isBought ? 'line-through text-slate-400' : ''}">${escapeHtml(item.name)}</span>
            ${item.notes ? `<span class="text-xs text-slate-400 font-normal mt-0.5">${escapeHtml(item.notes)}</span>` : ''}
          </div>
        </td>
        <td class="py-4 px-6">${getCategoryBadge(item.category)}</td>
        <td class="py-4 px-6 text-right font-bold text-slate-900">${formatMoney(item.estPrice)}</td>
        <td class="py-4 px-6 text-center">
          <span class="inline-flex items-center space-x-1 px-3 py-1 rounded-full text-xs font-bold ${statusClass}">
            <i data-lucide="${statusIcon}" class="w-3.5 h-3.5"></i>
            <span>${statusText}</span>
          </span>
        </td>
        <td class="py-4 px-6 text-right space-x-2">
          <button onclick="openAddToPlanForNeed('${item.id}')" class="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold text-xs rounded-lg transition-colors inline-flex items-center space-x-1 border border-indigo-200" title="${t("addToPlanTitle")}">
            <i data-lucide="calendar-plus" class="w-3.5 h-3.5"></i>
            <span>${t("monthlyPlansTab")}</span>
          </button>
          ${!isBought ? `
            <button onclick="openLogPurchaseForNeed('${item.id}')" class="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold text-xs rounded-lg transition-colors inline-flex items-center space-x-1 border border-emerald-200">
              <i data-lucide="shopping-bag" class="w-3.5 h-3.5"></i>
              <span>${t("btnBuy")}</span>
            </button>
          ` : `
            <button onclick="markNeedAgain('${item.id}')" class="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold text-xs rounded-lg transition-colors inline-flex items-center space-x-1 border border-indigo-200" title="${t("btnNeedAgainHint")}">
              <i data-lucide="rotate-ccw" class="w-3.5 h-3.5"></i>
              <span>${t("btnNeedAgain")}</span>
            </button>
          `}
          <button onclick="openEditNeedModal('${item.id}')" class="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-slate-100 rounded-lg transition-colors" title="${t("btnEdit")}">
            <i data-lucide="edit-3" class="w-4 h-4"></i>
          </button>
          <button onclick="deleteNeedItem('${item.id}')" class="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors" title="${t("btnDelete")}">
            <i data-lucide="trash-2" class="w-4 h-4"></i>
          </button>
        </td>
      </tr>
    `;
  }).join("");

  lucide.createIcons();
}

// Helper: Format Year-Month Key to Localized Header (e.g., "2026-09" -> "September 2026")
function formatYearMonthTitle(yearMonthStr) {
  if (!yearMonthStr) return "";
  const [year, month] = yearMonthStr.split("-");
  const monthIdx = parseInt(month, 10) - 1;

  const fullMonthNames = {
    en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
    ru: ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"],
    tg: ["Январ", "Феврал", "Март", "Апрел", "Май", "Июн", "Июл", "Август", "Сентябр", "Октябр", "Ноябр", "Декабр"],
    tr: ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"]
  };

  const list = fullMonthNames[appState.currentLang] || fullMonthNames.en;
  const monthName = list[monthIdx] || month;
  return `${monthName} ${year}`;
}

// Helper: Extract Year-Month string from date (YYYY-MM)
function getYearMonthKey(dateStr) {
  if (!dateStr) return "Unknown";
  return dateStr.substring(0, 7); // "YYYY-MM"
}

// Populate Month Filter Select Dropdown
function populateMonthFilterSelect() {
  const select = document.getElementById("monthFilterSelect");
  if (!select) return;

  const currentVal = select.value || appState.monthFilter || "ALL";

  // Collect unique YYYY-MM keys
  const monthsSet = new Set();
  appState.purchases.forEach(p => {
    if (p.dateBought) {
      monthsSet.add(getYearMonthKey(p.dateBought));
    }
  });

  const sortedMonths = Array.from(monthsSet).sort().reverse();

  select.innerHTML = `<option value="ALL" ${currentVal === "ALL" ? 'selected' : ''}>${t("allMonthsFilter")}</option>`;

  sortedMonths.forEach(ym => {
    const opt = document.createElement("option");
    opt.value = ym;
    opt.textContent = formatYearMonthTitle(ym);
    if (currentVal === ym) opt.selected = true;
    select.appendChild(opt);
  });
}

// Render Purchases History Organized Separately by Month
function renderPurchasesTable() {
  const groupContainer = document.getElementById("purchasesGroupContainer");
  const emptyState = document.getElementById("purchasesEmptyState");

  if (!groupContainer) return;

  populateMonthFilterSelect();

  if (appState.purchases.length === 0) {
    groupContainer.innerHTML = "";
    emptyState.classList.remove("hidden");
    return;
  }

  emptyState.classList.add("hidden");

  // Sort purchases descending by date
  const sorted = [...appState.purchases].sort((a, b) => new Date(b.dateBought) - new Date(a.dateBought));

  // Group purchases by YYYY-MM key
  const groups = {};
  sorted.forEach(p => {
    const key = getYearMonthKey(p.dateBought);
    if (!groups[key]) groups[key] = [];
    groups[key].push(p);
  });

  const selectedMonthFilter = document.getElementById("monthFilterSelect") ? document.getElementById("monthFilterSelect").value : "ALL";

  const monthKeys = Object.keys(groups).sort().reverse();

  let filteredKeys = monthKeys;
  if (selectedMonthFilter && selectedMonthFilter !== "ALL") {
    filteredKeys = monthKeys.filter(k => k === selectedMonthFilter);
  }

  if (filteredKeys.length === 0) {
    groupContainer.innerHTML = "";
    emptyState.classList.remove("hidden");
    return;
  }

  groupContainer.innerHTML = filteredKeys.map(ymKey => {
    const purchasesInMonth = groups[ymKey];
    const monthTotalSpent = purchasesInMonth.reduce((acc, curr) => acc + (parseFloat(curr.paidPrice) || 0), 0);
    const monthTitle = formatYearMonthTitle(ymKey);

    const rowsHtml = purchasesInMonth.map(p => {
      const diff = (parseFloat(p.paidPrice) || 0) - (parseFloat(p.estPrice) || 0);
      let diffHtml = "-";
      if (p.estPrice && p.estPrice > 0) {
        if (diff > 0) {
          diffHtml = `<span class="text-xs font-semibold text-rose-600 bg-rose-50 px-2 py-0.5 rounded-full">+${formatMoney(diff)}</span>`;
        } else if (diff < 0) {
          diffHtml = `<span class="text-xs font-semibold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">${formatMoney(diff)}</span>`;
        } else {
          diffHtml = `<span class="text-xs text-slate-400">0.00</span>`;
        }
      }

      return `
        <tr class="hover:bg-slate-50/80 transition-colors">
          <td class="py-4 px-6 text-slate-600 font-semibold">${formatDateMonthDay(p.dateBought)}</td>
          <td class="py-4 px-6 font-bold text-slate-900">${escapeHtml(p.itemName)}</td>
          <td class="py-4 px-6">${getCategoryBadge(p.category)}</td>
          <td class="py-4 px-6 text-right text-slate-500 font-medium">${p.estPrice ? formatMoney(p.estPrice) : '-'}</td>
          <td class="py-4 px-6 text-right font-extrabold text-emerald-700">${formatMoney(p.paidPrice)}</td>
          <td class="py-4 px-6 text-right">${diffHtml}</td>
          <td class="py-4 px-6 text-right">
            <button onclick="deletePurchaseLog('${p.id}')" class="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors" title="${t("btnDelete")}">
              <i data-lucide="trash-2" class="w-4 h-4"></i>
            </button>
          </td>
        </tr>
      `;
    }).join("");

    return `
      <div class="glass-card rounded-2xl overflow-hidden border border-slate-200/80">
        <!-- Month Card Header -->
        <div class="bg-gradient-to-r from-slate-100 via-indigo-50/50 to-slate-100 px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div class="flex items-center space-x-3">
            <div class="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-bold text-xs shadow-sm">
              <i data-lucide="calendar" class="w-4 h-4"></i>
            </div>
            <div>
              <h3 class="text-base font-extrabold text-slate-900">${monthTitle}</h3>
              <p class="text-xs text-slate-500 font-medium">${purchasesInMonth.length} ${t("itemsCount")}</p>
            </div>
          </div>

          <div class="bg-white px-4 py-1.5 rounded-xl border border-slate-200 shadow-sm flex items-center space-x-2 self-start sm:self-auto">
            <span class="text-xs text-slate-500 font-semibold">${t("monthlyTotal")}:</span>
            <span class="text-sm font-black text-emerald-700">${formatMoney(monthTotalSpent)}</span>
          </div>
        </div>

        <!-- Month Table -->
        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-500 uppercase tracking-wider">
                <th class="py-3.5 px-6">${t("colDateBought")}</th>
                <th class="py-3.5 px-6">${t("colItem")}</th>
                <th class="py-3.5 px-6">${t("colCategory")}</th>
                <th class="py-3.5 px-6 text-right">${t("colEstPrice")}</th>
                <th class="py-3.5 px-6 text-right">${t("colPaidPrice")}</th>
                <th class="py-3.5 px-6 text-right">${t("colDifference")}</th>
                <th class="py-3.5 px-6 text-right">${t("colActions")}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 text-sm">
              ${rowsHtml}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }).join("");

  lucide.createIcons();
}

// Populate Purchase Modal Item Dropdown
function populatePurchaseSelect() {
  const select = document.getElementById("purchaseItemSelect");
  select.innerHTML = "";

  const defaultOption = document.createElement("option");
  defaultOption.value = "";
  defaultOption.textContent = t("selectItemPlaceholder");
  select.appendChild(defaultOption);

  // Unbought items first, then bought items
  const pendingItems = appState.needs.filter(n => n.status !== "bought");
  const boughtItems = appState.needs.filter(n => n.status === "bought");

  if (pendingItems.length > 0) {
    const optgroupPending = document.createElement("optgroup");
    optgroupPending.label = `--- ${t("statusPending")} ---`;
    pendingItems.forEach(item => {
      const opt = document.createElement("option");
      opt.value = item.id;
      opt.textContent = `${item.name} (${formatMoney(item.estPrice)})`;
      optgroupPending.appendChild(opt);
    });
    select.appendChild(optgroupPending);
  }

  if (boughtItems.length > 0) {
    const optgroupBought = document.createElement("optgroup");
    optgroupBought.label = `--- ${t("statusBought")} ---`;
    boughtItems.forEach(item => {
      const opt = document.createElement("option");
      opt.value = item.id;
      opt.textContent = `${item.name} (${formatMoney(item.estPrice)})`;
      optgroupBought.appendChild(opt);
    });
    select.appendChild(optgroupBought);
  }

  // Custom Item option
  const customOpt = document.createElement("option");
  customOpt.value = "CUSTOM";
  customOpt.textContent = t("customItemOption");
  select.appendChild(customOpt);
}

// Modal Handlers: Need Modal
function openAddNeedModal() {
  document.getElementById("needItemId").value = "";
  document.getElementById("needForm").reset();
  document.getElementById("needModalTitle").textContent = t("addNeedTitle");
  document.getElementById("saveNeedBtn").textContent = t("saveBtn");
  document.getElementById("needModal").classList.remove("hidden");
}

function openEditNeedModal(id) {
  const item = appState.needs.find(n => n.id === id);
  if (!item) return;

  document.getElementById("needItemId").value = item.id;
  document.getElementById("needNameInput").value = item.name;
  document.getElementById("needCategorySelect").value = item.category || "General";
  document.getElementById("needPriceInput").value = item.estPrice;
  document.getElementById("needNotesInput").value = item.notes || "";
  
  document.getElementById("needModalTitle").textContent = t("editNeedTitle");
  document.getElementById("saveNeedBtn").textContent = t("updateBtn");
  document.getElementById("needModal").classList.remove("hidden");
}

function closeNeedModal() {
  document.getElementById("needModal").classList.add("hidden");
}

// Plan item the open purchase modal was launched from: { monthKey, itemIdx, selectValue, category, estPrice }
let pendingPlanPurchase = null;

// Modal Handlers: Log Purchase Modal
function openLogPurchaseModal(selectedNeedId = "", fromPlan = null) {
  populatePurchaseSelect();
  document.getElementById("purchaseForm").reset();
  pendingPlanPurchase = fromPlan;

  document.getElementById("dateBoughtInput").value = todayLocalISO();

  const select = document.getElementById("purchaseItemSelect");
  const customContainer = document.getElementById("customItemContainer");
  const paidPriceInput = document.getElementById("paidPriceInput");
  customContainer.classList.add("hidden");

  if (selectedNeedId) {
    select.value = selectedNeedId;
    const item = appState.needs.find(n => n.id === selectedNeedId);
    if (item) {
      paidPriceInput.value = item.estPrice;
    }
  } else if (fromPlan && fromPlan.customName) {
    select.value = "CUSTOM";
    customContainer.classList.remove("hidden");
    document.getElementById("customItemNameInput").value = fromPlan.customName;
  }

  if (fromPlan && fromPlan.estPrice > 0) {
    paidPriceInput.value = fromPlan.estPrice;
  }

  document.getElementById("purchaseModal").classList.remove("hidden");
}

function openLogPurchaseForNeed(needId) {
  openLogPurchaseModal(needId);
}

function closePurchaseModal() {
  pendingPlanPurchase = null;
  document.getElementById("purchaseModal").classList.add("hidden");
}

// Action Handlers
function markNeedAgain(id) {
  const item = appState.needs.find(n => n.id === id);
  if (item) {
    item.status = "pending";
    saveState();
    updateLanguageUI();
    showToast(t("itemResetStatus"), "info");
  }
}

function deleteNeedItem(id) {
  if (confirm(t("confirmDelete"))) {
    appState.needs = appState.needs.filter(n => n.id !== id);
    saveState();
    updateLanguageUI();
    showToast(t("itemDeleted"), "info");
  }
}

function deletePurchaseLog(id) {
  if (confirm(t("confirmDelete"))) {
    appState.purchases = appState.purchases.filter(p => p.id !== id);
    saveState();
    updateLanguageUI();
    showToast(t("itemDeleted"), "info");
  }
}

// Form Submissions
document.getElementById("needForm").addEventListener("submit", function (e) {
  e.preventDefault();
  const id = document.getElementById("needItemId").value;
  const name = document.getElementById("needNameInput").value.trim();
  const category = document.getElementById("needCategorySelect").value;
  const estPrice = parseFloat(document.getElementById("needPriceInput").value) || 0;
  const notes = document.getElementById("needNotesInput").value.trim();

  if (!name) return;

  if (id) {
    // Edit existing
    const item = appState.needs.find(n => n.id === id);
    if (item) {
      item.name = name;
      item.category = category;
      item.estPrice = estPrice;
      item.notes = notes;
    }
    showToast(t("itemUpdated"), "success");
  } else {
    // Add new item
    const newItem = {
      id: Date.now().toString(),
      name,
      category,
      estPrice,
      notes,
      status: "pending",
      createdAt: new Date().toISOString()
    };
    appState.needs.push(newItem);
    showToast(t("itemAdded"), "success");
  }

  saveState();
  updateLanguageUI();
  closeNeedModal();
});

document.getElementById("purchaseForm").addEventListener("submit", function (e) {
  e.preventDefault();
  const selectVal = document.getElementById("purchaseItemSelect").value;
  const paidPrice = parseFloat(document.getElementById("paidPriceInput").value) || 0;
  const dateBought = document.getElementById("dateBoughtInput").value;

  if (!selectVal) {
    alert(t("selectItemError"));
    return;
  }

  let itemName = "";
  let category = "General";
  let estPrice = 0;
  let needId = null;

  // Only honour the plan link if the user kept the item the modal was opened with
  const planLink = pendingPlanPurchase && pendingPlanPurchase.selectValue === selectVal ? pendingPlanPurchase : null;

  if (selectVal === "CUSTOM") {
    itemName = document.getElementById("customItemNameInput").value.trim();
    if (!itemName) {
      alert(t("selectItemError"));
      return;
    }
    if (planLink) {
      category = planLink.category || "General";
      estPrice = planLink.estPrice || 0;
    }
  } else {
    needId = selectVal;
    const item = appState.needs.find(n => n.id === selectVal);
    if (item) {
      itemName = item.name;
      category = item.category;
      estPrice = planLink ? planLink.estPrice : item.estPrice;
      // Mark item status as bought in master list
      item.status = "bought";
    }
  }

  const purchaseEntry = {
    id: "p_" + Date.now().toString(),
    needId,
    itemName,
    category,
    estPrice,
    paidPrice,
    dateBought,
    createdAt: new Date().toISOString()
  };

  appState.purchases.push(purchaseEntry);

  // Mark corresponding monthly plan item as purchased
  const purchaseMonthKey = getYearMonthKey(dateBought);
  if (appState.monthlyPlans[purchaseMonthKey]) {
    appState.monthlyPlans[purchaseMonthKey].forEach(planItem => {
      if ((needId && planItem.needId === needId) || planItem.itemName === itemName) {
        planItem.purchased = true;
      }
    });
  }
  if (planLink) {
    const linkedItem = (appState.monthlyPlans[planLink.monthKey] || [])[planLink.itemIdx];
    if (linkedItem) linkedItem.purchased = true;
  }

  saveState();
  updateLanguageUI();
  closePurchaseModal();
  
  // Check if purchase causes budget breach
  const totalSpent = appState.purchases.reduce((acc, curr) => acc + (parseFloat(curr.paidPrice) || 0), 0);
  const monthlyLimit = parseFloat(appState.budget.monthlyLimit) || 0;

  if (monthlyLimit > 0 && totalSpent > monthlyLimit) {
    showToast(t("overBudgetToast"), "warning");
  } else {
    showToast(t("purchaseLogged"), "success");
  }
});

// Modal Handlers: Budget Modal
function openBudgetModal() {
  document.getElementById("monthlyBudgetInput").value = appState.budget.monthlyLimit || 500.00;
  
  const categories = ["Food", "Home", "Clothing", "Electronics", "Kids", "Health", "General", "Other"];
  categories.forEach(cat => {
    const input = document.getElementById(`catBudget_${cat}`);
    if (input) {
      input.value = (appState.budget.categoryLimits && appState.budget.categoryLimits[cat]) || "";
    }
  });

  document.getElementById("budgetModal").classList.remove("hidden");
}

function closeBudgetModal() {
  document.getElementById("budgetModal").classList.add("hidden");
}

document.getElementById("budgetForm").addEventListener("submit", function (e) {
  e.preventDefault();
  const monthlyLimit = parseFloat(document.getElementById("monthlyBudgetInput").value) || 0;
  
  const categories = ["Food", "Home", "Clothing", "Electronics", "Kids", "Health", "General", "Other"];
  const categoryLimits = {};
  categories.forEach(cat => {
    const val = parseFloat(document.getElementById(`catBudget_${cat}`).value);
    categoryLimits[cat] = !isNaN(val) && val > 0 ? val : 0;
  });

  appState.budget = {
    monthlyLimit,
    categoryLimits
  };

  saveState();
  updateLanguageUI();
  closeBudgetModal();
  showToast(t("budgetUpdated"), "success");
});

// ==========================================
// MONTHLY SHOPPING PLANS
// ==========================================

function isValidMonthKey(key) {
  return /^\d{4}-\d{2}$/.test(key);
}

function getPlanQty(item) {
  return Math.max(1, parseInt(item.qty, 10) || 1);
}

function renderMonthlyPlans() {
  const container = document.getElementById("plansContainer");
  const emptyState = document.getElementById("plansEmptyState");
  if (!container || !emptyState) return;

  const plans = appState.monthlyPlans;
  const monthKeys = Object.keys(plans).filter(k => isValidMonthKey(k) && Array.isArray(plans[k]) && plans[k].length > 0).sort().reverse();

  if (monthKeys.length === 0) {
    container.innerHTML = "";
    emptyState.classList.remove("hidden");
    return;
  }

  emptyState.classList.add("hidden");

  container.innerHTML = monthKeys.map(monthKey => {
    const items = plans[monthKey] || [];
    const monthTitle = formatYearMonthTitle(monthKey);
    const estimatedTotal = items.reduce((acc, item) => acc + (parseFloat(item.estPrice) || 0) * getPlanQty(item), 0);
    const purchasedCount = items.filter(i => i.purchased).length;
    const createdDate = appState.planMeta[monthKey] && appState.planMeta[monthKey].createdDate;

    const rowsHtml = items.map((item, idx) => {
      const statusClass = item.purchased ? "badge-bought" : "badge-pending";
      const statusText = item.purchased ? t("statusBought") : t("plannedStatus");
      const statusIcon = item.purchased ? "check-circle-2" : "clock";
      const qty = getPlanQty(item);
      const unitPrice = parseFloat(item.estPrice) || 0;

      return `
        <tr class="hover:bg-slate-50/80 transition-colors">
          <td class="py-3.5 px-6 font-semibold text-slate-800">
            <span class="${item.purchased ? 'line-through text-slate-400' : ''}">${escapeHtml(item.itemName)}</span>
          </td>
          <td class="py-3.5 px-6">${getCategoryBadge(item.category)}</td>
          <td class="py-3.5 px-6 text-center font-bold text-slate-700">${qty}</td>
          <td class="py-3.5 px-6 text-right">
            <div class="font-bold text-slate-900">${unitPrice > 0 ? formatMoney(unitPrice * qty) : '-'}</div>
            ${qty > 1 && unitPrice > 0 ? `<div class="text-[11px] text-slate-400 font-medium">${qty} × ${formatMoney(unitPrice)}</div>` : ''}
          </td>
          <td class="py-3.5 px-6 text-center">
            <span class="inline-flex items-center space-x-1 px-3 py-1 rounded-full text-xs font-bold ${statusClass}">
              <i data-lucide="${statusIcon}" class="w-3.5 h-3.5"></i>
              <span>${statusText}</span>
            </span>
          </td>
          <td class="py-3.5 px-6 text-right space-x-2 whitespace-nowrap">
            ${!item.purchased ? `
              <button onclick="logPurchaseFromPlan('${monthKey}', ${idx})" class="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold text-xs rounded-lg transition-colors inline-flex items-center space-x-1 border border-emerald-200">
                <i data-lucide="shopping-bag" class="w-3.5 h-3.5"></i>
                <span>${t("btnBuy")}</span>
              </button>
            ` : ''}
            <button onclick="removeFromPlan('${monthKey}', ${idx})" class="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors" title="${t("removeFromPlan")}">
              <i data-lucide="trash-2" class="w-4 h-4"></i>
            </button>
          </td>
        </tr>
      `;
    }).join("");

    return `
      <div class="glass-card rounded-2xl overflow-hidden border border-slate-200/80">
        <div class="bg-gradient-to-r from-slate-100 via-indigo-50/50 to-slate-100 px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div class="flex items-center space-x-3">
            <div class="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-bold text-xs shadow-sm">
              <i data-lucide="calendar-check" class="w-4 h-4"></i>
            </div>
            <div>
              <h3 class="text-base font-extrabold text-slate-900">${monthTitle}</h3>
              <p class="text-xs text-slate-500 font-medium">${items.length} ${t("planItemCount")} · ${purchasedCount}/${items.length} ${t("statusBought")}</p>
              ${createdDate ? `
                <p class="text-xs text-slate-500 font-medium flex items-center mt-0.5">
                  <i data-lucide="calendar-clock" class="w-3.5 h-3.5 mr-1 text-indigo-500"></i>
                  ${t("planCreationDate")}: <span class="font-bold text-slate-700 ml-1">${formatDateMonthDay(createdDate)}</span>
                </p>
              ` : ''}
            </div>
          </div>
          <div class="flex items-center space-x-2 self-start sm:self-auto">
            <div class="bg-white px-4 py-1.5 rounded-xl border border-slate-200 shadow-sm flex items-center space-x-2">
              <span class="text-xs text-slate-500 font-semibold">${t("planEstTotal")}:</span>
              <span class="text-sm font-black text-indigo-700">${formatMoney(estimatedTotal)}</span>
            </div>
            <button onclick="addMoreItemsToPlan('${monthKey}')" class="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold text-xs rounded-lg transition-colors inline-flex items-center space-x-1 border border-indigo-200">
              <i data-lucide="plus" class="w-3.5 h-3.5"></i>
              <span>${t("addMoreItems")}</span>
            </button>
            <button onclick="deletePlan('${monthKey}')" class="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors" title="${t("deletePlan")}">
              <i data-lucide="trash-2" class="w-4 h-4"></i>
            </button>
          </div>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-500 uppercase tracking-wider">
                <th class="py-3.5 px-6">${t("colItem")}</th>
                <th class="py-3.5 px-6">${t("colCategory")}</th>
                <th class="py-3.5 px-6 text-center">${t("colQty")}</th>
                <th class="py-3.5 px-6 text-right">${t("colEstPrice")}</th>
                <th class="py-3.5 px-6 text-center">${t("colStatus")}</th>
                <th class="py-3.5 px-6 text-right">${t("colActions")}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 text-sm">
              ${rowsHtml}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }).join("");

  lucide.createIcons();
}

// Custom items typed in the plan modal, waiting to be saved with the plan
let planDraftItems = [];

function openCreatePlanModal(preselectedMonth, preselectedNeedId) {
  document.getElementById("planForm").reset();
  planDraftItems = [];
  renderPlanDraftList();

  const now = new Date();
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const defaultMonth = preselectedMonth || `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, '0')}`;
  document.getElementById("planMonthInput").value = defaultMonth;
  document.getElementById("planCreatedDateInput").value = "";
  syncPlanCreatedDate(defaultMonth);
  populatePlanChecklist(defaultMonth);

  if (preselectedNeedId) {
    const cb = document.querySelector(`#planItemsChecklist input[name="planItems"][value="${CSS.escape(preselectedNeedId)}"]`);
    if (cb) cb.checked = true;
  }

  setPlanModalTab("needs");
  document.getElementById("planModal").classList.remove("hidden");
}

function addMoreItemsToPlan(monthKey) {
  openCreatePlanModal(monthKey);
}

function openAddToPlanForNeed(needId) {
  openCreatePlanModal(undefined, needId);
}

// Existing plans keep their recorded creation date; new plans default to today
function syncPlanCreatedDate(monthKey) {
  const input = document.getElementById("planCreatedDateInput");
  const meta = appState.planMeta[monthKey];
  if (meta && meta.createdDate) {
    input.value = meta.createdDate;
  } else if (!input.value) {
    input.value = todayLocalISO();
  }
}

function setPlanModalTab(mode) {
  const activeClass = "flex-1 py-2 rounded-lg text-xs font-bold bg-white text-indigo-600 shadow-sm transition-all flex items-center justify-center space-x-1.5";
  const inactiveClass = "flex-1 py-2 rounded-lg text-xs font-bold text-slate-600 hover:text-slate-900 transition-all flex items-center justify-center space-x-1.5";
  const isCustom = mode === "custom";

  document.getElementById("planTabFromNeedsBtn").className = isCustom ? inactiveClass : activeClass;
  document.getElementById("planTabCustomBtn").className = isCustom ? activeClass : inactiveClass;
  document.getElementById("planFromNeedsContainer").classList.toggle("hidden", isCustom);
  document.getElementById("planCustomContainer").classList.toggle("hidden", !isCustom);

  if (isCustom) document.getElementById("planCustomNameInput").focus();
}

function populatePlanChecklist(monthKey) {
  const checklist = document.getElementById("planItemsChecklist");
  // Every needs list item can be planned, including ones already bought before (e.g. monthly groceries)
  const existingPlanItems = (appState.monthlyPlans[monthKey] || []).map(i => i.needId);
  const availableItems = appState.needs.filter(n => !existingPlanItems.includes(n.id));

  if (availableItems.length === 0) {
    checklist.innerHTML = `<p class="text-sm text-slate-500 text-center py-4">${appState.needs.length === 0 ? t("noNeedsYet") : t("allItemsInPlan")}</p>`;
    return;
  }

  checklist.innerHTML = availableItems.map(item => `
    <div class="flex items-center p-2.5 rounded-lg hover:bg-white transition-colors border border-transparent hover:border-slate-200">
      <label class="flex items-center flex-1 min-w-0 cursor-pointer">
        <input type="checkbox" name="planItems" value="${escapeHtml(item.id)}" class="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500">
        <div class="ml-3 flex-1 min-w-0">
          <span class="text-sm font-semibold text-slate-800">${escapeHtml(item.name)}</span>
          <span class="text-xs text-slate-400 ml-1">(${categoryLabel(item.category)})</span>
          ${item.status === "bought" ? `<span class="ml-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold badge-bought">${t("statusBought")}</span>` : ''}
        </div>
      </label>
      <div class="ml-2 flex flex-col items-center">
        <span class="text-[10px] font-bold text-slate-400 uppercase">${t("colQty")}</span>
        <input type="number" min="1" step="1" value="1" data-qty-for="${escapeHtml(item.id)}" title="${t("quantityLabel")}" class="w-14 px-2 py-1 bg-white border border-slate-200 rounded-lg text-sm font-semibold text-center focus:outline-none focus:ring-2 focus:ring-indigo-500">
      </div>
      <div class="ml-2 flex flex-col items-center">
        <span class="text-[10px] font-bold text-slate-400 uppercase">${t("currencySymbol")}</span>
        <input type="number" min="0" step="0.01" value="${parseFloat(item.estPrice) || ""}" placeholder="0.00" data-price-for="${escapeHtml(item.id)}" title="${t("unitPriceLabel")}" class="w-20 px-2 py-1 bg-white border border-slate-200 rounded-lg text-sm font-semibold text-right focus:outline-none focus:ring-2 focus:ring-indigo-500">
      </div>
    </div>
  `).join("");
}

function addCustomItemToDraft() {
  const nameInput = document.getElementById("planCustomNameInput");
  const qtyInput = document.getElementById("planCustomQtyInput");
  const priceInput = document.getElementById("planCustomPriceInput");

  const itemName = nameInput.value.trim();
  if (!itemName) {
    alert(t("enterItemName"));
    nameInput.focus();
    return;
  }

  planDraftItems.push({
    itemName,
    qty: Math.max(1, parseInt(qtyInput.value, 10) || 1),
    category: document.getElementById("planCustomCategorySelect").value,
    estPrice: parseFloat(priceInput.value) || 0
  });

  nameInput.value = "";
  qtyInput.value = "1";
  priceInput.value = "";
  renderPlanDraftList();
  nameInput.focus();
}

function removePlanDraftItem(idx) {
  planDraftItems.splice(idx, 1);
  renderPlanDraftList();
}

function renderPlanDraftList() {
  const container = document.getElementById("planDraftContainer");
  const list = document.getElementById("planDraftList");

  if (planDraftItems.length === 0) {
    container.classList.add("hidden");
    list.innerHTML = "";
    return;
  }

  container.classList.remove("hidden");
  list.innerHTML = planDraftItems.map((item, idx) => `
    <div class="flex items-center justify-between bg-white border border-slate-200 rounded-xl px-3 py-2">
      <div class="min-w-0">
        <span class="text-sm font-semibold text-slate-800">${escapeHtml(item.itemName)}</span>
        <span class="text-xs text-slate-400 ml-1">× ${item.qty} · ${categoryLabel(item.category)}</span>
      </div>
      <div class="flex items-center space-x-2">
        <span class="text-sm font-bold text-slate-700 whitespace-nowrap">${item.estPrice > 0 ? formatMoney(item.estPrice * item.qty) : '-'}</span>
        <button type="button" onclick="removePlanDraftItem(${idx})" class="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors" title="${t("btnDelete")}">
          <i data-lucide="x" class="w-4 h-4"></i>
        </button>
      </div>
    </div>
  `).join("");
  lucide.createIcons();
}

function closePlanModal() {
  document.getElementById("planModal").classList.add("hidden");
}

function deletePlan(monthKey) {
  if (confirm(t("confirmDeletePlan"))) {
    delete appState.monthlyPlans[monthKey];
    delete appState.planMeta[monthKey];
    saveState();
    renderMonthlyPlans();
    showToast(t("planDeleted"), "info");
  }
}

function removeFromPlan(monthKey, itemIdx) {
  const plan = appState.monthlyPlans[monthKey];
  if (!plan) return;
  plan.splice(itemIdx, 1);
  if (plan.length === 0) {
    delete appState.monthlyPlans[monthKey];
    delete appState.planMeta[monthKey];
  }
  saveState();
  renderMonthlyPlans();
  showToast(t("itemRemovedFromPlan"), "info");
}

function logPurchaseFromPlan(monthKey, itemIdx) {
  const plan = appState.monthlyPlans[monthKey];
  if (!plan || !plan[itemIdx]) return;
  const planItem = plan[itemIdx];
  const linkedNeed = planItem.needId && appState.needs.find(n => n.id === planItem.needId);

  openLogPurchaseModal(linkedNeed ? planItem.needId : "", {
    monthKey,
    itemIdx,
    selectValue: linkedNeed ? planItem.needId : "CUSTOM",
    customName: linkedNeed ? "" : planItem.itemName,
    category: planItem.category,
    estPrice: (parseFloat(planItem.estPrice) || 0) * getPlanQty(planItem)
  });
}

document.getElementById("planForm").addEventListener("submit", function (e) {
  e.preventDefault();
  const monthKey = document.getElementById("planMonthInput").value;
  const createdDate = document.getElementById("planCreatedDateInput").value;
  if (!monthKey || !createdDate) {
    alert(t("fillRequired"));
    return;
  }

  // A name typed in the custom form but not yet added to the list is saved too
  if (document.getElementById("planCustomNameInput").value.trim()) {
    addCustomItemToDraft();
  }

  const checkboxes = document.querySelectorAll('#planItemsChecklist input[name="planItems"]:checked');
  const planExists = (appState.monthlyPlans[monthKey] || []).length > 0;
  const hasNewItems = checkboxes.length > 0 || planDraftItems.length > 0;

  if (!hasNewItems && !planExists) {
    alert(t("noItemsSelected"));
    return;
  }

  if (!appState.monthlyPlans[monthKey]) {
    appState.monthlyPlans[monthKey] = [];
  }
  const plan = appState.monthlyPlans[monthKey];
  const addedAt = new Date().toISOString();

  checkboxes.forEach(cb => {
    const item = appState.needs.find(n => n.id === cb.value);
    if (!item || plan.some(pi => pi.needId === item.id)) return;
    const qtyInput = document.querySelector(`#planItemsChecklist input[data-qty-for="${CSS.escape(item.id)}"]`);
    const priceInput = document.querySelector(`#planItemsChecklist input[data-price-for="${CSS.escape(item.id)}"]`);
    plan.push({
      needId: item.id,
      itemName: item.name,
      category: item.category,
      qty: Math.max(1, parseInt(qtyInput && qtyInput.value, 10) || 1),
      // Price entered for this plan only; the needs list item keeps its own estimate
      estPrice: parseFloat(priceInput && priceInput.value) || 0,
      addedAt,
      purchased: false
    });
  });

  planDraftItems.forEach(draft => {
    plan.push({ needId: null, ...draft, addedAt, purchased: false });
  });
  planDraftItems = [];

  appState.planMeta[monthKey] = { ...(appState.planMeta[monthKey] || {}), createdDate };

  saveState();
  updateLanguageUI();
  closePlanModal();
  showToast(hasNewItems ? t("itemAddedToPlan") : t("planUpdated"), "success");
});

document.getElementById("planMonthInput").addEventListener("change", function (e) {
  populatePlanChecklist(e.target.value);
  syncPlanCreatedDate(e.target.value);
});

document.getElementById("planTabFromNeedsBtn").addEventListener("click", () => setPlanModalTab("needs"));
document.getElementById("planTabCustomBtn").addEventListener("click", () => setPlanModalTab("custom"));
document.getElementById("planAddCustomBtn").addEventListener("click", addCustomItemToDraft);

// Enter in the custom item fields adds the item to the list instead of submitting the form
["planCustomNameInput", "planCustomQtyInput", "planCustomPriceInput"].forEach(id => {
  document.getElementById(id).addEventListener("keydown", function (e) {
    if (e.key === "Enter") {
      e.preventDefault();
      addCustomItemToDraft();
    }
  });
});

// Item selection change in purchase modal
document.getElementById("purchaseItemSelect").addEventListener("change", function (e) {
  const val = e.target.value;
  const customContainer = document.getElementById("customItemContainer");
  const paidPriceInput = document.getElementById("paidPriceInput");

  if (val === "CUSTOM") {
    customContainer.classList.remove("hidden");
    paidPriceInput.value = "";
  } else {
    customContainer.classList.add("hidden");
    const item = appState.needs.find(n => n.id === val);
    if (item) {
      paidPriceInput.value = item.estPrice;
    }
  }
});

// Search & Filter Listeners
document.getElementById("searchInput").addEventListener("input", function (e) {
  appState.searchQuery = e.target.value;
  renderNeedsTable();
});

document.getElementById("categoryFilter").addEventListener("change", function (e) {
  appState.categoryFilter = e.target.value;
  renderNeedsTable();
});

document.getElementById("monthFilterSelect").addEventListener("change", function (e) {
  appState.monthFilter = e.target.value;
  renderPurchasesTable();
});

// Language Select Change
document.getElementById("langSelect").addEventListener("change", function (e) {
  appState.currentLang = e.target.value;
  saveState();
  updateLanguageUI();
});

// Tabs Navigation
document.getElementById("tabNeeds").addEventListener("click", function () {
  appState.currentTab = "needs";
  document.getElementById("needsSection").classList.remove("hidden");
  document.getElementById("purchasesSection").classList.add("hidden");
  document.getElementById("plansSection").classList.add("hidden");

  document.getElementById("tabNeeds").className = "flex-1 justify-center px-2 sm:px-5 py-2.5 rounded-lg text-sm font-bold transition-all shadow-sm bg-white text-indigo-600 flex items-center space-x-2";
  document.getElementById("tabPurchases").className = "flex-1 justify-center px-2 sm:px-5 py-2.5 rounded-lg text-sm font-bold text-slate-600 hover:text-slate-900 transition-all flex items-center space-x-2";
  document.getElementById("tabPlans").className = "flex-1 justify-center px-2 sm:px-5 py-2.5 rounded-lg text-sm font-bold text-slate-600 hover:text-slate-900 transition-all flex items-center space-x-2";
});

document.getElementById("tabPurchases").addEventListener("click", function () {
  appState.currentTab = "purchases";
  document.getElementById("purchasesSection").classList.remove("hidden");
  document.getElementById("needsSection").classList.add("hidden");
  document.getElementById("plansSection").classList.add("hidden");

  document.getElementById("tabPurchases").className = "flex-1 justify-center px-2 sm:px-5 py-2.5 rounded-lg text-sm font-bold transition-all shadow-sm bg-white text-emerald-600 flex items-center space-x-2";
  document.getElementById("tabNeeds").className = "flex-1 justify-center px-2 sm:px-5 py-2.5 rounded-lg text-sm font-bold text-slate-600 hover:text-slate-900 transition-all flex items-center space-x-2";
  document.getElementById("tabPlans").className = "flex-1 justify-center px-2 sm:px-5 py-2.5 rounded-lg text-sm font-bold text-slate-600 hover:text-slate-900 transition-all flex items-center space-x-2";
});

// Modal Triggers
document.getElementById("openAddModalBtn").addEventListener("click", openAddNeedModal);
document.getElementById("closeNeedModalBtn").addEventListener("click", closeNeedModal);
document.getElementById("cancelNeedModalBtn").addEventListener("click", closeNeedModal);

document.getElementById("openLogPurchaseModalBtn").addEventListener("click", () => openLogPurchaseModal());
document.getElementById("closePurchaseModalBtn").addEventListener("click", closePurchaseModal);
document.getElementById("cancelPurchaseModalBtn").addEventListener("click", closePurchaseModal);

document.getElementById("openBudgetModalBtn").addEventListener("click", openBudgetModal);
document.getElementById("closeBudgetModalBtn").addEventListener("click", closeBudgetModal);
document.getElementById("cancelBudgetModalBtn").addEventListener("click", closeBudgetModal);

// Monthly Plans Tab
document.getElementById("tabPlans").addEventListener("click", function () {
  appState.currentTab = "plans";
  document.getElementById("plansSection").classList.remove("hidden");
  document.getElementById("needsSection").classList.add("hidden");
  document.getElementById("purchasesSection").classList.add("hidden");

  document.getElementById("tabPlans").className = "flex-1 justify-center px-2 sm:px-5 py-2.5 rounded-lg text-sm font-bold transition-all shadow-sm bg-white text-indigo-600 flex items-center space-x-2";
  document.getElementById("tabNeeds").className = "flex-1 justify-center px-2 sm:px-5 py-2.5 rounded-lg text-sm font-bold text-slate-600 hover:text-slate-900 transition-all flex items-center space-x-2";
  document.getElementById("tabPurchases").className = "flex-1 justify-center px-2 sm:px-5 py-2.5 rounded-lg text-sm font-bold text-slate-600 hover:text-slate-900 transition-all flex items-center space-x-2";
});

// Monthly Plan Modal Triggers
document.getElementById("openCreatePlanModalBtn").addEventListener("click", function () { openCreatePlanModal(); });
document.getElementById("closePlanModalBtn").addEventListener("click", closePlanModal);
document.getElementById("cancelPlanModalBtn").addEventListener("click", closePlanModal);

// Data Dropdown Toggle
const dataMenuBtn = document.getElementById("dataMenuBtn");
const dataMenuDropdown = document.getElementById("dataMenuDropdown");

dataMenuBtn.addEventListener("click", function (e) {
  e.stopPropagation();
  dataMenuDropdown.classList.toggle("hidden");
});

document.addEventListener("click", function () {
  dataMenuDropdown.classList.add("hidden");
});

// Data Export & Import & Clear
document.getElementById("exportBtn").addEventListener("click", function () {
  // Blob download works on phones too (large data: URLs are blocked by mobile browsers)
  const blob = new Blob([JSON.stringify(appState, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const downloadAnchor = document.createElement('a');
  downloadAnchor.setAttribute("href", url);
  downloadAnchor.setAttribute("download", `family_tracker_backup_${todayLocalISO()}.json`);
  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

document.getElementById("importInput").addEventListener("change", function (e) {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function (event) {
    try {
      const imported = JSON.parse(event.target.result);
      if (imported.needs && Array.isArray(imported.needs)) {
        appState.needs = imported.needs;
      }
      if (imported.purchases && Array.isArray(imported.purchases)) {
        appState.purchases = imported.purchases;
      }
      if (imported.budget) {
        appState.budget = imported.budget;
      }
      if (imported.currentLang) {
        appState.currentLang = imported.currentLang;
      }
      if (imported.monthlyPlans && typeof imported.monthlyPlans === 'object') {
        appState.monthlyPlans = imported.monthlyPlans;
      }
      if (imported.planMeta && typeof imported.planMeta === 'object') {
        appState.planMeta = imported.planMeta;
      }
      if (!translations[appState.currentLang]) {
        appState.currentLang = "en";
      }
      saveState();
      updateLanguageUI();
      showToast(t("importSuccess"), "success");
    } catch (err) {
      alert(t("invalidJson"));
    }
  };
  reader.readAsText(file);
});

document.getElementById("clearBtn").addEventListener("click", function () {
  if (confirm(t("confirmClear"))) {
    appState.needs = [];
    appState.purchases = [];
    saveState();
    updateLanguageUI();
    showToast(t("dataCleared"), "info");
  }
});

// Toast Notifications Helper
function showToast(message, type = "success") {
  const container = document.getElementById("toastContainer");
  const toast = document.createElement("div");

  const bgColor = type === "success" ? "bg-slate-900 text-white" : "bg-indigo-900 text-white";
  const icon = type === "success" ? "check-circle" : "info";

  toast.className = `${bgColor} px-4 py-3 rounded-2xl shadow-xl flex items-center space-x-3 text-sm font-semibold transform transition-all duration-300 translate-y-4 opacity-0 pointer-events-auto`;
  toast.innerHTML = `
    <i data-lucide="${icon}" class="w-5 h-5 text-emerald-400"></i>
    <span>${message}</span>
  `;

  container.appendChild(toast);
  lucide.createIcons();

  requestAnimationFrame(() => {
    toast.classList.remove("translate-y-4", "opacity-0");
  });

  setTimeout(() => {
    toast.classList.add("opacity-0", "translate-y-4");
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

// Utility: HTML Escaping
function escapeHtml(str) {
  if (!str) return "";
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

// Initialize App
document.addEventListener("DOMContentLoaded", function () {
  updateLanguageUI();
  lucide.createIcons();
});

// Offline / installable app support. Skipped on plain localhost:8000 so the cached
// app never takes over other projects you serve on that port.
if ("serviceWorker" in navigator && !["localhost", "127.0.0.1"].includes(location.hostname)) {
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("sw.js").catch(err => console.warn("Offline mode unavailable:", err));
  });
}

// "Install app" button: the browser's own install prompt where there is one
// (Android, Chrome/Edge on computers); step-by-step help on iPhone/iPad.
(function setupInstallButton() {
  const buttons = document.querySelectorAll(".install-trigger");
  const show = visible => buttons.forEach(b => b.classList.toggle("hidden", !visible));
  const isInstalled = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  let installPrompt = null;

  if (isInstalled()) return;
  // Always offer it: browsers with an install prompt install in one tap, others get step-by-step help
  show(true);

  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault();
    installPrompt = e;
    show(true);
  });
  window.addEventListener("appinstalled", () => show(false));

  buttons.forEach(btn => btn.addEventListener("click", async () => {
    if (installPrompt) {
      installPrompt.prompt();
      const { outcome } = await installPrompt.userChoice;
      if (outcome === "accepted") show(false);
      installPrompt = null;
      return;
    }
    document.getElementById("installHelpText").textContent = t(isIos ? "installHelpIos" : "installHelpOther");
    document.getElementById("installModal").classList.remove("hidden");
  }));
  document.getElementById("closeInstallModalBtn").addEventListener("click", () =>
    document.getElementById("installModal").classList.add("hidden"));
})();

// Ask the browser not to clear this app's saved data when the phone is low on space
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist().catch(() => {});
}
