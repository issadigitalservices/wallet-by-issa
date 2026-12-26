// js/statements.js
import { el, state, fmt, escapeHtml } from "./state.js";
import {
  buildTrialBalance,
  buildIncomeAndExpenditure,
  buildBalanceSheet
} from "./accounting.js";
import { hydrateSummaryFromCache } from "./db.js";

export function renderBalances(summary) {
  const filter = el("balance-filter-type").value;
  const rows = state.ledgersCache
    .filter((l) => filter === "All" || l.type === filter)
    .map((l) => {
      const acc = summary.accounts?.[l.id] || { debit: 0, credit: 0, normalSide: "Dr", balance: 0 };
      return `
        <tr>
          <td>${escapeHtml(l.name)}</td>
          <td><span class="badge">${l.type}</span></td>
          <td class="num">${fmt(acc.debit)}</td>
          <td class="num">${fmt(acc.credit)}</td>
          <td class="num"><strong>${fmt(acc.balance)} ${acc.normalSide}</strong></td>
        </tr>`;
    });

  el("balance-tbody").innerHTML = rows.length
    ? rows.join("")
    : `<tr><td colspan="5" class="muted">No ledgers found.</td></tr>`;
}

export function renderReport(summary) {
  const out = el("report-output");
  document.querySelectorAll("[data-report]").forEach((btn) => {
    btn.classList.toggle("active-tab", btn.dataset.report === state.activeReport);
    btn.classList.toggle("secondary", btn.dataset.report !== state.activeReport);
  });

  if (state.activeReport === "tb") {
    const tb = buildTrialBalance(state.ledgersCache, summary);

    const rowsHtml = tb.rows.length
      ? tb.rows
          .map(
            (r) => `
              <tr>
                <td>${escapeHtml(r.name)} <span class="muted">(${escapeHtml(r.type)})</span></td>
                <td class="num">${r.debitBalance ? fmt(r.debitBalance) : "—"}</td>
                <td class="num">${r.creditBalance ? fmt(r.creditBalance) : "—"}</td>
              </tr>`
          )
          .join("")
      : `<tr><td colspan="3" class="muted">No ledger balances yet.</td></tr>`;

    out.innerHTML = `
      <p class="muted">
        Status: <strong>${tb.isBalanced ? "Balanced" : "Check Entries"}</strong> ·
        Total Dr: <strong>${fmt(tb.totalDebit)}</strong> ·
        Total Cr: <strong>${fmt(tb.totalCredit)}</strong>
      </p>
      <div class="tb-wrap">
        <table class="tb-table">
          <thead>
            <tr>
              <th>Ledger / Account</th>
              <th class="num">Debit (Dr)</th>
              <th class="num">Credit (Cr)</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
            <tr class="tb-total-row">
              <td>Total</td>
              <td class="num">${fmt(tb.totalDebit)}</td>
              <td class="num">${fmt(tb.totalCredit)}</td>
            </tr>
          </tbody>
        </table>
      </div>`;
    return;
  }

  if (state.activeReport === "bs") {
    const bs = buildBalanceSheet(state.ledgersCache, summary);

    const renderRows = (rows, emptyLabel) =>
      rows.length
        ? rows
            .map(
              (r) =>
                `<tr><td>${escapeHtml(r.name)}</td><td class="num">${fmt(r.amount)}</td></tr>`
            )
            .join("")
        : `<tr><td class="muted">${emptyLabel}</td><td class="num">${fmt(0)}</td></tr>`;

    const surplusLabel =
      bs.currentSurplus >= 0 ? "Surplus (Income − Exp)" : "Deficit (Income − Exp)";

    out.innerHTML = `
      <p class="muted">
        Status: <strong>${bs.isBalanced ? "Balanced" : "Variance"}</strong> ·
        Liabilities + Equity + Surplus: <strong>${fmt(bs.totalLiabilitiesAndEquity)}</strong> ·
        Assets: <strong>${fmt(bs.totalAssets)}</strong>
      </p>
      <div class="bs-grid">
        <div class="bs-pane">
          <table class="bs-table">
            <thead>
              <tr>
                <th>Liabilities &amp; Equity (Details)</th>
                <th class="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              <tr class="bs-section-row"><td colspan="2">Liabilities</td></tr>
              ${renderRows(bs.liabilityRows, "No Liabilities")}
              <tr><td><strong>Total Liabilities</strong></td><td class="num"><strong>${fmt(bs.totalLiabilities)}</strong></td></tr>

              <tr class="bs-section-row"><td colspan="2">Capital / Equity</td></tr>
              ${renderRows(bs.equityRows, "No Capital / Equity")}
              <tr><td>${surplusLabel}</td><td class="num">${fmt(bs.currentSurplus)}</td></tr>
              <tr><td><strong>Total Equity &amp; Surplus</strong></td><td class="num"><strong>${fmt(bs.totalLiabilitiesAndEquity - bs.totalLiabilities)}</strong></td></tr>

              <tr class="bs-spacer"><td colspan="2"></td></tr>
              <tr class="bs-total-row">
                <td>Total Liabilities &amp; Equity</td>
                <td class="num">${fmt(bs.totalLiabilitiesAndEquity)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="bs-pane">
          <table class="bs-table">
            <thead>
              <tr>
                <th>Assets (Details)</th>
                <th class="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              <tr class="bs-section-row"><td colspan="2">Assets</td></tr>
              ${renderRows(bs.assetRows, "No Assets")}
              <tr class="bs-spacer"><td colspan="2"></td></tr>
              <tr class="bs-total-row">
                <td>Total Assets</td>
                <td class="num">${fmt(bs.totalAssets)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>`;
    return;
  }

  const ie = buildIncomeAndExpenditure(state.ledgersCache, summary);

  const renderRows = (rows, emptyLabel) =>
    rows.length
      ? rows
          .map(
            (r) =>
              `<tr><td>${escapeHtml(r.name)}</td><td class="num">${fmt(r.amount)}</td></tr>`
          )
          .join("")
      : `<tr><td class="muted">${emptyLabel}</td><td class="num">${fmt(0)}</td></tr>`;

  const surplusRow =
    ie.surplusOrDeficit >= 0
      ? `<tr><td><strong>Surplus (Excess of Income)</strong></td><td class="num"><strong>${fmt(ie.surplusOrDeficit)}</strong></td></tr>`
      : `<tr><td class="muted">—</td><td class="num">${fmt(0)}</td></tr>`;

  const deficitRow =
    ie.surplusOrDeficit < 0
      ? `<tr><td><strong>Deficit (Excess of Expenditure)</strong></td><td class="num"><strong>${fmt(Math.abs(ie.surplusOrDeficit))}</strong></td></tr>`
      : `<tr><td class="muted">—</td><td class="num">${fmt(0)}</td></tr>`;

  const balancedTotal = Math.max(ie.totalExpense, ie.totalIncome);

  out.innerHTML = `
    <p class="muted">
      Income: <strong>${fmt(ie.totalIncome)}</strong> ·
      Expenditure: <strong>${fmt(ie.totalExpense)}</strong> ·
      Surplus / Deficit: <strong>${fmt(ie.surplusOrDeficit)}</strong>
    </p>
    <div class="ie-grid">
      <div class="ie-pane">
        <table class="ie-table">
          <thead>
            <tr>
              <th>Expenditure (Details)</th>
              <th class="num">Amount</th>
            </tr>
          </thead>
          <tbody>
            <tr class="ie-section-row"><td colspan="2">Expenditure</td></tr>
            ${renderRows(ie.expenseRows, "No Expenses")}
            ${surplusRow}
            <tr class="ie-spacer"><td colspan="2"></td></tr>
            <tr class="ie-total-row">
              <td>Total</td>
              <td class="num">${fmt(balancedTotal)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="ie-pane">
        <table class="ie-table">
          <thead>
            <tr>
              <th>Income (Details)</th>
              <th class="num">Amount</th>
            </tr>
          </thead>
          <tbody>
            <tr class="ie-section-row"><td colspan="2">Income</td></tr>
            ${renderRows(ie.incomeRows, "No Income")}
            ${deficitRow}
            <tr class="ie-spacer"><td colspan="2"></td></tr>
            <tr class="ie-total-row">
              <td>Total</td>
              <td class="num">${fmt(balancedTotal)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>`;
}

export function bindStatementsEvents() {
  el("balance-filter-type").addEventListener("change", () =>
    renderBalances(hydrateSummaryFromCache(state.ledgersCache, state.rawBalancesCache))
  );

  document.querySelectorAll("[data-report]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.activeReport = btn.dataset.report;
      renderReport(hydrateSummaryFromCache(state.ledgersCache, state.rawBalancesCache));
    })
  );
}
