// js/app.js
import { auth } from "./firebase.js";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  clearUserCache,
  ensureUserBootstrap,
  setUserCurrency,
  fetchLedgers,
  fetchRawBalances,
  fetchTransactionsPage,
  hydrateSummaryFromCache
} from "./db.js";
import { el, state, fmt, switchView, closeModal } from "./state.js";
import { renderLedgerSelects, bindOverviewEvents } from "./overview.js";
import { renderTransactions, bindTransactionsEvents } from "./transactions.js";
import { renderManageLedgers, bindLedgersEvents } from "./ledgers.js";
import { renderBalances, renderReport, bindStatementsEvents } from "./statements.js";

function renderAll() {
  const summary = hydrateSummaryFromCache(state.ledgersCache, state.rawBalancesCache);
  el("stat-income").textContent = fmt(summary.income);
  el("stat-expense").textContent = fmt(summary.expense);
  el("stat-surplus").textContent = fmt(summary.surplus);
  el("stat-assets").textContent = fmt(summary.assets);

  renderLedgerSelects();
  renderTransactions();
  renderBalances(summary);
  renderManageLedgers();
  renderReport(summary);
}

async function loadWorkspace({ forceRefresh = false } = {}) {
  if (!state.currentUser) return;
  const uid = state.currentUser.uid;
  const [ledgers, rawBalances, page] = await Promise.all([
    fetchLedgers(uid, { forceRefresh }),
    fetchRawBalances(uid, { forceRefresh }),
    fetchTransactionsPage(uid, { pageSize: 25, forceRefresh })
  ]);
  state.ledgersCache = ledgers;
  state.rawBalancesCache = rawBalances;
  state.txsCache = page.rows;
  state.lastTxDoc = page.lastDoc;
  el("btn-load-more").classList.toggle("hidden", !page.hasMore);

  const hasAccountBalances = Object.keys(rawBalances?.accounts || {}).length > 0;
  if (!hasAccountBalances && page.rows.length > 0) {
    console.warn("Transactions exist, but summary/balances accounts map is empty.");
  }

  renderAll();
}

// Navigation & shared modals
document.querySelectorAll(".tab-btn").forEach((btn) =>
  btn.addEventListener("click", () => switchView(btn.dataset.view))
);
document.querySelectorAll("[data-view-jump]").forEach((btn) =>
  btn.addEventListener("click", () => switchView(btn.dataset.viewJump))
);
document.querySelectorAll("[data-close]").forEach((btn) =>
  btn.addEventListener("click", () => closeModal(btn.dataset.close))
);
el("btn-confirm-yes").addEventListener("click", async () => {
  const fn = state.pendingConfirmAction;
  state.pendingConfirmAction = null;
  closeModal("modal-confirm");
  if (fn) await fn();
});

// Auth & topbar
el("auth-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  el("auth-error").textContent = "";
  try {
    await signInWithEmailAndPassword(auth, el("auth-email").value, el("auth-password").value);
  } catch (err) {
    el("auth-error").textContent = err.message;
  }
});
el("btn-signup").addEventListener("click", async () => {
  el("auth-error").textContent = "";
  try {
    await createUserWithEmailAndPassword(auth, el("auth-email").value, el("auth-password").value);
  } catch (err) {
    el("auth-error").textContent = err.message;
  }
});
el("btn-signout").addEventListener("click", async () => {
  if (state.currentUser) clearUserCache(state.currentUser.uid);
  await signOut(auth);
});
el("btn-refresh").addEventListener("click", async () => {
  const btn = el("btn-refresh");
  const prevText = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Refreshing...";
  try {
    await loadWorkspace({ forceRefresh: true });
  } catch (err) {
    console.error("Refresh failed:", err);
    alert(err?.message || "Could not refresh data from Firestore.");
  } finally {
    btn.disabled = false;
    btn.textContent = prevText;
  }
});
el("currency-select").addEventListener("change", async () => {
  if (!state.currentUser) return;
  state.currentCurrency = el("currency-select").value;
  await setUserCurrency(state.currentUser.uid, state.currentCurrency);
  renderAll();
});

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((err) => {
      console.warn("Service worker registration failed:", err);
    });
  });
}

// Bind feature modules
bindOverviewEvents(renderAll);
bindTransactionsEvents(renderAll);
bindLedgersEvents(renderAll);
bindStatementsEvents();
registerServiceWorker();

onAuthStateChanged(auth, async (user) => {
  state.currentUser = user;
  if (!user) {
    el("app-view").classList.add("hidden");
    el("auth-view").classList.remove("hidden");
    return;
  }
  el("auth-view").classList.add("hidden");
  el("app-view").classList.remove("hidden");
  el("user-label").textContent = ` · ${user.email}`;

  const profile = await ensureUserBootstrap(user);
  state.currentCurrency = profile?.currency || "INR";
  el("currency-select").value = state.currentCurrency;

  await loadWorkspace({ forceRefresh: false });
});
