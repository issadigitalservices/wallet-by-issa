// js/ledgers.js
import { el, state, escapeHtml, openConfirm, closeModal } from "./state.js";
import { createLedger, updateLedgerDoc, deleteLedgerDoc, isLedgerUsed } from "./db.js";

export function renderManageLedgers() {
  el("manage-ledger-list").innerHTML = state.ledgersCache.length
    ? state.ledgersCache
        .map((l) => {
          const used = isLedgerUsed(l.id, state.rawBalancesCache);
          const locked = used || l.isSystem || l.isDeletable === false;
          return `
            <li>
              <div>
                <strong>${escapeHtml(l.name)}</strong>
                <div class="muted">${l.type}${used ? " · Used in transactions" : ""}${l.isSystem ? " · System" : ""}</div>
              </div>
              <div class="row">
                <button type="button" class="secondary sm" data-edit-ledger="${l.id}" ${used ? "disabled" : ""}>Edit</button>
                <button type="button" class="danger sm" data-del-ledger="${l.id}" ${locked ? "disabled" : ""}>Delete</button>
              </div>
            </li>`;
        })
        .join("")
    : `<li class="muted">No ledgers yet.</li>`;
}

export function bindLedgersEvents(renderAll) {
  el("ledger-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.currentUser) return;
    const created = await createLedger(state.currentUser.uid, {
      name: el("ledger-name").value,
      type: el("ledger-type").value
    });
    state.ledgersCache = [...state.ledgersCache, created];
    e.target.reset();
    renderAll();
  });

  el("manage-ledger-list").addEventListener("click", (e) => {
    const editId = e.target.dataset.editLedger;
    const delId = e.target.dataset.delLedger;

    if (editId) {
      const ledger = state.ledgersCache.find((l) => l.id === editId);
      if (!ledger || isLedgerUsed(editId, state.rawBalancesCache)) return;
      el("edit-ledger-id").value = ledger.id;
      el("edit-ledger-name").value = ledger.name;
      el("edit-ledger-type").value = ledger.type;
      el("modal-edit-ledger").classList.remove("hidden");
    }

    if (delId) {
      const ledger = state.ledgersCache.find((l) => l.id === delId);
      if (!ledger || isLedgerUsed(delId, state.rawBalancesCache) || ledger.isSystem) return;
      openConfirm({
        title: `Delete Ledger "${ledger.name}"?`,
        message: "This ledger has no transactions and will be permanently removed.",
        onConfirm: async () => {
          state.ledgersCache = await deleteLedgerDoc(state.currentUser.uid, ledger.id);
          renderAll();
        }
      });
    }
  });

  el("edit-ledger-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.currentUser) return;
    const id = el("edit-ledger-id").value;
    if (isLedgerUsed(id, state.rawBalancesCache)) {
      alert("Cannot edit a ledger that has transactions.");
      return;
    }
    state.ledgersCache = await updateLedgerDoc(state.currentUser.uid, id, {
      name: el("edit-ledger-name").value,
      type: el("edit-ledger-type").value
    });
    closeModal("modal-edit-ledger");
    renderAll();
  });
}
