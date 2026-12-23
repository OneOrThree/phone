// 실제 승인과 환불을 별도 집계한다. 결제 키와 계정 정보는 입력 계약에도 포함하지 않는다.
export function paymentAlerts({ db, enqueue, day, money }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS payment_samples(
      id TEXT PRIMARY KEY, day TEXT NOT NULL, amount INTEGER NOT NULL, refund INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS payment_day ON payment_samples(day);
  `);
  const insert = db.prepare(
    "INSERT OR IGNORE INTO payment_samples VALUES(?,?,?,?)",
  );
  const totals = db.prepare(`
    SELECT count(*) FILTER(WHERE refund=0) sales,
      count(*) FILTER(WHERE refund=1) refunds,
      coalesce(sum(amount) FILTER(WHERE refund=0),0) gross,
      coalesce(sum(amount) FILTER(WHERE refund=1),0) returned
    FROM payment_samples WHERE day=?
  `);
  function summary(date) {
    const { sales, refunds, gross, returned } = totals.get(date);
    return `${date} KST · 승인 ${sales}건 ${money(gross)} · 환불 ${refunds}건 ${money(returned)}\n환불 차감액 **${money(gross - returned)}** (수수료 차감 전 · 앱은 등록가 기준)`;
  }
  return function ingestPayments(rows, now, c) {
    for (const r of rows) {
      const date = day(r.at / 1000);
      if (!insert.run(r.id, date, r.amount, Number(r.refund)).changes) continue;
      const product =
        r.title
          .replace(/[^가-힣ㄱ-ㅎㅏ-ㅣA-Za-z0-9 .()-]/gu, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 80) || "상점 상품";
      const source = r.id.startsWith("ios-")
        ? "App Store"
        : r.id.startsWith("android-")
          ? "Google Play"
          : "토스";
      const action = r.refund ? "↩️ 환불 완료" : "💳 결제 승인";
      const note =
        r.compensation && !r.refund ? " · 상품 미지급으로 환불 대상" : "";
      enqueue(
        "pg-" + r.id,
        `🐱 **집중할고양** · ${source} ${action}\n${product} · **${r.refund ? "−" : "+"}${money(r.amount)}**${note}\n${summary(date)}`,
      );
    }
    if (rows.length === 250) {
      c.paymentSince = rows.at(-1).at;
      c.paymentCursor = rows.at(-1).id;
      return;
    }
    c.paymentSince = Math.max(c.paymentStart, now - 60000) * 1000;
    c.paymentCursor = "0";
    const today = day(now);
    if (
      c.paymentDay !== today &&
      now - Date.parse(today + "T00:00:00+09:00") >= 60000
    ) {
      if (c.daily)
        enqueue(
          "pg-day-" + c.paymentDay,
          `🐱 **집중할고양** · 결제 일일 집계\n${summary(c.paymentDay)}`,
        );
      c.paymentDay = today;
    }
    db.prepare("DELETE FROM payment_samples WHERE day<?").run(
      day(now - 3 * 86400000),
    );
  };
}
