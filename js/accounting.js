// js/accounting.js
export const ACCOUNT_TYPES = ["Asset", "Liability", "Equity", "Income", "Expense"];
export const BS_TYPES = new Set(["Asset", "Liability", "Equity"]);

const DEBIT_NORMAL = new Set(["Asset", "Expense"]);

export function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function isDebitNormal(type) {
  return DEBIT_NORMAL.has(type);
}

export function buildOpeningBalanceLines({ amount, targetLedger, equityLedger, side }) {
  const amt = round2(amount);
  if (amt <= 0) throw new Error("Opening balance must be greater than zero.");
  if (!targetLedger || !equityLedger || targetLedger.id === equityLedger.id) {
    throw new Error("Select two distinct ledgers for Opening Balance.");
  }

  if (side === "Dr") {
    return [
      { ledgerId: targetLedger.id, debit: amt, credit: 0 },
      { ledgerId: equityLedger.id, debit: 0, credit: amt }
    ];
  }

  return [
    { ledgerId: equityLedger.id, debit: amt, credit: 0 },
    { ledgerId: targetLedger.id, debit: 0, credit: amt }
  ];
}

export function buildAdjustmentLines({ amount, expenseLedger, contraAssetLedger }) {
  const amt = round2(amount);
  if (amt <= 0) throw new Error("Adjustment amount must be greater than zero.");
  if (!expenseLedger || !contraAssetLedger || expenseLedger.id === contraAssetLedger.id) {
    throw new Error("Select distinct Expense and Asset/Contra ledgers.");
  }

  return [
    { ledgerId: expenseLedger.id, debit: amt, credit: 0 },
    { ledgerId: contraAssetLedger.id, debit: 0, credit: amt }
  ];
}

export function normalizeJournalLines(lines, ledgerMap) {
  if (!Array.isArray(lines) || lines.length < 2) {
    throw new Error("Journal entry must have at least 2 posting lines.");
  }

  let totalDebit = 0;
  let totalCredit = 0;

  const normalized = lines.map((line) => {
    const ledger = ledgerMap.get(line.ledgerId);
    if (!ledger) throw new Error(`Unknown ledger: ${line.ledgerId}`);

    const debit = round2(line.debit);
    const credit = round2(line.credit);

    if (debit < 0 || credit < 0 || (debit === 0 && credit === 0) || (debit > 0 && credit > 0)) {
      throw new Error(`Invalid debit/credit line on ledger "${ledger.name}".`);
    }

    totalDebit = round2(totalDebit + debit);
    totalCredit = round2(totalCredit + credit);

    return {
      ledgerId: ledger.id,
      ledgerName: ledger.name,
      type: ledger.type,
      debit,
      credit
    };
  });

  if (Math.abs(totalDebit - totalCredit) > 0.005) {
    throw new Error(`Unbalanced entry: debit ${totalDebit} != credit ${totalCredit}`);
  }

  return { lines: normalized, totalDebit, totalCredit };
}

export function buildSimpleEntryLines({ mode, amount, offsetLedger, categoryLedger }) {
  const amt = round2(amount);
  if (amt <= 0) throw new Error("Amount must be greater than zero.");
  if (!offsetLedger || !categoryLedger || offsetLedger.id === categoryLedger.id) {
    throw new Error("Select two distinct ledgers for this transaction.");
  }

  if (mode === "Income") {
    return [
      { ledgerId: offsetLedger.id, debit: amt, credit: 0 },
      { ledgerId: categoryLedger.id, debit: 0, credit: amt }
    ];
  }

  if (mode === "Expense") {
    return [
      { ledgerId: categoryLedger.id, debit: amt, credit: 0 },
      { ledgerId: offsetLedger.id, debit: 0, credit: amt }
    ];
  }

  if (mode === "Transfer") {
    return [
      { ledgerId: categoryLedger.id, debit: amt, credit: 0 },
      { ledgerId: offsetLedger.id, debit: 0, credit: amt }
    ];
  }

  throw new Error(`Unsupported entry mode: ${mode}`);
}

export function emptyBalanceSummary() {
  return {
    accounts: {},
    income: 0,
    expense: 0,
    surplus: 0,
    assets: 0,
    liabilities: 0,
    equity: 0,
    txCount: 0
  };
}

