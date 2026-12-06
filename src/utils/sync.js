import { collection, doc, getDocsFromServer, writeBatch } from 'firebase/firestore';
import { firestore } from '../firebase';
import {
  getAllTransactions, deleteTransaction, assignFirestoreIds,
  getPendingDeletes, clearPendingDelete, bulkSetFromFirestore,
  getAllFixedTemplates, bulkSetFixedTemplatesFromFirestore,
} from '../db';
import { backupPaymentMethods, restorePaymentMethods } from './paymentSettings';

// Firestoreの1バッチは500件までのため余裕を持たせる
const BATCH_SIZE = 400;
const TIMEOUT_MS = 60000;

let _uid = null;

export function initSync(uid) {
  _uid = uid;
}

function userCol(name) {
  return collection(firestore, 'users', _uid, name);
}

function assertReady() {
  if (!_uid) throw new Error('未ログイン');
  if (!navigator.onLine) throw new Error('オフラインのため実行できません');
}

// Firestoreは通信できないと失敗にならず待ち続けるため、時間で打ち切る
function withTimeout(promise) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('通信がタイムアウトしました。電波の良い場所でもう一度実行してください')),
      TIMEOUT_MS
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// 送信先IDを先に端末へ保存し、途中で失敗して再実行しても同じドキュメントへの上書きになるようにする
async function ensureFirestoreIds(storeName, records) {
  const pairs = records
    .filter((r) => !r.firestoreId)
    .map((r) => [r.id, doc(userCol(storeName)).id]);
  await assignFirestoreIds(storeName, pairs);
  const ids = new Map(pairs);
  return records.map((r) => ({ ...r, firestoreId: r.firestoreId ?? ids.get(r.id) }));
}

export async function fullBackupToFirestore(onProgress) {
  assertReady();

  const deletes = await getPendingDeletes();
  const transactions = await ensureFirestoreIds('transactions', await getAllTransactions());
  const templates = await ensureFirestoreIds('fixed_templates', await getAllFixedTemplates());

  const setOp = (name) => ({ id: _localId, firestoreId, synced: _synced, ...data }) =>
    (batch) => batch.set(doc(userCol(name), firestoreId), data);
  const ops = [
    ...deletes.map(({ firestoreId, collection: name = 'transactions' }) =>
      (batch) => batch.delete(doc(userCol(name), firestoreId))),
    ...transactions.map(setOp('transactions')),
    ...templates.map(setOp('fixed_templates')),
  ];

  onProgress?.(0, ops.length);
  for (let i = 0; i < ops.length; i += BATCH_SIZE) {
    const batch = writeBatch(firestore);
    ops.slice(i, i + BATCH_SIZE).forEach((op) => op(batch));
    await withTimeout(batch.commit());
    onProgress?.(Math.min(i + BATCH_SIZE, ops.length), ops.length);
  }

  for (const { id } of deletes) await clearPendingDelete(id);
  await withTimeout(backupPaymentMethods(_uid));

  return transactions.length;
}

export async function restoreFromFirestore() {
  assertReady();

  // キャッシュではなく必ずサーバーから読む（オフライン時に0件として扱わないため）
  const txSnap = await withTimeout(getDocsFromServer(userCol('transactions')));
  const templateSnap = await withTimeout(getDocsFromServer(userCol('fixed_templates')));

  const local = await getAllTransactions();
  const localTxIds = new Set(local.map((r) => r.firestoreId).filter(Boolean));
  const newRecords = txSnap.docs
    .filter((d) => !localTxIds.has(d.id))
    .map((d) => ({ ...d.data(), firestoreId: d.id }));

  // カレンダー表示時に自動生成された未編集の固定費は、クラウド側と二重になるため置き換える
  const fixedKey = (r) => `${r.fixed_template_id}|${r.date.slice(0, 7)}`;
  const incomingFixed = new Set(newRecords.filter((r) => r.fixed_template_id).map(fixedKey));
  const replaced = local.filter(
    (r) => r.fixed_template_id && !r.firestoreId && !r.updated_at && incomingFixed.has(fixedKey(r))
  );

  const templates = await getAllFixedTemplates();
  const localTemplateIds = new Set(templates.map((t) => t.firestoreId).filter(Boolean));
  const newTemplates = templateSnap.docs
    .filter((d) => !localTemplateIds.has(d.id))
    .map((d) => ({ ...d.data(), firestoreId: d.id }));

  await bulkSetFromFirestore(newRecords);
  for (const r of replaced) await deleteTransaction(r.id);
  await bulkSetFixedTemplatesFromFirestore(newTemplates);

  // 復元した記録が次回バックアップ時にクラウドから消されないよう、削除予約を取り消す
  const restoredIds = new Set([...newRecords, ...newTemplates].map((r) => r.firestoreId));
  for (const { id, firestoreId } of await getPendingDeletes()) {
    if (restoredIds.has(firestoreId)) await clearPendingDelete(id);
  }

  await withTimeout(restorePaymentMethods(_uid));

  return newRecords.length;
}
