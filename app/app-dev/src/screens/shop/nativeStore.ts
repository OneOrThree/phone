import { Platform } from 'react-native';
import type { Purchase } from 'expo-iap';
import { request, uuid } from '@/services/api/client';
import { sessionGeneration } from '@/services/api/session';

export type Offer = { sku: string; token: string; amount: number };
const sdk = () => require('expo-iap') as typeof import('expo-iap');
let connection: Promise<boolean> | undefined;
let purchasing = false;
const confirming = new Map<string, Promise<boolean>>();

async function connect() {
  const store = sdk();
  try {
    connection ??= store.initConnection();
    if (!(await connection)) throw new Error('STORE_OFFLINE');
    return store;
  } catch (error) {
    connection = undefined;
    throw error;
  }
}

async function offer(product: string, generation: number, reservation?: string, cancel = false) {
  return request<Offer>('/me/store/offer', {
    method: 'POST',
    generation,
    body: { product, platform: Platform.OS, ...(reservation ? { reservation, cancel } : {}) },
  });
}

export async function storePrice(product: string, generation: number, reservation?: string) {
  const item = await offer(product, generation, reservation);
  if (!item?.token || !item.sku || generation !== sessionGeneration()) return;
  const store = await connect();
  const products = await store.fetchProducts({ skus: [item.sku], type: 'in-app' });
  const match = products?.find((p) => p.id === item.sku && p.type === 'in-app');
  if (!match || match.currency !== 'KRW' || !match.displayPrice || item.amount <= 0) return;
  // 일부 StoreKit 런타임에서는 ₩7,900의 숫자 필드가 7로 잘린다.
  // 스토어가 제공한 원화 표시 전체가 정책가와 일치할 때만 이 경우를 허용한다.
  const label = match.displayPrice.replace(/[\s\u200e\u200f]/g, '');
  const formatted = item.amount.toLocaleString('en-US');
  const displayed = [
    '₩' + formatted,
    'KRW' + formatted,
    formatted + '원',
    formatted + 'KRW',
    '₩' + item.amount,
    'KRW' + item.amount,
    item.amount + '원',
    item.amount + 'KRW',
  ].includes(label);
  const truncated =
    Platform.OS === 'ios' &&
    formatted.includes(',') &&
    match.price === Number(formatted.split(',')[0]);
  if (!displayed || (match.price !== item.amount && !truncated)) return;
  return { ...item, label: match.displayPrice, product };
}

export async function confirmPurchase(purchase: Purchase, generation: number): Promise<boolean> {
  if (
    generation !== sessionGeneration() ||
    purchase.purchaseState !== 'purchased' ||
    !purchase.productId.startsWith('cattus.')
  )
    return false;
  const receipt = Platform.OS === 'ios' ? purchase.transactionId : purchase.purchaseToken;
  if (!receipt) return false;
  const key = generation + ':' + receipt;
  const active = confirming.get(key);
  if (active) return active;
  const work = (async () => {
    const paid = await request<boolean>('/me/store/confirm', {
      method: 'POST',
      generation,
      timeoutMs: 25000,
      body: { sku: purchase.productId, platform: Platform.OS, receipt },
    });
    if (paid !== true || generation !== sessionGeneration()) return false;
    if (!('isAcknowledgedAndroid' in purchase && purchase.isAcknowledgedAndroid)) {
      await sdk().finishTransaction({ purchase, isConsumable: false });
    }
    return true;
  })();
  confirming.set(key, work);
  try {
    return await work;
  } finally {
    confirming.delete(key);
  }
}

export async function restoreStore(generation: number, manual: boolean, sku?: string) {
  const store = await connect();
  if (generation !== sessionGeneration()) return 0;
  if (manual && Platform.OS === 'ios') await store.syncIOS();
  const items =
    !manual && Platform.OS === 'ios'
      ? await store.getPendingTransactionsIOS()
      : await store.getAvailablePurchases();
  let count = 0;
  for (const item of items) {
    if (sku && sku !== item.productId) continue;
    if (!manual && 'isAcknowledgedAndroid' in item && item.isAcknowledgedAndroid) continue;
    if (await confirmPurchase(item, generation)) count++;
  }
  return count;
}

type Result = 'paid' | 'pending' | 'cancelled' | 'failed';
export async function buyStore(product: string, item: Offer, generation: number): Promise<Result> {
  if (purchasing || generation !== sessionGeneration()) return 'cancelled';
  const reservation = uuid();
  let release = true;
  purchasing = true;
  try {
    const fresh = await storePrice(product, generation, reservation);
    if (
      !fresh ||
      item.token !== fresh.token ||
      item.sku !== fresh.sku ||
      item.amount !== fresh.amount ||
      generation !== sessionGeneration()
    )
      return 'failed';
    const store = sdk();
    return await new Promise<Result>((resolve) => {
      let handling = false;
      let done = false;
      const finish = (result: Result) => {
        if (done) return;
        done = true;
        release = result === 'cancelled' || result === 'failed';
        clearTimeout(timeout);
        success.remove();
        failure.remove();
        resolve(result);
      };
      const success = store.purchaseUpdatedListener((p) => {
        if (handling || p.productId !== item.sku) return;
        handling = true;
        if (p.purchaseState === 'pending') {
          finish('pending');
          return;
        }
        void confirmPurchase(p, generation).then(
          (ok) => finish(ok ? 'paid' : 'pending'),
          () => finish('pending'),
        );
      });
      const fail = (e: { code?: string }) => {
        if (handling) return;
        if (e?.code === 'user-cancelled') finish('cancelled');
        else if (e?.code === 'already-owned') finish('pending');
        else finish('failed');
      };
      const failure = store.purchaseErrorListener(fail);
      const timeout = setTimeout(() => finish('pending'), 120000);
      release = false;
      void store
        .requestPurchase({
          type: 'in-app',
          request: {
            apple: {
              sku: item.sku,
              appAccountToken: item.token,
              andDangerouslyFinishTransactionAutomatically: false,
            },
            google: { skus: [item.sku], obfuscatedAccountId: item.token },
          },
        })
        .catch(fail);
    });
  } catch {
    return 'failed';
  } finally {
    if (release && generation === sessionGeneration()) {
      await offer(product, generation, reservation, true).catch(() => {});
    }
    purchasing = false;
  }
}
