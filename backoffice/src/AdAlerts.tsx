import { useEffect, useState } from "react";
import { request } from "./api";

type Settings = {
  enabled: boolean;
  payments: boolean;
  mode: string;
  threshold: number;
  rate: number;
  daily: boolean;
  anomaly: boolean;
};
type Status = Settings & {
  ready: boolean;
  pending: number;
  uncertain: number;
  error: string;
  sent: number | null;
};

const path = "/api/commerce/ad-alerts";
export function AdAlerts({ csrfToken }: { csrfToken: string }) {
  const [status, setStatus] = useState<Status>();
  const [draft, setDraft] = useState<Settings>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    request<Status>(path, { signal: controller.signal })
      .then((value) => {
        setDraft(value);
        setStatus(value);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setMessage("알림 설정을 불러오지 못했습니다.");
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!status?.ready || busy) return;
    const controller = new AbortController();
    const timer = setInterval(() => {
      request<Status>(path, { signal: controller.signal })
        .then(setStatus)
        .catch(() => {
          if (!controller.signal.aborted)
            setMessage("발송 상태를 갱신하지 못했습니다.");
        });
    }, 30000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [status?.ready, busy]);
  if (!draft || !status)
    return <p role="status">{message || "알림 설정을 불러오고 있습니다."}</p>;
  const update = (patch: Partial<Settings>) => {
    setMessage("");
    setDraft({ ...draft, ...patch });
  };
  async function save() {
    if (!draft) return;
    setBusy(true);
    try {
      const { enabled, payments, mode, threshold, rate, daily, anomaly } =
        draft;
      const result = await request<Status>(path, {
        method: "POST",
        csrfToken,
        body: { enabled, payments, mode, threshold, rate, daily, anomaly },
      });
      setStatus(result);
      setDraft(result);
      setMessage("저장했습니다.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="policy-card co-economics">
      <h2>Discord 광고·결제 알림</h2>
      <p>
        {!status.ready
          ? "웹훅 미설정"
          : status.enabled || status.payments
            ? "발송 켜짐"
            : "발송 꺼짐"}{" "}
        · 대기 {status.pending}건 · 결과 확인 필요 {status.uncertain}건
      </p>
      <p>
        마지막 발송{" "}
        {status.sent
          ? new Date(status.sent).toLocaleString("ko-KR", {
              timeZone: "Asia/Seoul",
            }) + " KST"
          : "기록 없음"}{" "}
        {status.error}
      </p>
      <div className="co-row">
        <label>
          <input
            type="checkbox"
            checked={draft.enabled}
            disabled={busy || (!status.ready && !draft.enabled)}
            onChange={(e) => update({ enabled: e.target.checked })}
          />{" "}
          광고 알림
        </label>
        <label>
          <input
            type="checkbox"
            checked={draft.payments}
            disabled={busy || (!status.ready && !draft.payments)}
            onChange={(e) => update({ payments: e.target.checked })}
          />
          결제 승인·환불 알림
        </label>
      </div>
      <p>
        토스 웹 결제와 App Store·Google Play 구매, 서버에서 확인한 전액 환불을
        알립니다. 앱 구매 금액은 등록 가격 기준입니다.
      </p>
      <div className="co-row">
        <label>
          광고 알림 방식
          <select
            value={draft.mode}
            disabled={busy}
            onChange={(e) => update({ mode: e.target.value })}
          >
            <option value="each">지급 확인 건마다</option>
            <option value="threshold">일 누적 금액마다</option>
            <option value="off">개별 알림 끄기</option>
          </select>
        </label>
        {draft.mode === "threshold" && (
          <label>
            누적 간격 (원)
            <input
              type="number"
              disabled={busy}
              min={1}
              value={draft.threshold}
              onChange={(e) => update({ threshold: +e.target.value })}
            />
          </label>
        )}
        <label>
          적용 환율 (원/USD)
          <input
            type="number"
            disabled={busy}
            min={1}
            step="0.01"
            value={draft.rate}
            onChange={(e) => update({ rate: +e.target.value })}
          />
        </label>
      </div>
      <div className="co-row">
        <label>
          <input
            type="checkbox"
            disabled={busy}
            checked={draft.daily}
            onChange={(e) => update({ daily: e.target.checked })}
          />{" "}
          켜진 항목의 전날 집계 (매일 00시 KST)
        </label>
        <label>
          <input
            type="checkbox"
            disabled={busy}
            checked={draft.anomaly}
            onChange={(e) => update({ anomaly: e.target.checked })}
          />{" "}
          광고 단가 하락 · 로딩 실패 경고
        </label>
      </div>
      <p>
        광고는 보상 지급이 확인된 건만 집계합니다. USD는 수동 환율로 환산한 예상
        금액입니다. 알림을 끄면 해당 항목의 대기 발송을 취소합니다. 알림 설정은
        변경안 승인 없이 저장 즉시 적용됩니다.
      </p>
      {!status.ready && (
        <p>운영 서버에 웹훅을 연결한 뒤 알림을 켤 수 있습니다.</p>
      )}
      <button
        className="button primary"
        type="button"
        disabled={busy}
        onClick={save}
      >
        알림 설정 저장
      </button>
      <span role="status"> {message}</span>
    </section>
  );
}
