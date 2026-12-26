// js/db.js
import { db } from "./firebase.js";
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  addDoc,
  getDocs,
  query,
  orderBy,
  limit,
  startAfter,
  runTransaction,
  serverTimestamp,
  increment
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import {
  normalizeJournalLines,
  computeBalanceSummary,
  emptyBalanceSummary,
  round2
} from "./accounting.js";

const CACHE_TTL_MS = 1000 * 60 * 60;
const VOUCHER_META = {
  Expense: { prefix: "PAY", counterField: "paySeq" },
  Income: { prefix: "REC", counterField: "recSeq" },
  ADJ: { prefix: "ADJ", counterField: "adjSeq" },
  Transfer: { prefix: "TRF", counterField: "trfSeq" },
  OB: { prefix: "OB", counterField: "obSeq" }
};

const DEFAULT_LEDGERS = [
  { name: "Cash / Bank", type: "Asset", isSystem: true, isDeletable: false },
  { name: "Opening Capital / Equity", type: "Equity", isSystem: true, isDeletable: false },
  { name: "Salary / Income", type: "Income", isSystem: true, isDeletable: false },
  { name: "Donations & Charity Expense", type: "Expense", isSystem: false, isDeletable: true },
  { name: "Household & Groceries", type: "Expense", isSystem: false, isDeletable: true }
];

function key(uid, part) {
  return `issa_wallet_v3:${uid}:${part}`;
}

export function readCache(uid, part, { ignoreTtl = false } = {}) {
  try {
    const raw = sessionStorage.getItem(key(uid, part));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!ignoreTtl && Date.now() - parsed.ts > CACHE_TTL_MS) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

export function writeCache(uid, part, data) {
  try {
    sessionStorage.setItem(key(uid, part), JSON.stringify({ ts: Date.now(), data }));
  } catch {
    // Ignore quota errors
  }
}

export function clearUserCache(uid) {
  try {
    ["profile", "balances", "ledgers", "txs"].forEach((p) =>
      sessionStorage.removeItem(key(uid, p))
    );
  } catch {
    // Ignore
  }
}

export async function ensureUserBootstrap(user, { forceRefresh = false } = {}) {
  const uid = user.uid;
  if (!forceRefresh) {
    const cached = readCache(uid, "profile");
    if (cached) return cached;
  }

  const userRef = doc(db, "users", uid);
  const snap = await getDoc(userRef);

  if (!snap.exists()) {
    const profile = {
      uid,
      email: user.email || "",
      name: user.displayName || user.email?.split("@")[0] || "User",
      currency: "INR",
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };
    await setDoc(userRef, profile);
    await setDoc(doc(db, "users", uid, "counters", "main"), {
      txSeq: 0,
      paySeq: 0,
      recSeq: 0,
      adjSeq: 0,
      trfSeq: 0,
      obSeq: 0
    });
    await setDoc(doc(db, "users", uid, "summary", "balances"), {
      accounts: {},
      txCount: 0,
      updatedAt: serverTimestamp()
    });

    const createdLedgers = [];
    for (const item of DEFAULT_LEDGERS) {
      const ref = await addDoc(collection(db, "users", uid, "ledgers"), {
        ...item,
        active: true,
        createdAt: serverTimestamp()
      });
      createdLedgers.push({ id: ref.id, ...item, active: true });
    }

    const normalized = { uid, email: profile.email, name: profile.name, currency: "INR", active: true };
    writeCache(uid, "profile", normalized);
    writeCache(uid, "ledgers", createdLedgers);
    writeCache(uid, "balances", { accounts: {}, txCount: 0 });
    writeCache(uid, "txs", []);
    return normalized;
  }

  const d = snap.data();
  const normalized = {
    uid,
    email: d.email || user.email || "",
    name: d.name || "",
    currency: d.currency || "INR",
    active: d.active !== false
  };
  writeCache(uid, "profile", normalized);
  return normalized;
}

export async function setUserCurrency(uid, currency) {
  await setDoc(doc(db, "users", uid), { currency, updatedAt: serverTimestamp() }, { merge: true });
  const prev = readCache(uid, "profile", { ignoreTtl: true }) || { uid };
  writeCache(uid, "profile", { ...prev, currency });
}

export async function fetchLedgers(uid, { forceRefresh = false } = {}) {
  if (!forceRefresh) {
    const cached = readCache(uid, "ledgers");
    if (cached) return cached;
  }
  const q = query(collection(db, "users", uid, "ledgers"), orderBy("createdAt", "asc"));
  const snap = await getDocs(q);
  const rows = snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      name: data.name,
      type: data.type,
      active: data.active !== false,
      isSystem: Boolean(data.isSystem),
      isDeletable: data.isDeletable !== false
    };
  });
  writeCache(uid, "ledgers", rows);
  return rows;
}

