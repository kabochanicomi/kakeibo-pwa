import { doc, getDocFromServer, setDoc } from 'firebase/firestore';
import { firestore } from '../firebase';
import { PAYMENT_METHODS as DEFAULTS } from '../constants/categories';

const CACHE_KEY = 'kakeibo_paymentMethods';

function settingsRef(uid) {
  return doc(firestore, 'users', uid, 'settings', 'paymentMethods');
}

export function getPaymentMethods() {
  const cached = localStorage.getItem(CACHE_KEY);
  return cached ? JSON.parse(cached) : DEFAULTS;
}

export function savePaymentMethods(methods) {
  localStorage.setItem(CACHE_KEY, JSON.stringify(methods));
}

export function clearPaymentMethods() {
  localStorage.removeItem(CACHE_KEY);
}

export async function backupPaymentMethods(uid) {
  // 端末で未設定なら、クラウドの設定を初期値で上書きしない
  if (!localStorage.getItem(CACHE_KEY)) return;
  await setDoc(settingsRef(uid), { methods: getPaymentMethods() });
}

export async function restorePaymentMethods(uid) {
  const snap = await getDocFromServer(settingsRef(uid));
  if (snap.exists()) savePaymentMethods(snap.data().methods);
}
