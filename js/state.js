// js/state.js
export const el = (id) => document.getElementById(id);

export const state = {
  currentUser: null,
  currentCurrency: "INR",
  ledgersCache: [],
  rawBalancesCache: { accounts: {}, txCount: 0 },
  txsCache: [],
  lastTxDoc: null,
  activeView: "overview",
  activeReport: "ie",
  pendingConfirmAction: null
};

export function fmt(amount) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: state.currentCurrency,
    maximumFractionDigits: 2
  }).format(Number(amount || 0));
}

export function escapeHtml(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function switchView(viewName) {
  state.activeView = viewName;
  document.querySelectorAll(".view-panel").forEach((p) => {
    p.classList.toggle("hidden", p.id !== `view-${viewName}`);
  });
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.classList.toggle("active-tab", btn.dataset.view === viewName);
  });
}

export function openConfirm({ title, message, onConfirm }) {
  el("confirm-title").textContent = title;
  el("confirm-message").textContent = message;
  state.pendingConfirmAction = onConfirm;
  el("modal-confirm").classList.remove("hidden");
}

export function closeModal(id) {
  el(id).classList.add("hidden");
}