export async function createLedger(uid, { name, type }) {
  const cleanName = name.trim();
  const ref = await addDoc(collection(db, "users", uid, "ledgers"), {
    name: cleanName,
    type,
    active: true,
    isSystem: false,
    isDeletable: true,
    createdAt: serverTimestamp()
  });
  const created = { id: ref.id, name: cleanName, type, active: true, isSystem: false, isDeletable: true };
  const current = readCache(uid, "ledgers", { ignoreTtl: true }) || [];
  writeCache(uid, "ledgers", [...current, created]);
  return created;
}

export async function updateLedgerDoc(uid, ledgerId, { name, type }) {
  const cleanName = name.trim();
  await updateDoc(doc(db, "users", uid, "ledgers", ledgerId), {
    name: cleanName,
    type,
    updatedAt: serverTimestamp()
  });
  const current = readCache(uid, "ledgers", { ignoreTtl: true }) || [];
  const next = current.map((l) => (l.id === ledgerId ? { ...l, name: cleanName, type } : l));
  writeCache(uid, "ledgers", next);
  return next;
}

export async function deleteLedgerDoc(uid, ledgerId) {
  await deleteDoc(doc(db, "users", uid, "ledgers", ledgerId));
  const current = readCache(uid, "ledgers", { ignoreTtl: true }) || [];
  const next = current.filter((l) => l.id !== ledgerId);
  writeCache(uid, "ledgers", next);
  return next;
}

export async function fetchRawBalances(uid, { forceRefresh = false } = {}) {
  if (!forceRefresh) {
    const cached = readCache(uid, "balances");
    if (cached) return cached;
  }
  const snap = await getDoc(doc(db, "users", uid, "summary", "balances"));
  const data = snap.exists() ? snap.data() : { accounts: {}, txCount: 0 };
  const normalized = { accounts: data.accounts || {}, txCount: data.txCount || 0 };
  writeCache(uid, "balances", normalized);
  return normalized;
}

export async function fetchTransactionsPage(uid, { pageSize = 25, forceRefresh = false, afterDoc = null } = {}) {
  if (!afterDoc && !forceRefresh) {
    const cached = readCache(uid, "txs");
    if (cached) return { rows: cached, lastDoc: null, hasMore: cached.length >= pageSize };
  }
  const constraints = [orderBy("createdAt", "desc"), limit(pageSize)];
  if (afterDoc) constraints.push(startAfter(afterDoc));
  const snap = await getDocs(query(collection(db, "users", uid, "transactions"), ...constraints));
  const rows = snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      seq: data.seq,
      voucherNo: data.voucherNo || "",
      mode: data.mode || "Journal",
      note: data.note || "",
      totalDebit: data.totalDebit || 0,
      lines: data.lines || [],
      voided: Boolean(data.voided)
    };
  });
  if (!afterDoc) writeCache(uid, "txs", rows);
  return {
    rows,
    lastDoc: snap.docs[snap.docs.length - 1] || null,
    hasMore: snap.docs.length === pageSize
  };
}

