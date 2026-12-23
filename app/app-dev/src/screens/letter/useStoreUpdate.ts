import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';
import { Linking } from 'react-native';
import { availableUpdate } from './storeUpdate';

const hour = 3600000;
const storageKey = (key: string) => 'cattus:store-reminder:' + key;

export function useStoreUpdate(enabled: boolean) {
  const [offer, setOffer] = useState<Awaited<ReturnType<typeof availableUpdate>>>(null);
  const [failed, setFailed] = useState(false);
  const nextCheck = useRef(0);

  useEffect(() => {
    if (!enabled || Date.now() < nextCheck.current) return;
    if (nextCheck.current !== 0) {
      setOffer(null);
      setFailed(false);
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      nextCheck.current = Date.now() + hour;
      controller.abort();
    }, 3500);
    (async () => {
      try {
        const result = await availableUpdate(controller.signal);
        const until = result ? Number(await AsyncStorage.getItem(storageKey(result.key))) : 0;
        if (controller.signal.aborted) return;
        nextCheck.current = Date.now() + 6 * hour;
        if (result && !(until > Date.now())) setOffer(result);
      } catch {
        // 스토어 조회가 실패해도 사용을 막지 않는다.
        if (!controller.signal.aborted) nextCheck.current = Date.now() + hour;
      } finally {
        clearTimeout(timeout);
      }
    })();
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [enabled]);

  function dismiss(hours = 7 * 24) {
    if (!offer) return;
    setOffer(null);
    setFailed(false);
    AsyncStorage.setItem(storageKey(offer.key), String(Date.now() + hours * hour)).catch(() => {});
  }
  async function open() {
    if (!offer) return;
    try {
      await Linking.openURL(offer.url);
      dismiss(24);
    } catch {
      setFailed(true);
    }
  }
  return { visible: enabled && !!offer, failed, later: () => dismiss(), open };
}
