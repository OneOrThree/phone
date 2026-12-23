-- 한국 시간 1월 20일을 포함한다. 이미 더 길게 연장한 환경의 기한은 줄이지 않는다.
UPDATE seasonal_island_themes
SET claim_until = TIMESTAMPTZ '2027-01-21 00:00:00+09'
WHERE product_id = 'christmas'
  AND claim_until < TIMESTAMPTZ '2027-01-21 00:00:00+09';