export async function postJournalEntryAtomic(uid, { mode, note, rawLines, ledgers }) {
  const ledgerMap = new Map(ledgers.map((l) => [l.id, l]));
  const { lines, totalDebit, totalCredit } = normalizeJournalLines(rawLines, ledgerMap);
  const cleanNote = (note || "").trim();

  const safeMode = mode || "Journal";
  const meta = VOUCHER_META[safeMode] || { prefix: "JV", counterField: "jvSeq" };

  const counterRef = doc(db, "users", uid, "counters", "main");
  const balancesRef = doc(db, "users", uid, "summary", "balances");
  const txRef = doc(collection(db, "users", uid, "transactions"));

  let nextSeq = 0;
  let voucherNo = "";
  const accountUpdates = {};

  await runTransaction(db, async (tx) => {
    const counterSnap = await tx.get(counterRef);
    const balSnap = await tx.get(balancesRef);
    const counterData = counterSnap.exists() ? counterSnap.data() : {};

    nextSeq = (counterData[meta.counterField] || 0) + 1;
    voucherNo = `${meta.prefix}-${nextSeq}`;

    tx.set(
      counterRef,
      {
        [meta.counterField]: nextSeq,
        txSeq: (counterData.txSeq || 0) + 1
      },
      { merge: true }
    );

    tx.set(txRef, {
      seq: nextSeq,
      voucherNo,
      mode: safeMode,
      note: cleanNote,
      lines,
      totalDebit,
      totalCredit,
      voided: false,
      createdAt: serverTimestamp()
    });

    if (!balSnap.exists()) {
      tx.set(balancesRef, { accounts: {}, txCount: 0 }, { merge: true });
    }
    for (const line of lines) {
      accountUpdates[`accounts.${line.ledgerId}.debit`] = increment(line.debit);
      accountUpdates[`accounts.${line.ledgerId}.credit`] = increment(line.credit);
    }
    accountUpdates.txCount = increment(1);
    accountUpdates.updatedAt = serverTimestamp();

    tx.update(balancesRef, accountUpdates);
  });

  const prevRaw = readCache(uid, "balances", { ignoreTtl: true }) || { accounts: {}, txCount: 0 };
  const nextAccounts = { ...(prevRaw.accounts || {}) };
  for (const line of lines) {
    const cur = nextAccounts[line.ledgerId] || { debit: 0, credit: 0 };
    nextAccounts[line.ledgerId] = {
      debit: round2((cur.debit || 0) + line.debit),
      credit: round2((cur.credit || 0) + line.credit)
    };
  }
  const nextRaw = { accounts: nextAccounts, txCount: (prevRaw.txCount || 0) + 1 };
  writeCache(uid, "balances", nextRaw);

  const entry = {
    id: txRef.id,
    seq: nextSeq,
    voucherNo,
    mode: safeMode,
    note: cleanNote,
    totalDebit,
    lines,
    voided: false
  };
  const prevTxs = readCache(uid, "txs", { ignoreTtl: true }) || [];
  writeCache(uid, "txs", [entry, ...prevTxs].slice(0, 25));

  return { entry, rawBalances: nextRaw };
}

