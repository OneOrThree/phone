import { paymentAlerts } from "./payment-alerts.mjs";
import { requireValue } from "./store.mjs";

const day = (ms) => new Date(ms + 9 * 3600000).toISOString().slice(0, 10);
const money = (won) =>
  won.toLocaleString("ko-KR", { maximumFractionDigits: 4 }) + "원";
const zero = "00000000-0000-0000-0000-000000000000";
const defaults = {
  enabled: false,
  mode: "each",
  threshold: 1000,
  rate: 1400,
  daily: true,
  anomaly: true,
};

// 웹훅과 운영자 토큰은 설정 응답, 큐, 오류 메시지에 포함하지 않는다.
export function adAlerts({
  db,
  webhook,
  read,
  readPayments,
  clock = Date.now,
  post = fetch,
}) {
  const ready =
    /^https:\/\/discord\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/.test(
      webhook,
    );
  db.exec(`
    CREATE TABLE IF NOT EXISTS ad_settings(id INTEGER PRIMARY KEY, config TEXT);
    CREATE TABLE IF NOT EXISTS ad_samples(id TEXT PRIMARY KEY, at INTEGER, day TEXT, won REAL, fish INTEGER);
    CREATE INDEX IF NOT EXISTS ad_sample_day ON ad_samples(day,at);
    CREATE TABLE IF NOT EXISTS ad_messages(id TEXT PRIMARY KEY, content TEXT, state TEXT, created INTEGER);
    CREATE INDEX IF NOT EXISTS ad_pending ON ad_messages(state,created);
    UPDATE ad_messages SET state='unknown' WHERE state='sending';
  `);
  let config = JSON.parse(
    db.prepare("SELECT config FROM ad_settings WHERE id=1").get()?.config ??
      "null",
  );
  const ingestPayments = paymentAlerts({ db, enqueue, day, money });
  let error = "",
    adError = "",
    paymentError = "",
    retry = 0,
    running = false;
  function save(value) {
    db.prepare("INSERT OR REPLACE INTO ad_settings VALUES(1,?)").run(
      JSON.stringify(value),
    );
    config = value;
  }
  function view() {
    const { enabled, mode, threshold, rate, daily, anomaly } =
      config ?? defaults;
    return {
      enabled,
      mode,
      threshold,
      rate,
      daily,
      anomaly,
      ready,
      payments: config?.payments ?? false,
      error: [error, adError, paymentError].filter(Boolean).join(" · "),
      pending: db
        .prepare("SELECT count(*) n FROM ad_messages WHERE state='queued'")
        .get().n,
      uncertain: db
        .prepare("SELECT count(*) n FROM ad_messages WHERE state='unknown'")
        .get().n,
      sent: config?.sent ?? null,
    };
  }
  function configure(input, actor) {
    const {
      enabled,
      mode,
      threshold,
      rate,
      daily,
      anomaly,
      payments = config?.payments ?? false,
    } = input ?? {};
    requireValue(
      [enabled, daily, anomaly, payments].every(
        (v) => typeof v === "boolean",
      ) &&
        ["each", "threshold", "off"].includes(mode) &&
        Number.isSafeInteger(threshold) &&
        threshold >= 1 &&
        threshold <= 10000000 &&
        Number.isFinite(rate) &&
        rate >= 1 &&
        rate <= 10000 &&
        (!enabled || mode !== "off" || daily || anomaly),
      "알림 방식과 금액, 환율을 확인하세요.",
    );
    requireValue(
      (!enabled && !payments) || ready,
      "운영 서버에 Discord 웹훅을 먼저 연결하세요.",
    );
    const now = clock();
    if (!enabled)
      db.prepare(
        "DELETE FROM ad_messages WHERE state='queued' AND id NOT LIKE 'pg-%'",
      ).run();
    if (!payments)
      db.prepare(
        "DELETE FROM ad_messages WHERE state='queued' AND id LIKE 'pg-%'",
      ).run();
    save({
      ...config,
      ...(!config?.enabled && {
        start: now,
        since: now * 1000,
        cursor: zero,
        day: day(now),
      }),
      ...(!config?.payments && {
        paymentStart: now,
        paymentSince: now * 1000,
        paymentCursor: "0",
        paymentDay: day(now),
      }),
      payments,
      enabled,
      mode,
      threshold,
      rate,
      daily,
      anomaly,
      actor,
    });
    adError = paymentError = error = "";
    nextRead = nextPayments = 0;
    return view();
  }
  function enqueue(id, content) {
    db.prepare("INSERT OR IGNORE INTO ad_messages VALUES(?,?,'queued',?)").run(
      id,
      content,
      clock(),
    );
  }
  function stats(date) {
    return db
      .prepare(
        "SELECT count(won) n, coalesce(sum(won),0) total, coalesce(sum(fish),0) fish FROM ad_samples WHERE day=?",
      )
      .get(date);
  }
  function summary(s) {
    return `예상 수익 **${money(s.total)}** · 지급 확인 ${s.n}건 · 평균 ${money(s.total / (s.n || 1))} · 물고기 ${s.fish}마리`;
  }
  function ingest(rows, now, payment = false) {
    const c = { ...config };
    db.exec("BEGIN IMMEDIATE");
    try {
      if (payment) {
        ingestPayments(rows, now, c);
      } else {
        for (const r of rows) {
          const date = day(r.at / 1000);
          const won =
            r.micros === null
              ? null
              : (r.micros / 1e6) * (r.currency === "USD" ? c.rate : 1);
          if (
            !db
              .prepare("INSERT OR IGNORE INTO ad_samples VALUES(?,?,?,?,?)")
              .run(r.id, r.at, date, won, won === null ? 0 : r.fish).changes ||
            !won ||
            c.mode === "off"
          )
            continue;
          const s = stats(date);
          if (
            c.mode === "threshold" &&
            Math.floor(s.total / c.threshold) ===
              Math.floor((s.total - won) / c.threshold)
          )
            continue;
          const title =
            c.mode === "each"
              ? `${r.platform === "ios" ? "iOS" : "Android"} 보상형 광고 · 예상 +${money(won)} · 물고기 ${r.fish}마리`
              : `누적 ${money(Math.floor(s.total / c.threshold) * c.threshold)} 달성`;
          enqueue(
            r.id,
            `🐱 **집중할고양** · ${title}\n${date} KST · ${summary(s)}`,
          );
        }
        if (rows.length === 250) {
          c.since = rows.at(-1).at;
          c.cursor = rows.at(-1).id;
        } else {
          // 늦게 커밋한 행도 읽도록 1분을 겹쳐 조회한다.
          c.since = Math.max(c.start, now - 60000) * 1000;
          c.cursor = zero;
          const today = day(now);
          if (
            c.day !== today &&
            now - Date.parse(today + "T00:00:00+09:00") >= 60000
          ) {
            if (c.daily)
              enqueue(
                "day-" + c.day,
                `🐱 **집중할고양** · ${c.day} KST 일일 집계\n${summary(stats(c.day))}`,
              );
            c.day = today;
          }
          if (c.anomaly) {
            const recent = db
              .prepare(
                "SELECT count(*) n,count(won) paid,avg(won) avg FROM ad_samples WHERE at>=?",
              )
              .get((now - 900000) * 1000);
            const baseline = db
              .prepare(
                "SELECT count(won) n,avg(won) avg FROM ad_samples WHERE at>=? AND at<?",
              )
              .get((now - 86400000) * 1000, (now - 900000) * 1000);
            const hour = Math.floor(now / 3600000);
            if (recent.n >= 20 && recent.paid / recent.n <= 0.7)
              enqueue(
                "fail-" + hour,
                `⚠️ 집중할고양 · 최근 15분 로딩 실패 ${recent.n - recent.paid}건 / 수신 ${recent.n}건`,
              );
            if (
              recent.paid >= 20 &&
              baseline.n >= 20 &&
              recent.avg < baseline.avg * 0.5
            )
              enqueue(
                "drop-" + hour,
                `⚠️ 집중할고양 · 최근 15분 평균 단가 ${money(recent.avg)} · 이전 평균 ${money(baseline.avg)}`,
              );
          }
          db.prepare("DELETE FROM ad_samples WHERE at<?").run(
            (now - 3 * 86400000) * 1000,
          );
        }
      }
      db.prepare(
        "DELETE FROM ad_messages WHERE created<? AND state IN ('sent','unknown','cancelled')",
      ).run(now - 7 * 86400000);
      save(c);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  async function deliver() {
    const row = db
      .prepare(
        "SELECT * FROM ad_messages WHERE state='queued' ORDER BY created,rowid LIMIT 1",
      )
      .get();
    if (!row || clock() < retry) return;
    const mark = (state) =>
      db
        .prepare("UPDATE ad_messages SET state=? WHERE id=?")
        .run(state, row.id);
    mark("sending");
    try {
      const res = await post(webhook + "?wait=true", {
        method: "POST",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(5000),
        body: JSON.stringify({
          content: row.content,
          allowed_mentions: { parse: [] },
        }),
      });
      if (res.ok) {
        mark("sent");
        save({ ...config, sent: clock() });
        error = "";
      } else if ([401, 403, 404, 429].includes(res.status)) {
        retry =
          clock() +
          Math.max(5000, (Number(res.headers.get("retry-after")) || 60) * 1000);
        mark(
          (row.id.startsWith("pg-") ? config.payments : config.enabled)
            ? "queued"
            : "cancelled",
        );
        error = "Discord 전송 대기 중 (" + res.status + ")";
      } else throw new Error();
    } catch {
      mark("unknown");
      error = "Discord 발송 결과 확인 필요";
      retry = clock() + 30000;
    }
  }
  let nextRead = 0,
    nextPayments = 0;
  async function poll(payment, now) {
    const before = config;
    try {
      const rows = payment
        ? await readPayments(
            before.actor,
            before.paymentSince,
            before.paymentCursor,
          )
        : await read(before.actor, before.since, before.cursor ?? zero);
      if (before !== config) return 0;
      ingest(rows, now, payment);
      if (payment) paymentError = "";
      else adError = "";
      return now + (rows.length === 250 ? 0 : 10000);
    } catch {
      if (payment) paymentError = "결제 데이터 조회 실패";
      else adError = "광고 데이터 조회 실패";
      return now + 30000;
    }
  }
  async function tick() {
    if (!ready || !(config?.enabled || config?.payments) || running) return;
    running = true;
    try {
      const now = clock();
      if (config.payments && now >= nextPayments)
        nextPayments = await poll(true, now);
      if (config.enabled && now >= nextRead) nextRead = await poll(false, now);
      if (config.enabled || config.payments) await deliver();
    } catch {
      error = "발송 대기열 확인 필요";
    } finally {
      running = false;
    }
  }
  return { view, configure, tick };
}
