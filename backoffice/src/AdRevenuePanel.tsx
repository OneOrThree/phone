import { request } from "./api";
import { useState } from "react";
import { estimateAds } from "./adEconomics";

const fmt = (n: number) =>
  n.toLocaleString("ko-KR", { maximumFractionDigits: 4 });
const initial = {
  target: "300",
  wonPerFish: "10",
  earnings: "",
  impressions: "",
  grants: "",
};
export function AdEconomics({
  csrfToken,
  fish,
  limit,
  cooldown,
  enabled,
  reported,
}: {
  csrfToken?: string;
  fish: number;
  limit: number;
  cooldown: number;
  enabled: boolean;
  reported: number;
}) {
  const [fields, set] = useState(initial);
  const [loading, start] = useState(false);
  const [reportNote, note] = useState("");
  async function loadReport() {
    if (!csrfToken || loading) return;
    start(true);
    note("");
    try {
      const report = await request<{
        warning?: string;
        earnings: number;
        impressions: number;
        zone: string;
        start: string;
        end: string;
      }>("/api/commerce/report", { method: "POST", body: {}, csrfToken });
      showExample(false);
      set((prev) => ({
        ...prev,
        earnings: report.warning ? "" : String(report.earnings),
        impressions: report.warning ? "" : String(report.impressions),
        grants: "",
      }));
      note(
        (report.warning ? report.warning + " · 자동 계산 제외 · " : "") +
          report.start +
          " ~ " +
          report.end +
          " (" +
          report.zone +
          ") · AdMob 추정 수입 " +
          fmt(report.earnings) +
          "원 · 노출 " +
          fmt(report.impressions) +
          "회",
      );
    } catch (e) {
      set((prev) => ({ ...prev, earnings: "", impressions: "", grants: "" }));
      showExample(false);
      note(e instanceof Error ? e.message : "보고서를 불러오지 못했습니다.");
    } finally {
      start(false);
    }
  }
  const [sampleRate, setSampleRate] = useState(15000);
  const [example, showExample] = useState(true);
  const values = example
    ? {
        ...fields,
        earnings: String(sampleRate),
        impressions: "1000",
        grants: "1000",
      }
    : fields;
  const result = estimateAds({
    fish,
    limit,
    cooldown,
    target: +values.target,
    wonPerFish: +values.wonPerFish,
    earnings: values.earnings === "" ? NaN : +values.earnings,
    impressions: +values.impressions,
    grants: values.grants === "" ? null : +values.grants,
  });
  const field = (key: keyof typeof fields, label: string) => (
    <label>
      {label}
      <input
        type="number"
        min={key === "earnings" ? 0 : 1}
        step={key === "earnings" ? "any" : 1}
        value={fields[key]}
        onChange={(e) => set({ ...fields, [key]: e.target.value })}
      />
    </label>
  );
  return (
    <section className="policy-card co-economics">
      <h2>광고 수익과 지급량 비교</h2>
      <p>
        계산용 입력값은 변경안에 포함되지 않습니다.{" "}
        {!enabled && "현재 광고가 꺼져 있어 활성화했을 때를 가정합니다."}
      </p>
      <div className="co-row">
        {field("target", "목표 수익 (원)")}
        {field("wonPerFish", "물고기 1마리 기준가 (원)")}
      </div>
      <div className="view-switch">
        {([true, false] as const).map((isExample) => (
          <button
            type="button"
            key={String(isExample)}
            aria-pressed={example === isExample}
            className={example === isExample ? "active" : ""}
            onClick={() => showExample(isExample)}
          >
            {isExample ? "예시 단가" : "실적 입력"}
          </button>
        ))}
      </div>
      {example ? (
        <>
          <p>
            노출마다 보상이 지급된다고 가정한 예시입니다. 1,000회 노출당
            수입(eCPM)을 선택해 비교하세요.
          </p>
          <div className="co-scenarios">
            {[5000, 10000, 15000, 20000, 30000].map((rate) => (
              <button
                key={rate}
                type="button"
                aria-pressed={sampleRate === rate}
                onClick={() => setSampleRate(rate)}
              >
                {fmt(rate)}원
                <b>
                  {+fields.target > 0
                    ? fmt(Math.ceil((+fields.target * 1000) / rate)) + "회"
                    : "—"}
                </b>
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          {csrfToken ? (
            <button
              className="button secondary"
              type="button"
              disabled={loading}
              onClick={() => void loadReport()}
            >
              {loading ? "조회 중" : "AdMob 최근 14일 불러오기"}
            </button>
          ) : (
            <p>로컬에서는 실적을 직접 입력할 수 있습니다.</p>
          )}
          {reportNote && <p role="status">{reportNote}</p>}
          <p>
            같은 기간과 광고 단위의 AdMob 보고서 수치를 원화로 입력하세요. 지급
            건수를 비우면 노출 기준으로만 계산합니다.
          </p>
          <div className="co-row">
            {field("earnings", "추정 수입 (원)")}
            {field("impressions", "광고 노출 수")}
            {field("grants", "보상 지급 건수 (선택)")}
          </div>
          {reported > 0 && !reportNote && (
            <button
              type="button"
              className="button secondary"
              onClick={() => set({ ...fields, grants: String(reported) })}
            >
              서버 지급 {fmt(reported)}건 사용 · 오늘 포함 14일 (UTC)
            </button>
          )}
        </>
      )}
      <div aria-live="polite">
        {!result ? (
          <p>
            {+values.grants > +values.impressions && values.impressions
              ? "지급 건수가 노출 수보다 많습니다. 기간과 광고 단위를 확인하세요."
              : "목표액, 기준가와 노출 수는 양의 정수로, 수입은 0원 이상으로 입력하세요. 보상 설정도 확인하세요."}
          </p>
        ) : (
          <>
            <div className="co-metrics">
              <div>
                <small>
                  {example ? "예시 · " : ""}수익 {fmt(+values.target)}원까지
                </small>
                <strong>
                  {result.impressions === null
                    ? "수입 0원으로 도달 불가"
                    : fmt(result.impressions) + "회 노출"}
                </strong>
                <small>
                  노출당 {fmt(result.perImpression)}원 · eCPM {fmt(result.ecpm)}
                  원
                </small>
              </div>
              <div>
                <small>같은 수익에 해당하는 보상 지급</small>
                <strong>
                  {result.grants === null
                    ? "산출 불가"
                    : fmt(result.grants) + "건"}
                </strong>
                <small>
                  {result.perGrant === null
                    ? "지급 건수를 입력하세요"
                    : "건당 평균 " +
                      fmt(result.perGrant) +
                      "원" +
                      (result.days
                        ? " · 1인 최소 " + fmt(result.days) + "일"
                        : "")}
                </small>
              </div>
              <div>
                <small>유저가 {fmt(+values.target)}원어치를 모으려면</small>
                <strong>{fmt(result.playerGrants)}회 보상</strong>
                <small>
                  한 번에 {fish}마리 · {fmt(result.value)}원어치 · 최소{" "}
                  {fmt(result.playerDays)}일
                </small>
              </div>
            </div>
            {result.coverage !== null && (
              <p>
                현재 지급량의 상점 기준가 대비 수입은{" "}
                <b>{fmt(result.coverage)}%</b>입니다.{" "}
                {result.fishPerGrant !== null && result.fishPerGrant > 0 && (
                  <>
                    수입과 같은 가치로 맞추면 건당 {fmt(result.fishPerGrant)}
                    마리입니다.{" "}
                    {result.grantsPerFish !== null &&
                      result.grantsPerFish > 1 && (
                        <>
                          1마리에 {fmt(result.grantsPerFish)}건이 필요해 현재
                          정수 지급 방식으로는 맞출 수 없습니다.{" "}
                        </>
                      )}
                    현재 {fish}마리 기준으로는 지급{" "}
                    {fmt(result.grantsPerReward!)}건의 수입이 필요합니다.
                  </>
                )}
              </p>
            )}
          </>
        )}
      </div>
      <small>
        일반 상품 90마리·900원을 기준으로 마리당 10원으로 시작합니다. 등급별
        단가는 다릅니다. 상점 가격은 현금 비용이 아닙니다. 건당 수입은 전체
        수입을 지급 건수로 나눈 평균입니다. 필요 횟수는 올림하며 실제 수입과
        달라질 수 있습니다.{" "}
        <a
          href="https://support.google.com/admob/answer/15337570?hl=ko"
          target="_blank"
          rel="noreferrer"
        >
          AdMob eCPM 안내
        </a>
      </small>
    </section>
  );
}