export async function updateJournalEntryAtomic(uid, { txId, oldTx, mode, note, rawLines, ledgers }) {
  const ledgerMap = new Map(ledgers.map((l) => [l.id, l]));
  const { lines, totalDebit, totalCredit } = normalizeJournalLines(rawLines, ledgerMap);
  const cleanNote = (note || "").trim();

  const txRef = doc(db, "users", uid, "transactions", txId);
  const balancesRef = doc(db, "users", uid, "summary", "balances");

  const deltas = new Map();
  const addDelta = (ledgerId, d, c) => {
    const cur = deltas.get(ledgerId) || { d: 0, c: 0 };
    deltas.set(ledgerId, { d: round2(cur.d + d), c: round2(cur.c + c) });
  };
  for (const l of oldTx.lines || []) addDelta(l.ledgerId, -l.debit, -l.credit);
  for (const l of lines) addDelta(l.ledgerId, l.debit, l.credit);

  const accountUpdates = { updatedAt: serverTimestamp() };
  for (const [lid, { d, c }] of deltas.entries()) {
    if (d !== 0) accountUpdates[`accounts.${lid}.debit`] = increment(d);
    if (c !== 0) accountUpdates[`accounts.${lid}.credit`] = increment(c);
  }

  await runTransaction(db, async (tx) => {
    const balSnap = await tx.get(balancesRef);
    if (!balSnap.exists()) {
      tx.set(balancesRef, { accounts: {}, txCount: 0 }, { merge: true });
    }
    tx.update(txRef, {
      mode,
      note: cleanNote,
      lines,
      totalDebit,
      totalCredit,
      updatedAt: serverTimestamp()
    });
    tx.update(balancesRef, accountUpdates);
  });

  const prevRaw = readCache(uid, "balances", { ignoreTtl: true }) || { accounts: {}, txCount: 0 };
  const nextAccounts = { ...(prevRaw.accounts || {}) };
  for (const [lid, { d, c }] of deltas.entries()) {
    const cur = nextAccounts[lid] || { debit: 0, credit: 0 };
    nextAccounts[lid] = { debit: round2((cur.debit || 0) + d), credit: round2((cur.credit || 0) + c) };
  }
  const nextRaw = { ...prevRaw, accounts: nextAccounts };
  writeCache(uid, "balances", nextRaw);

  const updatedEntry = {
    ...oldTx,
    voucherNo: oldTx.voucherNo || "",
    mode,
    note: cleanNote,
    totalDebit,
    lines
  };
  return { entry: updatedEntry, rawBalances: nextRaw };
}

export async function deleteJournalEntryAtomic(uid, oldTx) {
  const txRef = doc(db, "users", uid, "transactions", oldTx.id);
  const balancesRef = doc(db, "users", uid, "summary", "balances");

  const accountUpdates = { txCount: increment(-1), updatedAt: serverTimestamp() };
  for (const l of oldTx.lines || []) {
    accountUpdates[`accounts.${l.ledgerId}.debit`] = increment(-l.debit);
    accountUpdates[`accounts.${l.ledgerId}.credit`] = increment(-l.credit);
  }

  await runTransaction(db, async (tx) => {
    const balSnap = await tx.get(balancesRef);
    if (!balSnap.exists()) {
      tx.set(balancesRef, { accounts: {}, txCount: 0 }, { merge: true });
    }
    tx.delete(txRef);
    tx.update(balancesRef, accountUpdates);
  });

  const prevRaw = readCache(uid, "balances", { ignoreTtl: true }) || { accounts: {}, txCount: 0 };
  const nextAccounts = { ...(prevRaw.accounts || {}) };
  for (const l of oldTx.lines || []) {
    const cur = nextAccounts[l.ledgerId] || { debit: 0, credit: 0 };
    nextAccounts[l.ledgerId] = {
      debit: round2((cur.debit || 0) - l.debit),
      credit: round2((cur.credit || 0) - l.credit)
    };
  }
  const nextRaw = { accounts: nextAccounts, txCount: Math.max(0, (prevRaw.txCount || 0) - 1) };
  writeCache(uid, "balances", nextRaw);
  return { rawBalances: nextRaw };
}

export function hydrateSummaryFromCache(ledgers, rawBalances) {
  if (!rawBalances) return emptyBalanceSummary();
  return computeBalanceSummary(ledgers, rawBalances.accounts, rawBalances.txCount);
}

export function isLedgerUsed(ledgerId, rawBalances) {
  const acc = rawBalances?.accounts?.[ledgerId];
  if (!acc) return false;
  return round2(acc.debit) !== 0 || round2(acc.credit) !== 0;
}