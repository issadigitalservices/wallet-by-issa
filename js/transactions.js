// js/transactions.js
import { el, state, fmt, escapeHtml, openConfirm, closeModal } from "./state.js";
import {
  buildSimpleEntryLines,
  buildOpeningBalanceLines,
  buildAdjustmentLines
} from "./accounting.js";
import {
  fetchTransactionsPage,
  updateJournalEntryAtomic,
  deleteJournalEntryAtomic,
  writeCache
} from "./db.js";

function txItemHtml(t, withActions = false) {
  const subtitle = t.note || (t.lines || []).map((x) => x.ledgerName).join(" / ");
  const voucherLabel = t.voucherNo || `#${t.seq ?? ""}`;
  return `
    <li>
      <div>
        <strong>${escapeHtml(voucherLabel)} · ${escapeHtml(t.mode || "Journal")}</strong>
        <div class="muted">${escapeHtml(subtitle)}</div>
      </div>
      <div class="row">
        <strong>${fmt(t.totalDebit)}</strong>
        ${
          withActions
            ? `<button type="button" class="secondary sm" data-edit-tx="${t.id}">Edit</button>
               <button type="button" class="danger sm" data-del-tx="${t.id}">Delete</button>`
            : ""
        }
      </div>
    </li>`;
}

export function renderTransactions() {
  el("recent-tx-list").innerHTML = state.txsCache.length
    ? state.txsCache.slice(0, 6).map((t) => txItemHtml(t, false)).join("")
    : `<li class="muted">No transactions yet.</li>`;

  const q = el("tx-search").value.trim().toLowerCase();
  const modeFilter = el("tx-filter-mode").value;
  const filtered = state.txsCache.filter((t) => {
    if (modeFilter !== "All" && t.mode !== modeFilter) return false;
    if (!q) return true;
    const text = `${t.voucherNo || ""} ${t.note} ${t.mode} ${(t.lines || []).map((l) => l.ledgerName).join(" ")}`.toLowerCase();
    return text.includes(q);
  });

  el("all-tx-list").innerHTML = filtered.length
    ? filtered.map((t) => txItemHtml(t, true)).join("")
    : `<li class="muted">No matching transactions.</li>`;
}

export function bindTransactionsEvents(renderAll) {
  el("tx-search").addEventListener("input", renderTransactions);
  el("tx-filter-mode").addEventListener("change", renderTransactions);

  el("btn-load-more").addEventListener("click", async () => {
    if (!state.currentUser || !state.lastTxDoc) return;
    const page = await fetchTransactionsPage(state.currentUser.uid, {
      pageSize: 25,
      afterDoc: state.lastTxDoc
    });
    state.txsCache = [...state.txsCache, ...page.rows];
    state.lastTxDoc = page.lastDoc;
    el("btn-load-more").classList.toggle("hidden", !page.hasMore);
    renderTransactions();
  });

  el("all-tx-list").addEventListener("click", (e) => {
    const editId = e.target.dataset.editTx;
    const delId = e.target.dataset.delTx;

    if (editId) {
      const tx = state.txsCache.find((t) => t.id === editId);
      if (!tx) return;
      el("edit-tx-id").value = tx.id;
      el("edit-tx-mode").value = tx.mode || "Expense";
      el("edit-tx-amount").value = tx.totalDebit;
      el("edit-tx-note").value = tx.note || "";
      const drLine = (tx.lines || []).find((l) => l.debit > 0);
      const crLine = (tx.lines || []).find((l) => l.credit > 0);
      if (tx.mode === "Income" || tx.mode === "OB") {
        if (drLine) el("edit-tx-offset").value = drLine.ledgerId;
        if (crLine) el("edit-tx-ledger").value = crLine.ledgerId;
      } else {
        if (crLine) el("edit-tx-offset").value = crLine.ledgerId;
        if (drLine) el("edit-tx-ledger").value = drLine.ledgerId;
      }
      el("modal-edit-tx").classList.remove("hidden");
    }

    if (delId) {
      const tx = state.txsCache.find((t) => t.id === delId);
      if (!tx) return;
      openConfirm({
        title: `Delete Transaction ${tx.voucherNo || `#${tx.seq ?? ""}`}?`,
        message: `This will permanently delete this ${tx.mode} entry (${fmt(tx.totalDebit)}) and reverse its ledger balances.`,
        onConfirm: async () => {
          try {
            const { rawBalances } = await deleteJournalEntryAtomic(state.currentUser.uid, tx);
            state.rawBalancesCache = rawBalances;
            state.txsCache = state.txsCache.filter((t) => t.id !== tx.id);
            writeCache(state.currentUser.uid, "txs", state.txsCache.slice(0, 25));
            renderAll();
          } catch (err) {
            console.error("Delete failed:", err);
            alert(err?.message || "Could not delete transaction.");
          }
        }
      });
    }
  });

  el("edit-tx-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.currentUser) return;
    const txId = el("edit-tx-id").value;
    const oldTx = state.txsCache.find((t) => t.id === txId);
    if (!oldTx) return;
    const mode = el("edit-tx-mode").value;
    const offsetLedger = state.ledgersCache.find((l) => l.id === el("edit-tx-offset").value);
    const categoryLedger = state.ledgersCache.find((l) => l.id === el("edit-tx-ledger").value);
    try {
      const rawLines =
        mode === "OB"
          ? buildOpeningBalanceLines({
              amount: el("edit-tx-amount").value,
              targetLedger: offsetLedger,
              equityLedger: categoryLedger,
              side:
                oldTx.lines?.find((l) => l.ledgerId === offsetLedger?.id)?.credit > 0
                  ? "Cr"
                  : "Dr"
            })
          : mode === "ADJ"
          ? buildAdjustmentLines({
              amount: el("edit-tx-amount").value,
              expenseLedger: categoryLedger,
              contraAssetLedger: offsetLedger
            })
          : buildSimpleEntryLines({
              mode,
              amount: el("edit-tx-amount").value,
              offsetLedger,
              categoryLedger
            });

      const { entry, rawBalances } = await updateJournalEntryAtomic(state.currentUser.uid, {
        txId,
        oldTx,
        mode,
        note: el("edit-tx-note").value,
        rawLines,
        ledgers: state.ledgersCache
      });
      state.rawBalancesCache = rawBalances;
      state.txsCache = state.txsCache.map((t) => (t.id === txId ? entry : t));
      writeCache(state.currentUser.uid, "txs", state.txsCache.slice(0, 25));
      closeModal("modal-edit-tx");
      renderAll();
    } catch (err) {
      alert(err.message);
    }
  });
}