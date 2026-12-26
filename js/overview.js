// js/overview.js
import { el, state, escapeHtml } from "./state.js";
import {
  BS_TYPES,
  buildSimpleEntryLines,
  buildOpeningBalanceLines,
  buildAdjustmentLines
} from "./accounting.js";
import { createLedger, postJournalEntryAtomic } from "./db.js";

export function renderObSelects() {
  const active = state.ledgersCache.filter((l) => l.active !== false);
  const bsPool = active.filter((l) => BS_TYPES.has(l.type));
  const targetPool = bsPool.length ? bsPool : active;

  el("ob-ledger").innerHTML = targetPool
    .map((l) => `<option value="${l.id}">${escapeHtml(l.name)} (${l.type})</option>`)
    .join("");

  const target = targetPool.find((l) => l.id === el("ob-ledger").value);
  if (target) {
    el("ob-side").value =
      target.type === "Asset" ? "Dr" : target.type === "Equity" ? "Equity" : "Cr";
  }
}

export function renderAdjSelects() {
  const active = state.ledgersCache.filter((l) => l.active !== false);
  const expensePool = active.filter((l) => l.type === "Expense");
  const assetPool = active.filter((l) => l.type === "Asset");

  el("adj-expense").innerHTML = expensePool.length
    ? expensePool
        .map((l) => `<option value="${l.id}">${escapeHtml(l.name)} (${l.type})</option>`)
        .join("")
    : `<option value="" disabled selected>Create an Expense ledger first</option>`;

  el("adj-contra").innerHTML = assetPool.length
    ? assetPool
        .map((l) => `<option value="${l.id}">${escapeHtml(l.name)} (${l.type})</option>`)
        .join("")
    : `<option value="" disabled selected>Create an Asset ledger first</option>`;
}

export function renderLedgerSelects() {
  const active = state.ledgersCache.filter((l) => l.active !== false);
  const mode = el("tx-mode").value;

  const bsPool = active.filter((l) => BS_TYPES.has(l.type));
  const assetPool = active.filter((l) => l.type === "Asset");

  const offsetPool =
    mode === "Transfer"
      ? (bsPool.length ? bsPool : active)
      : (assetPool.length ? assetPool : active);

  const categoryPool =
    mode === "Transfer"
      ? bsPool
      : mode === "Income"
      ? active.filter((l) => l.type === "Income")
      : mode === "Expense"
      ? active.filter((l) => l.type === "Expense")
      : active;

  const finalCategories = categoryPool.length ? categoryPool : active;

  el("tx-offset").innerHTML = offsetPool
    .map((l) => `<option value="${l.id}">${escapeHtml(l.name)} (${l.type})</option>`)
    .join("");
  el("tx-ledger").innerHTML = finalCategories
    .map((l) => `<option value="${l.id}">${escapeHtml(l.name)} (${l.type})</option>`)
    .join("");

  const allOpts = active
    .map((l) => `<option value="${l.id}">${escapeHtml(l.name)} (${l.type})</option>`)
    .join("");
  el("edit-tx-offset").innerHTML = allOpts;
  el("edit-tx-ledger").innerHTML = allOpts;

  renderObSelects();
  renderAdjSelects();
}

export function bindOverviewEvents(renderAll) {
  el("tx-mode").addEventListener("change", renderLedgerSelects);

  el("ob-ledger").addEventListener("change", () => {
    const target = state.ledgersCache.find((l) => l.id === el("ob-ledger").value);
    if (target) {
      el("ob-side").value =
        target.type === "Asset" ? "Dr" : target.type === "Equity" ? "Equity" : "Cr";
    }
  });

  el("tx-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.currentUser) return;
    const mode = el("tx-mode").value;
    const offsetLedger = state.ledgersCache.find((l) => l.id === el("tx-offset").value);
    const categoryLedger = state.ledgersCache.find((l) => l.id === el("tx-ledger").value);
    if (!offsetLedger || !categoryLedger) return;

    if (mode === "Transfer" && offsetLedger.id === categoryLedger.id) {
      alert("Source and destination accounts must be different.");
      return;
    }
    try {
      const rawLines = buildSimpleEntryLines({
        mode,
        amount: el("tx-amount").value,
        offsetLedger,
        categoryLedger
      });
      const { entry, rawBalances } = await postJournalEntryAtomic(state.currentUser.uid, {
        mode,
        note: el("tx-note").value,
        rawLines,
        ledgers: state.ledgersCache
      });
      state.rawBalancesCache = rawBalances;
      state.txsCache = [entry, ...state.txsCache];
      e.target.reset();
      renderAll();
    } catch (err) {
      alert(err.message);
    }
  });

  el("ob-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.currentUser) return;

    const targetLedger = state.ledgersCache.find((l) => l.id === el("ob-ledger").value);
    const sideChoice = el("ob-side").value;
    if (!targetLedger) return;

    let equityLedger = state.ledgersCache.find(
      (l) => l.type === "Equity" && l.id !== targetLedger.id
    );
    if (!equityLedger) {
      equityLedger = await createLedger(state.currentUser.uid, {
        name: "Opening Capital / Equity",
        type: "Equity"
      });
      state.ledgersCache = [...state.ledgersCache, equityLedger];
    }

    const side = sideChoice === "Dr" ? "Dr" : "Cr";
    try {
      const rawLines = buildOpeningBalanceLines({
        amount: el("ob-amount").value,
        targetLedger,
        equityLedger,
        side
      });
      const { entry, rawBalances } = await postJournalEntryAtomic(state.currentUser.uid, {
        mode: "OB",
        note: el("ob-note").value || `Opening Balance (${sideChoice})`,
        rawLines,
        ledgers: state.ledgersCache
      });
      state.rawBalancesCache = rawBalances;
      state.txsCache = [entry, ...state.txsCache];
      e.target.reset();
      renderAll();
    } catch (err) {
      alert(err.message);
    }
  });

  el("adj-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.currentUser) return;

    const kind = el("adj-kind").value;
    const expenseLedger = state.ledgersCache.find((l) => l.id === el("adj-expense").value);
    const contraAssetLedger = state.ledgersCache.find((l) => l.id === el("adj-contra").value);
    if (!expenseLedger || !contraAssetLedger) {
      alert("Select both an Expense ledger and an Asset/Contra ledger.");
      return;
    }
    if (expenseLedger.type !== "Expense" || contraAssetLedger.type !== "Asset") {
      alert("Adjustments must debit an Expense ledger and credit an Asset ledger.");
      return;
    }

    try {
      const rawLines = buildAdjustmentLines({
        amount: el("adj-amount").value,
        expenseLedger,
        contraAssetLedger
      });
      const { entry, rawBalances } = await postJournalEntryAtomic(state.currentUser.uid, {
        mode: "ADJ",
        note: el("adj-note").value || `${kind} Adjustment`,
        rawLines,
        ledgers: state.ledgersCache
      });
      state.rawBalancesCache = rawBalances;
      state.txsCache = [entry, ...state.txsCache];
      e.target.reset();
      renderAll();
    } catch (err) {
      alert(err.message);
    }
  });
}
