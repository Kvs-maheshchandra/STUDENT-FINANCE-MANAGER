// ===== Config =====
const DEFAULT_API_BASE = "http://localhost:8000";

function getConfig() {
  return {
    apiBase: localStorage.getItem("apiBase") || DEFAULT_API_BASE,
    token: localStorage.getItem("token") || "",
  };
}

function setConfig({ apiBase, token }) {
  if (apiBase !== undefined) localStorage.setItem("apiBase", apiBase);
  if (token !== undefined) localStorage.setItem("token", token);
}

function headers() {
  const { token } = getConfig();
  const h = { "Content-Type": "application/json" };
  if (token) h["Authorization"] = `Bearer ${token}`;
  return h;
}

// ===== UI Elements =====
const totalSpendEl = document.getElementById("totalSpend");
const projectedSpendEl = document.getElementById("projectedSpend");
const goalProgressEl = document.getElementById("goalProgress");
const alertsListEl = document.getElementById("alertsList");
const txTableEl = document.getElementById("transactionsTable");
const loadStatusEl = document.getElementById("loadStatus");
const apiBaseInput = document.getElementById("apiBaseInput");
const tokenInput = document.getElementById("tokenInput");
const saveConfigBtn = document.getElementById("saveConfigBtn");
const configStatus = document.getElementById("configStatus");
const txForm = document.getElementById("txForm");
const txStatus = document.getElementById("txStatus");
const refreshBtn = document.getElementById("refreshBtn");

let categoryChart;

// ===== Init Config UI =====
(function initConfig() {
  const { apiBase, token } = getConfig();
  apiBaseInput.value = apiBase;
  tokenInput.value = token;
  saveConfigBtn.addEventListener("click", async () => {
    setConfig({ apiBase: apiBaseInput.value.trim(), token: tokenInput.value.trim() });
    configStatus.textContent = "Saved. Refreshing…";
    await loadAll();
    setTimeout(() => (configStatus.textContent = ""), 1200);
  });
})();

// ===== Helpers =====
function fmtCurrency(n) {
  if (n === null || n === undefined || isNaN(n)) return "₹0";
  return "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

function setLoading(msg) {
  loadStatusEl.textContent = msg || "";
}

async function apiGet(path) {
  const { apiBase } = getConfig();
  const res = await fetch(`${apiBase}${path}`, { headers: headers() });
  if (!res.ok) throw new Error(`GET ${path} ${res.status}`);
  return res.json();
}

async function apiPost(path, body) {
  const { apiBase } = getConfig();
  const res = await fetch(`${apiBase}${path}`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`POST ${path} ${res.status} ${text}`);
  }
  return res.json();
}

// ===== Load Data =====
async function loadSpendAndChart() {
  setLoading("Loading analytics…");
  try {
    // Expect backend to return:
    // { total: number, projection: number, byCategory: [{category, amount}] }
    const data = await apiGet("/analytics/spend");
    totalSpendEl.textContent = fmtCurrency(data.total || 0);
    projectedSpendEl.textContent = fmtCurrency(data.projection || 0);

    const labels = (data.byCategory || []).map(c => c.category);
    const values = (data.byCategory || []).map(c => c.amount);

    // create or update chart
    const ctx = document.getElementById("categoryChart").getContext("2d");
    if (!categoryChart) {
      categoryChart = new Chart(ctx, {
        type: "doughnut",
        data: {
          labels,
          datasets: [{
            data: values,
            backgroundColor: ["#4f46e5", "#06b6d4", "#f59e0b", "#ef4444", "#10b981", "#8b5cf6", "#14b8a6"],
          }],
        },
        options: { plugins: { legend: { position: "bottom" } } },
      });
    } else {
      categoryChart.data.labels = labels;
      categoryChart.data.datasets[0].data = values;
      categoryChart.update();
    }
    setLoading("");
  } catch (e) {
    setLoading("Failed to load analytics. Check API base URL and CORS.");
    console.error(e);
  }
}

