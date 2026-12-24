# 파이프라인 지도

이 문서는 「바꾼 경로 → PR에서 도는 것 → 머지 뒤 → 운영까지」의 정본이다. 상세 절차는 [dev V2 파이프라인](dev-v2-pipeline.md)과 [prod V2 파이프라인](prod-v2-pipeline.md)을 따른다. 용어는 [CONTEXT.md](../../CONTEXT.md)를 따른다. 워크플로 내용과 GitHub 활성·비활성 상태, 레포 변수, 환경 설정은 2026-12-24 main(`db528f515`) 기준으로 조회해 갱신했다.

**현행 운영과 보호 (2026-12-24 기준)**:
- **운영 iwinv R2 수동 CI/CD(현행 활성)**: 서버 4종과 백오피스 운영 배포는 `r2-ci.iwinv.yml`과 `r2-cd.iwinv.yml`을 `main` 또는 `release`에서 **수동 실행**한다. 정상 배포는 **선택한 CI 실행과 CD 실행의 커밋 SHA와 R2 슬롯(`a`/`b`)이 일치**해야 하며(`main`과 `release` 브랜치 자체가 같은 SHA일 필요는 없다 — 예: `main`과 `release` merge 커밋은 SHA가 다르고 소스 트리만 같을 수 있다), GitHub 환경 `catus-production-iwinv`에서 소유자(`joejaeyoung`) 승인을 거쳐 Tailscale 사설망으로 배포한다. **R2 CI 성공은 이미지 발행 완료일 뿐 운영 배포 성공이 아니다.** 실제 반영 여부는 CD 실행 결과와 R2 `deployments/app/current-iwinv.json`, 실서버 실행 이미지·상태로 확인한다. `role=app`(서버 4종)과 `role=backoffice`(기존 Compose 설정을 유지한 백오피스 단독 교체)를 분리하며, `role=data`는 PostgreSQL·Kafka·Redis까지 재구성할 때만 선택한다.
- **미사용 AWS 운영 V2 · dev V2 Auto CD(수동 비활성)**: AWS 운영 V2 워크플로 7종(`prod-ci-V2.yml`·`prod-cd-V2.yml`·`kafka-ci.prod-V2.yml`·`kafka-cd.prod-V2.yml`·`redis-ci.prod-V2.yml`·`redis-cd.prod-V2.yml`·`backoffice-cd.prod-V2.yml`)과 dev 자동 배포(`cd-auto.dev-v2.yml`)는 모두 GitHub에서 `disabled_manually` 상태다. dev CI 워크플로들은 PR·push 검사/이미지 빌드로 계속 돌지만 `main` 머지가 dev V2나 AWS 운영으로 자동 배포되지는 않는다.
- **release 보호와 소유자 승인/머지**: `release`는 PR로만 바뀐다 — 관리자 포함, 승인 0명, 대화 해결 필수, force push·삭제 금지([release 브랜치 보호](../conventions/release-protection.md)). GitHub 환경 승인(`catus-production-iwinv` 등)과 PR 머지는 소유자(사람)가 직접 처리한다.
- **앱 출시 게이트와 현재 차단**: `.github/scripts/app-server-gate.py`와 `smoke/contracts/release_check.py`는 아직 기존 `deployment-status`(`prod-V2/app.json`·`prod-V2/app-proof.json`), `release`의 `prod-cd-V2.yml` 실행, dev smoke(`APP_COMPATIBILITY_RUN_ID`)를 참조한다. iwinv 배포는 `deployment-status`를 갱신하지 않으므로 현재 `main`에서는 Android CI가 **검증용 AAB**만 빌드·폐기해 Play internal 자동 게시가 차단되며, 로컬 출시 명령도 게이트를 통과해야 진행한다(기존 보호·승인은 유지하며 우회하지 않는다). 스토어 심사와 일반 공개는 별도 수동·보류다.

## 1. 변경 영역별 흐름

