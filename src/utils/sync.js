import { collection, doc, setDoc, deleteDoc, getDocs } from 'firebase/firestore';
import { firestore } from '../firebase';
import {
  getAllTransactions, markSynced, saveTransactionFirestoreId, deleteTransaction,
  getPendingDeletes, clearPendingDelete, bulkSetFromFirestore,
  markFixedTemplateSynced, saveTemplateFirestoreId,
  getAllFixedTemplates, bulkSetFixedTemplatesFromFirestore,
} from '../db';
import { backupPaymentMethods, restorePaymentMethods } from './paymentSettings';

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

export async function fullBackupToFirestore() {
  assertReady();

  for (const { id, firestoreId, collection: name = 'transactions' } of await getPendingDeletes()) {
    await deleteDoc(doc(userCol(name), firestoreId));
    await clearPendingDelete(id);
  }

  const transactions = await getAllTransactions();
  for (const record of transactions) {
    const { id: localId, firestoreId, synced: _synced, ...data } = record;
    const ref = firestoreId ? doc(userCol('transactions'), firestoreId) : doc(userCol('transactions'));
    // 送信前にIDを保存し、通信失敗後の再実行で重複登録されるのを防ぐ
    if (!firestoreId) await saveTransactionFirestoreId(localId, ref.id);
    await setDoc(ref, data);
    await markSynced(localId, ref.id);
  }

  for (const template of await getAllFixedTemplates()) {
    const { id: localId, firestoreId, synced: _synced, ...data } = template;
    const ref = firestoreId ? doc(userCol('fixed_templates'), firestoreId) : doc(userCol('fixed_templates'));
    if (!firestoreId) await saveTemplateFirestoreId(localId, ref.id);
    await setDoc(ref, data);
    await markFixedTemplateSynced(localId, ref.id);
  }

  await backupPaymentMethods(_uid);

  return transactions.length;
}

export async function restoreFromFirestore() {
  assertReady();

  const txSnap = await getDocs(userCol('transactions'));
  const templateSnap = await getDocs(userCol('fixed_templates'));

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

  await restorePaymentMethods(_uid);

  return newRecords.length;
}