async function loadAlerts() {
  alertsListEl.innerHTML = "";
  try {
    // Expect: { alerts: [{category, message, level}] }
    const { alerts } = await apiGet("/alerts");
    if (!alerts || alerts.length === 0) {
      const li = document.createElement("li");
      li.className = "muted";
      li.textContent = "No alerts.";
      alertsListEl.appendChild(li);
      return;
    }
    alerts.forEach(a => {
      const li = document.createElement("li");
      const levelClass =
        a.level === "critical" ? "alert-critical" :
        a.level === "warning" ? "alert-warning" :
        "alert-predictive";
      li.className = levelClass;
      li.textContent = `${a.category}: ${a.message}`;
      alertsListEl.appendChild(li);
    });
  } catch (e) {
    const li = document.createElement("li");
    li.className = "muted";
    li.textContent = "Failed to load alerts.";
    alertsListEl.appendChild(li);
    console.error(e);
  }
}

async function loadTransactions() {
  txTableEl.innerHTML = "";
  try {
    // Expect: { transactions: [{date, merchant, category, amount}] } OR array
    let data = await apiGet("/transactions");
    let txs = Array.isArray(data) ? data : (data.transactions || []);
    if (txs.length === 0) {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td colspan="4" class="muted">No transactions yet.</td>`;
      txTableEl.appendChild(tr);
      return;
    }
    // recent first
    txs.sort((a,b) => new Date(b.date) - new Date(a.date));
    txs.slice(0, 20).forEach(t => {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${t.date}</td>
        <td>${t.merchant || "-"}</td>
        <td>${t.category || "-"}</td>
        <td>${fmtCurrency(t.amount)}</td>
      `;
      txTableEl.appendChild(tr);
    });
  } catch (e) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td colspan="4" class="muted">Failed to load transactions.</td>`;
    txTableEl.appendChild(tr);
    console.error(e);
  }
}

// Goals progress placeholder (until you wire /goals)
async function loadGoalsProgress() {
  try {
    // If backend returns { goals: [...] } compute a simple %; else leave blank
    const resp = await apiGet("/goals").catch(() => null);
    if (!resp || !resp.goals || resp.goals.length === 0) {
      goalProgressEl.textContent = "—";
      return;
    }
    // Example: average of saved/target for all goals
    const ratios = resp.goals
      .filter(g => g.target_amount > 0)
      .map(g => Math.min(1, (g.saved_amount || 0) / g.target_amount));
    const pct = Math.round((ratios.reduce((a,b)=>a+b,0)/ratios.length)*100);
    goalProgressEl.textContent = `${pct}%`;
  } catch {
    goalProgressEl.textContent = "—";
  }
}

async function loadAll() {
  await Promise.all([
    loadSpendAndChart(),
    loadAlerts(),
    loadTransactions(),
    loadGoalsProgress(),
  ]);
}

refreshBtn.addEventListener("click", loadAll);

// ===== Add Transaction =====
txForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  txStatus.textContent = "";
  const fd = new FormData(txForm);
  const payload = {
    date: fd.get("date"),
    amount: parseFloat(fd.get("amount")),
    merchant: fd.get("merchant") || null,
    description: fd.get("description") || null,
  };
  // basic validation
  if (!payload.date || isNaN(payload.amount)) {
    txStatus.textContent = "Please provide date and amount.";
    return;
  }
  try {
    txForm.querySelector("button[type=submit]").disabled = true;
    const created = await apiPost("/transactions", payload);
    txStatus.textContent = "Added!";
    // Prepend to table
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${created.date}</td>
      <td>${created.merchant || "-"}</td>
      <td>${created.category || "-"}</td>
      <td>${fmtCurrency(created.amount)}</td>
    `;
    txTableEl.prepend(tr);
    // Refresh analytics & alerts
    await Promise.all([loadSpendAndChart(), loadAlerts()]);
    txForm.reset();
    setTimeout(() => (txStatus.textContent = ""), 1200);
  } catch (e) {
    txStatus.textContent = "Failed to add. Check API/CORS.";
    console.error(e);
  } finally {
    txForm.querySelector("button[type=submit]").disabled = false;
  }
});

// ===== Boot =====
loadAll();
