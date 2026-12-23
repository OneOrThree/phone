import { Failure } from "./store.mjs";

function dateParts(d) {
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

export function createAdReport(
  env = process.env,
  fetcher = fetch,
  clock = Date.now,
) {
  const publisher = env.ADMOB_REPORT_PUBLISHER;
  const units = (env.ADMOB_REPORT_UNITS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const zone = env.ADMOB_REPORT_TIMEZONE;
  const credentials = {
    client_id: env.ADMOB_REPORT_CLIENT_ID,
    client_secret: env.ADMOB_REPORT_CLIENT_SECRET,
    refresh_token: env.ADMOB_REPORT_REFRESH_TOKEN,
    grant_type: "refresh_token",
  };
  let cache, flight;
  async function query() {
    if (
      !/^pub-\d+$/.test(publisher) ||
      !zone ||
      !units.length ||
      units.some((id) => !/^ca-app-pub-\d+\/\d+$/.test(id)) ||
      !Object.values(credentials).every(Boolean)
    )
      throw new Failure(
        503,
        "AdMob 보고서 연결 설정이 필요합니다. 실적을 직접 입력할 수도 있습니다.",
      );
    try {
      const now = clock();
      const [year, month, day] = new Intl.DateTimeFormat("sv-SE", {
        timeZone: zone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      })
        .format(now)
        .split("-")
        .map(Number);
      const start = new Date(Date.UTC(year, month - 1, day - 14)),
        end = new Date(Date.UTC(year, month - 1, day - 1));
      const post = async (url, body, headers = {}) => {
        const response = await fetcher(url, {
          method: "POST",
          headers,
          body,
          signal: AbortSignal.timeout(10000),
          redirect: "error",
        });
        if (!response.ok) throw new Error();
        return response.json();
      };
      const { access_token } = await post(
        "https://oauth2.googleapis.com/token",
        new URLSearchParams(credentials),
      );
      if (!access_token) throw new Error();
      const reportSpec = {
        dateRange: { startDate: dateParts(start), endDate: dateParts(end) },
        dimensions: ["DATE"],
        dimensionFilters: [
          { dimension: "AD_UNIT", matchesAny: { values: units } },
        ],
        metrics: ["IMPRESSIONS", "ESTIMATED_EARNINGS"],
        localizationSettings: { currencyCode: "KRW" },
      };
      const report = await post(
        "https://admob.googleapis.com/v1/accounts/" +
          publisher +
          "/networkReport:generate",
        JSON.stringify({ reportSpec }),
        {
          Authorization: "Bearer " + access_token,
          "Content-Type": "application/json",
        },
      );
      if (
        !Array.isArray(report) ||
        report[0]?.header?.localizationSettings?.currencyCode !== "KRW" ||
        !report.at(-1)?.footer
      )
        throw new Error();
      const rows = report.slice(1, -1);
      const warnings = report.at(-1).footer.warnings ?? [];
      if (!rows.length)
        throw new Failure(
          502,
          "AdMob에서 이 기간의 데이터를 제공하지 않았습니다.",
        );
      let impressions = 0,
        micros = 0;
      for (const { row } of rows) {
        const m = row?.metricValues;
        if (
          ![
            m?.IMPRESSIONS?.integerValue,
            m?.ESTIMATED_EARNINGS?.microsValue,
          ].every(
            (value) =>
              (typeof value === "string" || typeof value === "number") &&
              /^\d+$/.test(String(value)),
          )
        )
          throw new Failure(
            502,
            "AdMob 노출 또는 수입이 누락되어 수익을 계산할 수 없습니다.",
          );
        impressions += Number(m.IMPRESSIONS.integerValue);
        micros += Number(m.ESTIMATED_EARNINGS.microsValue);
      }
      if (
        !Number.isSafeInteger(impressions) ||
        impressions < 0 ||
        !Number.isSafeInteger(micros) ||
        micros < 0
      )
        throw new Error();
      cache = {
        ...(warnings.length
          ? {
              warning:
                "부분 집계 · " +
                warnings.map((w) => w.type || "AdMob 경고").join(", "),
            }
          : {}),
        asOf: now,
        zone,
        start: start.toISOString().slice(0, 10),
        end: end.toISOString().slice(0, 10),
        impressions,
        earnings: micros / 1e6,
      };
      return cache;
    } catch (error) {
      if (error instanceof Failure) throw error;
      throw new Failure(
        502,
        "AdMob 보고서를 확인하지 못했습니다. 계정 권한, 광고 단위와 통화 설정을 확인하세요.",
      );
    }
  }
  return async () => {
    if (cache && clock() - cache.asOf < 900000) return cache;
    flight ??= query().finally(() => {
      flight = undefined;
    });
    return flight;
  };
}
