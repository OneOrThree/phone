import { request } from '@/services/api/client';
import { sessionGeneration } from '@/services/api/session';

type Payment = { currency: string; value: number; valueMicros?: string | null };

export function adReporter(id: string, unit: string, platform: string) {
  const generation = sessionGeneration();
  let sent = false;
  return (payment?: Payment) => {
    if (sent || generation !== sessionGeneration()) return;
    const micros = payment ? Number(payment.valueMicros ?? Math.round(payment.value * 1e6)) : 0;
    if (!Number.isSafeInteger(micros) || micros < 0) return;
    sent = true;
    // 광고 시청과 보상 처리는 통계 요청을 기다리지 않는다.
    void request('/me/rewards/ad-event', {
      method: 'POST',
      generation,
      timeoutMs: 5000,
      body: {
        id,
        unit: unit.split('/').pop(),
        platform,
        currency: payment?.currency ?? null,
        micros,
        failed: !payment,
      },
    }).catch(() => {});
  };
}
