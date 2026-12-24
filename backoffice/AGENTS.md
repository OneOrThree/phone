# AGENTS.md — 백오피스

운영진이 공지·운영진의 편지·강제 업데이트 최소 버전·고양이 잡지·정책(집중·황금 물고기·건설)·꾸미기 지급·꾸미기 아이템 현황과 추첨 풀·출시 현황·모니터링 링크를 다루는 관리 웹이다. 루트 `AGENTS.md`·`CLAUDE.md`에 더하는 규칙이고, 상세는 [README.md](README.md)에 있다.

## 구조와 검증

- Node 24 백오피스 서버(`server/*.mjs`)와 React 18·Vite·TypeScript 화면(`src/`)이다. 상태는 SQLite(`BACKOFFICE_STATE_DIR`, 기본 `var/`)에 둔다.
- 로컬 모드는 `npm ci && npm run build && npm start` → `http://127.0.0.1:4310`, `test`/`test`다. 외부 서비스를 부르지 않는다.
- 검증은 `npm test`(승인·복구·인증·CSRF)와 `npm run build`(TypeScript·번들)다.
- 인증은 운영자 세션 쿠키(8시간)와 CSRF 값이다. 연결 모드 운영자는 `member-1`~`member-3`이고, 앱 JWT는 쓰지 않는다.

## 운영 배포 경로

- 현행 백오피스 운영 배포는 iwinv R2 수동 CI/CD다. `r2-ci.iwinv.yml`로 이미지를 발행하고, 선택한 CI 실행과 같은 커밋 SHA(`main` 또는 `release`)·슬롯으로 `r2-cd.iwinv.yml`을 `role=backoffice`로 수동 실행해 `catus-production-iwinv` 소유자 승인을 받아 교체한다(`main`과 `release` 자체가 같은 SHA일 필요는 없으며 R2 CI 성공 ≠ 배포 성공). `role=backoffice`는 `data` 호스트의 PostgreSQL·Kafka·Redis를 재시작하지 않고 기존 설정을 유지한 채 백오피스 컨테이너만 교체한다(`role=data`는 데이터 기반 서비스까지 재구성할 때만 선택한다).
- dev 백오피스는 없다. 기존 AWS `backoffice-cd.prod-V2.yml`은 현재 비활성(`disabled_manually`)이지만 파일의 `main` push 트리거가 남아 있어, 재활성화하면 `backoffice/**`(`.md` 제외)의 main 머지가 바로 운영 배포를 시작한다.
- 백오피스가 쓰는 Data·Notification 계약이 운영에 먼저 있어야 한다. iwinv에서는 `role=app` 배포와 기동을 확인한 뒤 같은 슬롯으로 `role=backoffice`를 배포한다. 계약이 없으면 백오피스가 기동을 거부해 교체가 실패하고 직전 Compose 설정으로 복구를 시도한다.
- `.md`만 바꾼 변경은 운영 백오피스 재배포 대상이 아니다. 절차와 복구는 [파이프라인 지도](../docs/engineering/pipeline-map.md)와 [prod V2 파이프라인 「백오피스」](../docs/engineering/prod-v2-pipeline.md#백오피스)를 따른다.

## 지킬 것

- 브라우저에는 운영자 세션만 보낸다. 서비스 토큰은 백오피스 서버 안에만 두고, `/internal/**`는 인터넷에 열지 않는다.
- 운영 데이터는 백오피스 서버가 Data·Notification 내부 HTTP를 운영자별 토큰으로 불러 읽고 쓴다. DB에 직접 붙지 않는다.
- 인스턴스는 하나만 띄운다. 정책 작업 잠금이 프로세스 안에 있다.
- SQLite는 코드로만 바꾼다. 상태·발송자·publicationId를 손으로 고치지 않는다.
- 결과 확인 필요(`uncertain`·`approval_uncertain`) 항목은 최초 운영자가 같은 요청으로 재시도한다. 새 초안으로 다시 보내지 않는다.
- 테스트와 배포 검증에서는 실제 발송·게시를 하지 않는다. 발송 게이트(dispatch gate)는 사람이 연다.
- 부하 시험은 루트 `CLAUDE.md` 「Hard lines」 2번을 따른다.