export function computeBalanceSummary(ledgers, accountsMap, txCount = 0) {
  const accounts = {};
  let income = 0;
  let expense = 0;
  let assets = 0;
  let liabilities = 0;
  let equity = 0;

  for (const l of ledgers) {
    const raw = accountsMap?.[l.id] || { debit: 0, credit: 0 };
    const debit = round2(raw.debit);
    const credit = round2(raw.credit);
    const normalSide = isDebitNormal(l.type) ? "Dr" : "Cr";
    const signed = normalSide === "Dr" ? round2(debit - credit) : round2(credit - debit);

    accounts[l.id] = {
      ledgerId: l.id,
      name: l.name,
      type: l.type,
      debit,
      credit,
      normalSide,
      balance: signed
    };

    if (l.type === "Income") income = round2(income + (credit - debit));
    else if (l.type === "Expense") expense = round2(expense + (debit - credit));
    else if (l.type === "Asset") assets = round2(assets + (debit - credit));
    else if (l.type === "Liability") liabilities = round2(liabilities + (credit - debit));
    else if (l.type === "Equity") equity = round2(equity + (credit - debit));
  }

  const surplus = round2(income - expense);

  return {
    accounts,
    income,
    expense,
    surplus,
    assets,
    liabilities,
    equity,
    txCount
  };
}

export function buildTrialBalance(ledgers, summary) {
  const rows = ledgers.map((l) => {
    const acc = summary.accounts?.[l.id] || { debit: 0, credit: 0 };
    const diff = round2((acc.debit || 0) - (acc.credit || 0));
    return {
      ledgerId: l.id,
      name: l.name,
      type: l.type,
      debitBalance: diff > 0 ? diff : 0,
      creditBalance: diff < 0 ? Math.abs(diff) : 0
    };
  });

  const totalDebit = round2(rows.reduce((s, r) => s + r.debitBalance, 0));
  const totalCredit = round2(rows.reduce((s, r) => s + r.creditBalance, 0));

  return {
    rows,
    totalDebit,
    totalCredit,
    isBalanced: Math.abs(totalDebit - totalCredit) <= 0.005
  };
}

export function buildIncomeAndExpenditure(ledgers, summary) {
  const incomeRows = [];
  const expenseRows = [];

  for (const l of ledgers) {
    const acc = summary.accounts?.[l.id] || { debit: 0, credit: 0 };
    if (l.type === "Income") {
      const amount = round2((acc.credit || 0) - (acc.debit || 0));
      if (amount !== 0) incomeRows.push({ ledgerId: l.id, name: l.name, amount });
    } else if (l.type === "Expense") {
      const amount = round2((acc.debit || 0) - (acc.credit || 0));
      if (amount !== 0) expenseRows.push({ ledgerId: l.id, name: l.name, amount });
    }
  }

  const totalIncome = round2(incomeRows.reduce((s, r) => s + r.amount, 0));
  const totalExpense = round2(expenseRows.reduce((s, r) => s + r.amount, 0));
  const surplusOrDeficit = round2(totalIncome - totalExpense);

  return { incomeRows, expenseRows, totalIncome, totalExpense, surplusOrDeficit };
}

export function buildBalanceSheet(ledgers, summary) {
  const assetRows = [];
  const liabilityRows = [];
  const equityRows = [];

  for (const l of ledgers) {
    const acc = summary.accounts?.[l.id] || { debit: 0, credit: 0 };
    if (l.type === "Asset") {
      const amount = round2((acc.debit || 0) - (acc.credit || 0));
      if (amount !== 0) assetRows.push({ ledgerId: l.id, name: l.name, amount });
    } else if (l.type === "Liability") {
      const amount = round2((acc.credit || 0) - (acc.debit || 0));
      if (amount !== 0) liabilityRows.push({ ledgerId: l.id, name: l.name, amount });
    } else if (l.type === "Equity") {
      const amount = round2((acc.credit || 0) - (acc.debit || 0));
      if (amount !== 0) equityRows.push({ ledgerId: l.id, name: l.name, amount });
    }
  }

  const totalAssets = round2(assetRows.reduce((s, r) => s + r.amount, 0));
  const totalLiabilities = round2(liabilityRows.reduce((s, r) => s + r.amount, 0));
  const totalEquityBase = round2(equityRows.reduce((s, r) => s + r.amount, 0));
  const currentSurplus = round2((summary.income || 0) - (summary.expense || 0));
  const totalEquityAndSurplus = round2(totalEquityBase + currentSurplus);
  const totalLiabilitiesAndEquity = round2(totalLiabilities + totalEquityAndSurplus);

  return {
    assetRows,
    liabilityRows,
    equityRows,
    currentSurplus,
    totalAssets,
    totalLiabilities,
    totalEquityBase,
    totalLiabilitiesAndEquity,
    isBalanced: Math.abs(totalAssets - totalLiabilitiesAndEquity) <= 0.005
  };
}