- 모든 PR에서는 경로와 상관없이 `agent-harness`가 돈다. main 대상 PR에서는 `pr-ci-policy`와 `migration-immutable`도 돈다.
- 경로 필터 목록은 각 워크플로 파일이 정본이다. dev V2 CI의 경로는 [dev V2 파이프라인 「CI」](dev-v2-pipeline.md#ci)에 있다.
- 현행 운영(iwinv)은 항상 사람이 수동으로 바꾼다. `main` 또는 `release` 머지만으로 운영 이미지 발행이나 배포가 시작되지 않는다. 선택한 `r2-ci.iwinv.yml`(발행)과 `r2-cd.iwinv.yml`(배포) 실행의 커밋 SHA·슬롯이 같아야 하며(`main`과 `release` 자체가 같은 SHA일 필요는 없다), 두 단계 모두 환경 `catus-production-iwinv`에서 소유자 승인을 거쳐야 운영에 반영된다. R2 CI 성공만으로 배포 완료로 판단하지 않고 R2 `deployments/app/current-iwinv.json`과 실서버 이미지를 확인한다.
- 기존 AWS 운영 V2 7종(`prod-ci-V2`·`prod-cd-V2`·`kafka-*`·`redis-*`·`backoffice-cd.prod-V2`)과 `cd-auto.dev-v2`는 `disabled_manually`로 꺼져 있다. 백오피스도 현재는 main 머지 자동 배포가 아니라 iwinv 수동 배포(`role=backoffice`)다(단 `backoffice-cd.prod-V2.yml` 파일의 `main` push 트리거는 남아 있어 재활성화 시 자동 시작된다).

| 바꾼 경로 | PR에서 | main 머지 뒤 | 운영까지 |
| --- | --- | --- | --- |
| `app/metaverse-web` | `metaverse-web-ci` 타입·단위/통합·빌드·로컬 Worker 검사 | 같은 검사만 실행 | 소유자가 요청할 때 검증한 main 커밋의 Cloudflare `cattus-3d-room`과 Vercel `cattus-web-demo`를 수동 배포. AWS·앱 출시 워크플로와 분리 |
| `app/app-dev` JS·TS | `app-lint`, `app-android-ci`(계약 테스트만, AAB 없음) | `app-lint`, `app-android-ci`(서버 선행 게이트 결과에 따라 검증용 AAB 폐기 또는 게시용 AAB 생성), `app-ios-testflight-dev`(건너뜀) | Android: `prod-V2`/dev 호환성 게이트를 통과한 게시용 AAB일 때만 `app-android-cd`가 `play-internal`에서 서명해 Play internal 게시(현재 `main`은 게이트 미충족으로 검증용 AAB만 빌드·게시 차단). 프로덕션 승격·스토어 심사·공개는 Play 콘솔 수동·보류. iOS·OTA: 로컬 `app/app-dev/ios/testflight.sh`·`app/app-dev/scripts/ota-update.sh`(서버 게이트 적용), 스토어 심사·공개 보류 |
| iOS 네이티브 `app/app-dev/ios` | `app-lint`만. iOS 컴파일 검사는 없다 | `app-lint`, `app-ios-testflight-dev`(건너뜀) | 로컬 빌드 → TestFlight(스토어 심사·공개 보류) |
| Android 네이티브 `app/app-dev/android`·`modules/*/android` | `app-lint`, `app-android-build`, `app-android-ci` | `app-lint`, `app-android-build`, `app-android-ci`(검증용 또는 게시용 AAB) | 게이트 통과한 게시용 AAB일 때만 `app-android-cd` → Play internal, 프로덕션 승격·심사·공개는 Play 콘솔 수동·보류 |
| `server/data-api` | `data-api-ci.dev-v2`, `satellite-ci.dev-v2`, Java·`build.gradle`이면 `api-dog-generate` (`prod-ci-V2`는 현재 `disabled_manually`) | `data-api-ci.dev-v2`가 GAR 이미지 발행 (`cd-auto.dev-v2`는 `disabled_manually`라 dev 자동 배포 없음) | `main` 또는 `release`에서 선택한 `r2-ci.iwinv.yml`과 같은 SHA·슬롯으로 `r2-cd.iwinv.yml`(`role=app`) 수동 실행 + `catus-production-iwinv` 소유자 승인(CI 성공 ≠ 배포 성공; R2 `deployments/app/current-iwinv.json`·실서버 확인). 마이그레이션은 이미지 롤백으로 되돌아가지 않아 사전 백업·호환성 검토 필수(AWS `prod-cd-V2`는 현재 `disabled_manually`) |
| `server/realtime` | `realtime-ci.dev-v2`, `data-api-ci.dev-v2` (`prod-ci-V2`는 현재 `disabled_manually`) | data-api와 같다 | data-api와 같다 |
| `server/business-api` | `satellite-ci.dev-v2`, Java·`build.gradle`이면 `api-dog-generate`, `ApiErrorCode.java`면 `app-lint` (`prod-ci-V2`는 현재 `disabled_manually`) | `satellite-ci.dev-v2`가 이미지 발행 (`cd-auto.dev-v2`는 `disabled_manually`) | data-api와 같다 (`r2-ci.iwinv.yml` → `r2-cd.iwinv.yml` `role=app`) |
| `server/notification` | `satellite-ci.dev-v2` (`prod-ci-V2`는 현재 `disabled_manually`) | business-api와 같다 | data-api와 같다 (`r2-ci.iwinv.yml` → `r2-cd.iwinv.yml` `role=app`) |
| 서버 문서 `server/<서버>/**/*.md`만 | 그 서버의 dev CI(PR 경로는 문서를 빼지 않는다) | `satellite-ci.dev-v2` push 경로는 문서를 빼지 않아 이미지는 발행되나 `cd-auto.dev-v2`가 `disabled_manually`라 자동 배포 없음 | 없음. 운영 계획(`catus-plan.py`)은 `.md`를 뺀다 |
| `backoffice` | `backoffice-ci` | `backoffice-ci` (`backoffice-cd.prod-V2`는 현재 `disabled_manually`라 main 머지 자동 배포 없음. 단 재활성화 시 `.md` 제외 push로 시작) | dev 없음. `role=app` 반영 확인 뒤 같은 SHA·슬롯으로 `r2-ci.iwinv.yml` → `r2-cd.iwinv.yml`(`role=backoffice`, `data` 기반 서비스 재시작 없음) 수동 실행 + `catus-production-iwinv` 소유자 승인 |
| Kafka `server/scripts/v2/dev/kafka`, `server/scripts/v2/prod/kafka*` | dev 파일은 `kafka-ci.dev-v2`, `server/scripts/**`라 `satellite-ci.dev-v2`도 돈다 (`kafka-ci.prod-V2`는 현재 `disabled_manually`) | dev 파일은 GCS 발행(`cd-auto.dev-v2` 비활성). prod 파일은 없음 | AWS `kafka-cd.prod-V2`는 현재 `disabled_manually`(미사용 AWS). iwinv data 호스트 Kafka 재구성은 꼭 필요할 때만 `r2-cd.iwinv.yml`(`role=data`) 수동 실행 + 소유자 승인 |
| Redis `server/scripts/v2/dev/redis`, `server/scripts/v2/prod/redis*` | Kafka와 같은 방식(`redis-ci.dev-v2`, AWS `redis-ci.prod-V2`는 `disabled_manually`) | Kafka와 같은 방식 | Kafka와 같은 방식(AWS `redis-cd.prod-V2` 비활성, iwinv 재구성은 필요 시에만 `role=data`) |
| PostgreSQL `server/scripts/v2/dev/postgres` | `postgres-ci.dev-v2`, `satellite-ci.dev-v2` | GCS 발행(`cd-auto.dev-v2` 비활성) | iwinv data 호스트 PostgreSQL 재구성은 필요 시에만 `role=data`. Flyway SQL은 `server/data-api` 행을 따른다 |
| 이미지 CDN `assets-cdn`, `scripts/assets-cdn` | `image-assets` 검사, `app-lint` | 검사·`app-lint`만 | dev CDN은 `image-assets` 수동 실행(발행·롤백). 운영 CDN은 없다 |
| 스모크 `smoke/server` | `smoke-check` | 바로 도는 것은 없다 (`cd-auto.dev-v2` 비활성) | 운영 스모크 워크플로는 없다 |
| CI 스크립트 `.github/scripts` | `satellite-ci.dev-v2`, `.github/scripts/v2/iwinv/**`면 `r2-ci.iwinv`도 (`prod-ci-V2`는 `disabled_manually`) | `satellite-ci.dev-v2` (`cd-auto.dev-v2` 비활성) | iwinv 배포 스크립트 변경은 다음 수동 `r2-ci.iwinv`·`r2-cd.iwinv`부터 적용. `catus-plan.py` `SHARED` 변경은 AWS `prod-ci-V2` 재활성화 시 서버 4종 전체 재빌드(공용 `be-gradle.yml`·`ci-jar` 등은 iwinv 빌드에도 영향) |
| 문서 `docs`, 루트 `*.md` | 상시 3개뿐: `pr-ci-policy`, `migration-immutable`, `agent-harness`. `agent-harness`가 하네스 문서의 링크·경로·워크플로 언급을 검사한다 | 없음 | 없음 |

예외와 주의:

- `server/*` 아래 `.md`도 dev 지문 입력이다(`.github/scripts/v2/dev/dev-fingerprint-V2.py`). 현재 `cd-auto.dev-v2.yml`이 `disabled_manually`라 dev 자동 재배포는 돌지 않지만, `satellite-ci.dev-v2.yml` push는 계속 돈다. 운영 지문(`.github/scripts/catus-plan.py`)은 `.md`와 `/docs/`를 뺀다.
- 운영 지문 입력은 `catus-plan.py`의 `SHARED`다. AWS `prod-ci-V2.yml`은 현재 비활성이지만, 공용 빌드 입력(`be-gradle.yml`, `ci-jar`, `.dockerignore`, `server/gradle*`)은 iwinv `r2-ci.iwinv.yml`과 dev 빌드에도 영향을 준다.
- dev 지문 공용 입력은 `dev-fingerprint-V2.py`의 `SHARED`와 서비스별 목록이다(`be-gradle.yml`, `ci-jar`, `gar-login`, `.dockerignore`, dev V2 서버 CI 워크플로, `satellite-check.yml`, `satellite-ci-plan.py`).
- `docs/prd/fishcat/island-movement/fixtures/**`는 문서 폴더지만 `app-lint`를 돌린다. release 대상 PR에서는 `docs/architecture/**`·`docs/contracts/**`가 `satellite-ci.prod`를 돌린다.
- 서버 선행 게이트 `.github/scripts/app-server-gate.py`와 `smoke/contracts/release_check.py`는 아직 `deployment-status`(`prod-V2/app.json`·`prod-V2/app-proof.json`), `release`의 `prod-cd-V2.yml` 최신 실행, dev smoke(`APP_COMPATIBILITY_RUN_ID`)를 기준으로 삼는다. iwinv 배포는 이 기록을 갱신하지 않으므로 현재 `main`의 Android CI는 검증용 AAB만 만들고 게시를 차단한다. 기존 보호와 승인을 우회하지 않는다. 상세는 [Android CI와 Play 내부 테스트 CD](../conventions/android-ci-cd.md)와 [앱 출시 검증과 운영 오류 감시](app-release-safety.md)를 따른다.

## 2. 워크플로

`.github/workflows/`에 은퇴하지 않은 워크플로를 더하면 `agent-harness`가 이 지도에 그 파일 이름이 없다고 실패한다. 새 워크플로는 2-1 표에 한 줄을 더한다. 폐기해 파일을 제거할 때는 2-2 표에 제거 상태와 대체 경로를 남긴다. 문서가 은퇴한 워크플로 이름을 적을 때는 같은 줄에 «V1»·«옛» 같은 표시를 쓴다.

### 2-1 살아 있는 워크플로

2026-12-24 현재 저장소에 남아 있는 워크플로 목록이다. AWS 운영 V2 7종과 `cd-auto.dev-v2.yml`은 GitHub에서 수동 비활성(`disabled_manually`) 상태이며 목적 열에 표기했다.

| 영역 | 파일 | GitHub 이름 | 목적 |
| --- | --- | --- | --- |
| 공통 | [pr-ci-policy.yml](../../.github/workflows/pr-ci-policy.yml) | PR CI 정책 | main·release 대상 모든 PR(라벨·대상 변경 포함). 승격 PR 판정과 `release:*` 라벨 검사. 운영 영향 경고(`prod-impact.py --files`) 출력 |
| 공통 | [migration-immutable.yml](../../.github/workflows/migration-immutable.yml) | 적용된 마이그레이션 불변 | release 대상이 아닌 모든 PR. 통합 브랜치에 들어간 Flyway 파일의 수정·삭제·개명을 막는다. `db-tools` 잡(DB 전환 도구 검사)이 `server/data-api/docs/db/test-*.py` 4종을 돌린다(`test-backoffice-bridge-integration.py`는 Docker를 쓴다) |
| 웹 | [metaverse-web-ci.yml](../../.github/workflows/metaverse-web-ci.yml) | Cattus 3D Web CI | 3D 웹과 공유 토큰 변경의 main PR·push 검사. localhost Worker만 실행하며 배포하지 않는다 |
| 공통 | [agent-harness.yml](../../.github/workflows/agent-harness.yml) | Agent Harness | 모든 PR과 main push(경로 필터 없음). 에이전트 설정·게이트 자체 검사, 하네스 문서의 링크·경로·워크플로 언급, 이 지도에 활성 워크플로가 모두 있는지, 스킬 머리말, 루트 `CLAUDE.md` 12KB 상한, 용어집 금지어, `.claude/skills/*/scripts`의 `test_*.py` |
| 공통 | [smoke-check.yml](../../.github/workflows/smoke-check.yml) | Smoke Checks | `smoke/server/**` 변경 PR(main·release). 스모크 케이스 오프라인 검사 |
| 공통 | [api-dog-generate.yml](../../.github/workflows/api-dog-generate.yml) | Generate OpenAPI Docs | Data·Business Java·`build.gradle` 변경 PR, main·release·`bfeat/`·`bfix/`·`brefactor/` push, 수동. OpenAPI 생성. push에서만 gh-pages 게시·Apidog 반영·Slack 알림 |
| 공통 | [api-docs-cleanup.yml](../../.github/workflows/api-docs-cleanup.yml) | Cleanup Feature Docs | 브랜치 삭제. 지운 `bfeat/`·`bfix/`·`brefactor/`·`feat/` 브랜치의 OpenAPI 문서를 gh-pages에서 지운다 |
| 공통 | [be-gradle.yml](../../.github/workflows/be-gradle.yml) | Backend Gradle | 재사용 전용. 서비스별 Gradle 검사(기본 `build`)와 같은 실행 안의 JAR 전달 |
| 공통 | [satellite-check.yml](../../.github/workflows/satellite-check.yml) | Satellite Checks | 재사용 전용. Business API·Notification 계약·통합 검사 |
| 운영 iwinv | [r2-ci.iwinv.yml](../../.github/workflows/r2-ci.iwinv.yml) | Cattus R2 Image CI (iwinv) | **현행 운영 CI(active)**. 관련 PR에서 단위 테스트·서버 4종 및 백오피스 `linux/amd64` 아카이브 빌드·로드 검증. `main`/`release` 수동 실행에서 `catus-production-iwinv` 소유자 승인 후 Cloudflare R2(`cattus-releases` 2슬롯 `a`/`b`) 발행·재다운로드·SHA-256·통합 manifest 기록 |
| 운영 iwinv | [r2-cd.iwinv.yml](../../.github/workflows/r2-cd.iwinv.yml) | Cattus R2 CD (iwinv) | **현행 운영 CD(active)**. `main`/`release` 수동 실행(`role`·`slot`·`rollback`). `catus-production-iwinv` 소유자 승인 후 동일 SHA·슬롯 manifest를 검증해 Tailscale 사설망으로 배포한다. `app`은 API 서버, `backoffice`는 기존 설정을 사용해 관리 앱만 교체하며 실패 시 직전 Compose 설정으로 복구를 시도한다. `data`는 PostgreSQL·Kafka·Redis까지 재구성할 때만 선택한다 |
| dev V2 서버 | [data-api-ci.dev-v2.yml](../../.github/workflows/data-api-ci.dev-v2.yml) | Data API CI (dev)-v2 | Data·Realtime·공용 빌드 입력 PR과 main push, 수동(active). Data·Realtime Gradle. main에서 GAR amd64 이미지 발행(`cd-auto.dev-v2`는 비활성) |
| dev V2 서버 | [realtime-ci.dev-v2.yml](../../.github/workflows/realtime-ci.dev-v2.yml) | Realtime CI (dev)-v2 | `server/realtime/**` PR, `data-api-ci.dev-v2`가 호출(active). Realtime Gradle. 수동 실행 트리거는 없다 |
| dev V2 서버 | [satellite-ci.dev-v2.yml](../../.github/workflows/satellite-ci.dev-v2.yml) | Satellite CI (dev)-v2 | Business·Notification·Data·`server/scripts/**`·`.github/scripts/**` PR과 main push, 수동(active). 계약 검사·Gradle. main에서 GAR amd64 이미지 발행(`cd-auto.dev-v2`는 비활성) |
| dev V2 런타임 | [kafka-ci.dev-v2.yml](../../.github/workflows/kafka-ci.dev-v2.yml) | Kafka CI (dev)-v2 | dev Kafka 런타임 파일 PR과 main push, 수동(active). 검사, main에서 GCS 산출물 발행 |
| dev V2 런타임 | [redis-ci.dev-v2.yml](../../.github/workflows/redis-ci.dev-v2.yml) | Redis CI (dev)-v2 | dev Redis 런타임 파일 PR과 main push, 수동(active). 검사, main에서 GCS 산출물 발행 |
| dev V2 런타임 | [postgres-ci.dev-v2.yml](../../.github/workflows/postgres-ci.dev-v2.yml) | PostgreSQL CI (dev)-v2 | dev PostgreSQL 런타임 파일 PR과 main push, 수동(active). 검사, main에서 GCS 산출물 발행 |
| dev V2 배포 | [cd-auto.dev-v2.yml](../../.github/workflows/cd-auto.dev-v2.yml) | Auto CD (dev)-v2 | **현재 `disabled_manually`(미사용 dev)**. 원래 dev CI 5종 완료로 dev V2 VM 3대 자동 배포·스모크·배지를 수행했다 |
| dev V2 배포 | [app-cd.dev-v2.yml](../../.github/workflows/app-cd.dev-v2.yml) | App CD (dev)-v2 | 수동(Infra manifest URI, 현재 dev 미사용). 서버 4종 수동 배포 |
| dev V2 배포 | [kafka-cd.dev-v2.yml](../../.github/workflows/kafka-cd.dev-v2.yml) | Kafka CD (dev)-v2 | 수동(manifest URI, 현재 dev 미사용). dev Kafka 런타임 적용 |
| dev V2 배포 | [redis-cd.dev-v2.yml](../../.github/workflows/redis-cd.dev-v2.yml) | Redis CD (dev)-v2 | 수동(manifest URI, 현재 dev 미사용). dev Redis 런타임 적용 |
| dev V2 배포 | [postgres-cd.dev-v2.yml](../../.github/workflows/postgres-cd.dev-v2.yml) | Postgres CD (dev)-v2 | 수동(manifest URI, 현재 dev 미사용). dev PostgreSQL 런타임 적용 |
| dev V2 배포 | [ops-smoke.dev-v2.yml](../../.github/workflows/ops-smoke.dev-v2.yml) | 서버 스모크 스냅샷 (dev)-v2 | 수동(현재 dev 미사용). `oneorthree-v2.dev.mooo.com` 스모크. 앱 호환성 게이트(`APP_COMPATIBILITY_RUN_ID`)가 이 워크플로 또는 `cd-auto.dev-v2`의 `smoke-results`를 참조한다 |
| 운영 V2(AWS) | [prod-ci-V2.yml](../../.github/workflows/prod-ci-V2.yml) | Cattus app CI V2 | **현재 `disabled_manually`(미사용 AWS)**. 원래 PR·release push에서 arm64 ECR 이미지·S3 산출물·`catus-v*-V2` 태그 발행 |
| 운영 V2(AWS) | [prod-cd-V2.yml](../../.github/workflows/prod-cd-V2.yml) | Cattus app CD V2 | **현재 `disabled_manually`(미사용 AWS)**. 원래 `catus-production-V2` 승인 후 SSM 배포. 기존 `app-server-gate.py`가 아직 이 워크플로의 `release` 최신 실행을 참조한다 |
| 운영 V2(AWS) | [kafka-ci.prod-V2.yml](../../.github/workflows/kafka-ci.prod-V2.yml) | Cattus kafka CI V2 | **현재 `disabled_manually`(미사용 AWS)**. AWS Kafka 설정 묶음·`kafka-v*-V2` 태그 발행 |
| 운영 V2(AWS) | [kafka-cd.prod-V2.yml](../../.github/workflows/kafka-cd.prod-V2.yml) | Cattus kafka CD V2 | **현재 `disabled_manually`(미사용 AWS)**. AWS Kafka 수동 배포 |
| 운영 V2(AWS) | [redis-ci.prod-V2.yml](../../.github/workflows/redis-ci.prod-V2.yml) | Cattus redis CI V2 | **현재 `disabled_manually`(미사용 AWS)**. AWS Redis 설정 묶음·`redis-v*-V2` 태그 발행 |
| 운영 V2(AWS) | [redis-cd.prod-V2.yml](../../.github/workflows/redis-cd.prod-V2.yml) | Cattus redis CD V2 | **현재 `disabled_manually`(미사용 AWS)**. AWS Redis 수동 배포 |
| 운영 V2(AWS) | [satellite-ci.prod.yml](../../.github/workflows/satellite-ci.prod.yml) | Satellite CI (prod) | release 대상 PR(active). Business API·Notification 경계 계약 검사. 승격 PR은 기능 테스트를 건너뛴다 |
| 백오피스 | [backoffice-ci.yml](../../.github/workflows/backoffice-ci.yml) | Backoffice CI | `backoffice/**` PR(main·release)과 main push, 수동(active). npm test·build와 관련 Python 테스트 |
| 백오피스 | [backoffice-cd.prod-V2.yml](../../.github/workflows/backoffice-cd.prod-V2.yml) | Cattus backoffice CD V2 | **현재 `disabled_manually`(미사용 AWS)**. 현행 백오피스 배포는 `r2-cd.iwinv.yml`(`role=backoffice`)이다. 단 파일에 `main` push 트리거가 남아 있어 재활성화 시 자동 시작된다 |
| 모바일 앱 | [app-lint.yml](../../.github/workflows/app-lint.yml) | Lint | `app/app-dev/**` PR과 main push, 다른 워크플로가 호출(active). ESLint·Prettier·tsc·jest |
| 모바일 앱 | [app-android-build.yml](../../.github/workflows/app-android-build.yml) | Android Checks | Android 네이티브 입력 PR과 main push, 호출(active). Android 네이티브 컴파일·XML 검사 |
| 모바일 앱 | [app-android-ci.yml](../../.github/workflows/app-android-ci.yml) | Android CI | `app/app-dev/**`(iOS 폴더 제외) PR과 main push, 수동(active). PR은 계약 테스트만. main은 운영 서버 코드가 `prod-V2/app.json`과 다르거나 `APP_COMPATIBILITY_RUN_ID`가 없으면 **검증용 AAB**만 빌드하고 폐기한다. 배포 기록 조회 오류나 호환성 불일치는 실패한다. 두 검사를 통과해야 **게시용 AAB**를 만든다. AWS 의존을 제거했고 공개 SDK 설정은 GitHub 변수 `POSTHOG_PROJECT_TOKEN`·`POSTHOG_REGION`에서 읽는다 |
| 모바일 앱 | [app-android-cd.yml](../../.github/workflows/app-android-cd.yml) | Android CD | 자동 게시는 `main` push에서 `publish=true`인 경우만 진행한다. 수동 CI 결과는 소유자 요청에 따라 `main`에서 CD를 별도로 실행한다. 서버 검사와 게시용 AAB 검증 뒤 `play-internal` 환경에서 서명하고 Play internal에 게시한다(검증용 CI에서는 생략). 스토어 심사·프로덕션 승격은 Play 콘솔 수동·보류 |
| 모바일 앱 | [play-signing-check.yml](../../.github/workflows/play-signing-check.yml) | Play 업로드 키 검증 | main 수동 실행(active). `play-internal`의 업로드 키로 테스트 파일을 서명하고 인증서 지문을 확인한다. 앱을 빌드하거나 게시하지 않는다 |
| 모바일 앱 | [app-ios-testflight-dev.yml](../../.github/workflows/app-ios-testflight-dev.yml) | iOS TestFlight (dev) | `app/app-dev/**`(Android·문서 제외) main push, 수동(active). 레포 변수 `IOS_DEV_RUNNERS`가 없어 main push 실행은 건너뛴다 |
| 모바일 앱 | [image-cache-swift.yml](../../.github/workflows/image-cache-swift.yml) | 이미지 캐시 Swift 검사 | `modules/catus-asset-cache/**` PR과 main push(active). Swift 검사 |
| 모바일 앱 | [ai-focus-integration.yml](../../.github/workflows/ai-focus-integration.yml) | AI Focus Integration Checks | AI 집중 측정 피처 브랜치(`afeat/GROMO-25*` 8개) 대상 PR(active). `app-lint`·`app-android-build`를 부른다 |
| 모바일 앱 | [image-assets.yml](../../.github/workflows/image-assets.yml) | 이미지 CDN | `assets-cdn/**` 등 PR과 main push는 검사(active). main 수동 실행은 CDN 발행·롤백(환경 `image-assets-<environment>`) |
| 기타 | [loadtest.yml](../../.github/workflows/loadtest.yml) | Loadtest | 수동(active). GCP의 k6 부하 시험 실행기. AWS 대상 부하 테스트는 영구 금지. 실행 조건은 [loadtest/README.md](../../loadtest/README.md) |

### 2-2 V1 워크플로와 V2 대응

2026-11-02 구 서버와 러너 종료 후 아래 V1 파일 14개를 제거했다. GitHub 등록은 모두 비활성화했다. V2와 공용 검사는 유지한다. `catus-plan.py`의 운영 지문 입력도 `prod-ci-V2.yml`로 갱신했으므로 다음 release에서 서버 4종의 지문이 바뀔 수 있다.

| V1 파일 | 상태(2026-11-02) | 하던 일 | V2 대응 |
| --- | --- | --- | --- |
| `prod-ci.yml` | 제거됨 | 운영 V1 발행 | [prod-ci-V2.yml](../../.github/workflows/prod-ci-V2.yml). 운영 지문 입력도 V2 CI로 전환했다 |
| `prod-cd.yml` | 제거됨 | 운영 V1 배포(환경 `catus-production`) | [prod-cd-V2.yml](../../.github/workflows/prod-cd-V2.yml) |
| `data-api-ci.dev.yml` | 제거됨 | 옛 dev VM Data·Realtime CI | [data-api-ci.dev-v2.yml](../../.github/workflows/data-api-ci.dev-v2.yml) |
| `realtime-ci.dev.yml` | 제거됨 | 옛 dev VM Realtime CI | [realtime-ci.dev-v2.yml](../../.github/workflows/realtime-ci.dev-v2.yml) |
| `data-api-cd.dev.yml` | 제거됨 | 옛 dev VM Data·Realtime 배포 | [cd-auto.dev-v2.yml](../../.github/workflows/cd-auto.dev-v2.yml) |
| `satellite-ci.dev.yml` | 제거됨 | 옛 dev VM Business·Notification CI | [satellite-ci.dev-v2.yml](../../.github/workflows/satellite-ci.dev-v2.yml) |
| `satellite-cd.dev.yml` | 제거됨 | 옛 dev VM Business·Notification 배포 | [cd-auto.dev-v2.yml](../../.github/workflows/cd-auto.dev-v2.yml) |
| `ops-smoke.dev.yml` | 제거됨 | `oneorthree.dev.mooo.com` 스모크 | [ops-smoke.dev-v2.yml](../../.github/workflows/ops-smoke.dev-v2.yml) |
| `ops-datadog.dev.yml` | 제거됨 | 옛 dev VM Datadog 켜기·끄기 | 없음. dev V2는 Datadog에 연결되지 않았다 |
| `ops-kafka.dev.yml` | 제거됨 | 옛 dev VM Kafka up·prepare·status·down | [kafka-cd.dev-v2.yml](../../.github/workflows/kafka-cd.dev-v2.yml)(적용만, status·down 없음) |
| `ops-monitor.dev.yml` | 제거됨 | 옛 dev VM Prometheus·Grafana·Loki | 없음 |
| `ops-redeploy.dev.yml` | 제거됨 | 꺼진 V1 배포 잡 재실행 | [app-cd.dev-v2.yml](../../.github/workflows/app-cd.dev-v2.yml)의 `force_redeploy`(서버 4종 함께) |
| `ops-stack.dev.yml` | 제거됨 | V1 워크플로 이름으로 배포 흐름 요약, 옛 dev VM 런타임 상태 | 없음 |
| `ops-deployment-badges.yml` | 제거됨 | V1 워크플로 6개 완료 때 배포 배지 게시 | 없음. V2 배지는 `cd-auto.dev-v2`와 운영 V2 CD의 `record` 잡이 직접 게시한다 |

### 2-3 GitHub에 등록됐지만 파일이 없는 워크플로

2026-12-24 GitHub 워크플로 목록 조회 기준이다. main에는 아래 파일이 없다.

- `codex-review.yml`: PR #80(07-01, 머지 안 됨)에서 등록됐다. 리뷰 봇은 2026-12-07 머지 조건에서 뺐다.
- `generate-api-docs.yml`: 05-16~05-26 `feat/mvp-core` 브랜치에서 돌았다. 표시 이름이 `api-dog-generate.yml`과 같다.
- `link-handoff-ci.yml`: PR #736(09-11, 머지 안 됨)에서 등록됐다. `link/` 폴더는 없다.
- `claude-review.yml`(Claude PR Review): 2026-12-07 리뷰 봇을 없애며 파일을 지웠다.
- `oci-ci.dev-v2.yml`(OCI Image CI (dev)-v2): 열린 PR #1686에서 등록됐다. main에는 없다.

## 3. 환경

| 항목 | 운영 iwinv (현행) | 운영 V2 (AWS · 현재 미사용) | dev V2 (GCP · Auto CD 비활성) | 옛 것 |
| --- | --- | --- | --- | --- |
| 호스트 | iwinv 서울(x86-64) `app`(서버 4종·nginx) · `data`(PostgreSQL·Kafka·Redis·백오피스) | AWS ap-northeast-2 EC2 4대(`catus-prod-V2`·`catus-kafka-prod-V2`·`catus-redis-prod-V2`·`catus-backoffice-prod-V2`, 워크플로 7종 `disabled_manually`) | GCP VM `catus-dev-v2-app`·`catus-dev-v2-data`·`catus-dev-v2-redis`(`cd-auto.dev-v2` `disabled_manually`) | 삭제됨: 옛 dev VM `gromo-dev-app`·디스크·러너, 운영 V1 `catus-prod`·구 백오피스, Gromo 1.x 운영 서버 |
| DB | `data` 호스트 PostgreSQL | RDS `catus-prod-db`(보존), `catus-prod-db-v2`(미사용) | data VM PostgreSQL 컨테이너 | |
| 공개 주소 | `catus-api-v2.oneorthree.world`, `backoffice-v2.oneorthree.world` | (iwinv로 전환, AWS 워크플로 비활성) | `oneorthree-v2.dev.mooo.com` | `oneorthree.dev.mooo.com`(삭제한 옛 dev VM 주소) |
| 시크릿 | GitHub 환경 `catus-production-iwinv`(`IWINV_HOSTS_JSON`, `CATUS_PROD_ENV_JSON`, `CATUS_PROD_DB_JSON`, `CATUS_PROD_ORIGIN_CERT_JSON`, `CATUS_BACKOFFICE_ENV_JSON`, `DISCORD_AD_WEBHOOK_URL`, `R2_*`, `TS_OAUTH_*`, `IWINV_DEPLOY_SSH_KEY`) | `catus/prod/cicd-V2`, `catus/prod/env`, `catus/prod/database-V2` | `catus/dev/env-v2`, `catus/dev/cicd-v2` | `gromo/dev/env`(옛 dev VM), `catus/prod/cicd`·`catus/prod/database`(운영 V1) |
| 이미지 | Cloudflare R2 `cattus-releases` 2슬롯(`images/<a\|b>/<service>.tar.gz`, `linux/amd64`, SHA-256 검증) | ECR `catus-prod/<서비스>-v2`(arm64) | GAR `asia-northeast3-docker.pkg.dev/...` | |
| 산출물 | R2 `manifests/<a\|b>/release-iwinv.json` | `s3://catus-prod-deploy-artifacts-808715036056-v2` | `gs://catus-dev-v2-deploy-263851348176` | |
| 인증 | `catus-production-iwinv` 승인(소유자 `joejaeyoung`, `main`·`release`) + Tailscale OAuth(`tag:ci`) SSH + R2 키 | AWS OIDC 역할 `catus-prod-publish-V2`·`catus-prod-deploy-V2`·`catus-backoffice-release-V2` | GCP WIF, AWS OIDC | |
| 성공 기록 | R2 `deployments/app/current-iwinv.json` + 실서버 컨테이너·이미지 상태(`r2-ci` 성공 ≠ 배포 성공, `deployment-status` 브랜치에는 기록하지 않음) | S3 `deployments/<역할>/current-V2.json`, `deployment-status` 브랜치 `prod-V2/<역할>.json`·`app-proof.json` | 호스트 저널 `/opt/catus-dev-v2/app/deployment-journal.json`, GCS `deployments/<역할>/current.json`, `deployment-status` `state.json`·`dev.json` | `deployment-status` 브랜치 `prod.json` |

주의:
- 현행 운영 iwinv는 `deployment-status` 브랜치를 갱신하지 않으므로, `where_is.py`·백오피스 「출시 현황」·`app-server-gate.py`의 `prod-V2/*` 기록으로 iwinv 반영 여부를 판단하면 안 된다.
- Android CI·CD는 AWS OIDC·Secrets Manager를 제거하고 GitHub 변수(`POSTHOG_PROJECT_TOKEN`·`POSTHOG_REGION`)와 `play-internal` 환경 시크릿(`ANDROID_UPLOAD_*`, `PLAY_SERVICE_ACCOUNT_JSON`)을 사용한다.

## 4. 버전 축

현재 값은 적지 않는다. 읽는 곳에서 확인한다.

| 축 | 읽는 곳 | 누가·언제 올리나 |
| --- | --- | --- |
| 앱 버전(iOS) | git 태그 `app-<버전>-ios-<빌드>`. 하한은 `app/app-dev/ios/Cattus.xcodeproj/project.pbxproj`의 `MARKETING_VERSION`(`ios/Cattus/Info.plist`·`iosStoreVersionConfig.js`와 같은 값) | 운영 `testflight.sh`(fastlane `beta`)가 업로드 때 그 태그 중 최대의 patch + 1로 정하고(하한보다 낮으면 하한) 업로드 뒤 태그를 단다(`.github/ci/app-version.py`, GROMO-2731). minor·major는 하한을 사람이 PR로 올린다 |
| 앱 버전(Android) | git 태그 `app-<버전>-android-<versionCode>`. 하한은 `app/app-dev/android/app/build.gradle`의 `versionName` | `app-android-ci`가 그 태그 중 최대의 patch + 1로 정하고(하한보다 낮으면 하한) Android CD가 Play internal 게시 뒤 태그를 단다. minor·major는 하한을 사람이 PR로 올린다. `app.config.js`의 `version`은 쓰지 않는다 |
| 빌드 번호(iOS) | TestFlight. pbxproj `CURRENT_PROJECT_VERSION`은 하한이다 | fastlane이 업로드 때 정한다. max(그 마케팅 버전의 TestFlight 최대, pbxproj 값) + 1이고 커밋하지 않는다(`ios/fastlane/Fastfile`) |
| 빌드 번호(Android `versionCode`) | Play 콘솔. `build.gradle` 값은 하한이다 | `app-android-ci`가 max(`ANDROID_VERSION_CODE_BASE`, `build.gradle`) + 실행 번호로 정한다(`.github/ci/android-artifact.py`). 로컬 업로드는 사람이 정한다 |
| runtimeVersion | `app/app-dev/app.config.js`(플랫폼별), `ios/Cattus/Supporting/Expo.plist`, `android/app/src/main/res/values/strings.xml` | 네이티브가 바뀔 때 사람이 |
| OTA 업데이트 id | 요청 헤더 `X-App-Update-Id`(`app/app-dev/src/services/api/client.ts`) | `app/app-dev/scripts/ota-update.sh`를 실행할 때마다 |
| iwinv 릴리스 버전 | R2 `manifests/<a\|b>/release-iwinv.json`의 `version`·`revision`·`slot` | 사람이 `r2-ci.iwinv.yml` 수동 실행 시 지정(예: `catus-iwinv-v1.0.0`). `r2-cd.iwinv.yml` 정상 배포는 동일 SHA·슬롯만 허용 |
| 서버 태그(AWS V2) | git 태그 `catus-v*-V2`. 기존 기록은 `deployment-status` 브랜치 `prod-V2/app.json` | 현재 `prod-ci-V2`는 `disabled_manually`. 재활성화 시 release 발행마다 `-V2` 태그 최대의 patch + 1 |
| 서버 태그(V1) | git 태그 `catus-v*`(`-V2` 없음), `.github/scripts/catus-version.py` | 꺼짐 |
| Kafka·Redis·백오피스 태그 | git 태그 `kafka-v*-V2`·`redis-v*-V2`·`backoffice-v*-V2` | AWS V2 발행은 현재 비활성(`disabled_manually`). 재활성화하면 각 CI 발행마다 patch를 1 올린다. 현행 iwinv 백오피스는 R2에 수동 발행한 버전을 쓴다. |
| Infra revision | 레포 변수 `CATUS_PROD_INFRA_REVISION_V2` | 사람이 |
| dev 이미지 태그 | GAR 태그 `dev-v2-<sha>-<run_id>-<attempt>` | dev CI 실행마다 |
| 앱 git 태그 | 2.x는 `app-<버전>-<android\|ios>-<빌드>`(메시지 `server: <운영 서버 태그>`). 1.x는 `app-1.0.0-*`·`app-1.1.0-*` | Android CD의 「앱 버전 태그」 잡, iOS는 fastlane `beta`가 게시 뒤 단다. 위 앱 버전 행이 이 태그를 읽는다 |
| GitHub Releases | 없다(2026-11-02 조회) | |
| Jira fixVersion | Jira | 사람이. 2.0.0까지만 있다(2026-11-02 조회) |
| API 경로 | `app/app-dev/src/services/api/client.ts` | 버전을 붙이지 않는다. `/api/v1`은 1.x 표면이고 기기 푸시 토큰만 예외다 |
| Flyway | data-api `db/v0`(현행)·`db/migration`(동결), notification·realtime `db/migration` | 새 파일을 더한다. 적용된 파일은 고치지 않는다 |
| 강제 업데이트 최소 버전 | `GET /auth/sessions/app-requirements`, data-api `db/v0/V9__developer_notice_min_versions.sql`(개발자 공지의 최소 버전 열) | 백오피스의 개발자 공지로 |

숫자 크기로 최신을 판단하지 않는다. V1 태그 `catus-v2.1.0`~`catus-v3.0.0`은 V2 태그보다 숫자가 크지만 옛 것이다. data-api `db/v0`의 `V9`는 동결된 `db/migration`의 `V138`보다 새것이다.

## 5. 모니터링 이름

Datadog us5, 2026-11-02 최근 24시간 로그 기준이다.

| 가리키는 것 | Datadog service | host | env |
| --- | --- | --- | --- |
| 운영 V2 서버 4종 | `data-api`, `business-api`, `realtime`, `notification` | `catus-prod-V2` | `prod` |
| 운영 V2 nginx | `nginx` | `catus-prod-V2`, `catus-backoffice-prod-V2` | `prod` |
| 운영 V2 Kafka | `catus-kafka-prod-V2`(서비스 이름 = 호스트 이름) | `catus-kafka-prod-V2` | `prod` |
| 운영 V2 백오피스 | `catus-backoffice-prod-v2`(소문자 v) | `catus-backoffice-prod-V2` | `prod` |
| Datadog Agent | `agent` | 운영 V2 호스트 4대 | `prod` |
| 옛 dev VM | `data-api`, `business-api`, `realtime`, `gromo-kafka-dev`, `gromo-db-dev`, `gromo-redis-dev` | `gromo-dev` | `dev` |
| Gromo 1.x 운영 | `gromo-back-prod`, `gromo-nginx-prod` | `gromo-prod` | `prod` |
| 모바일 앱 RUM | `cattus-app` | | `prod`·`dev` |

- dev V2는 Datadog에 보고하지 않는다. `env:dev`로 보면 옛 dev VM이다.
- 대시보드 `z2h-qq5-8vk`(CATUS · PROD 통합 관측)는 V1 서비스 이름을 써서 V2 일부를 못 본다(2026-11-02 조회).
- 링크 목록의 정본은 [backoffice/src/monitoringLinkList.ts](../../backoffice/src/monitoringLinkList.ts)다. Datadog 대시보드·모니터, PostHog, 옛 dev Grafana 터널, 상태 주소, 클라우드 콘솔이 있다. 모바일 앱 오류는 PostHog 대시보드 `2234116`과 Sentry로 본다.
