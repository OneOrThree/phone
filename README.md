# Cattus

## 바로가기

| 구분 | 내용 |
| --- | --- |
| 프로젝트 | [제품과 시스템](#제품과-시스템) · [저장소 지도](#저장소-지도) · [문서 찾아가기](#문서-찾아가기) |
| 개발·운영 | [로컬에서 시작하기](#로컬에서-시작하기) · [변경에 참여하기](#변경에-참여하기) · [운영 배포](#운영-배포) |

[![서버 스모크 스냅샷](https://github.com/OneOrThree/phone/actions/workflows/ops-smoke.dev-v2.yml/badge.svg?branch=main)](https://github.com/OneOrThree/phone/actions/workflows/ops-smoke.dev-v2.yml)
[![dev 서버 배포](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FOneOrThree%2Fphone%2Fdeployment-status%2Fdev.json)](https://github.com/OneOrThree/phone/tree/deployment-status)
[![운영 V2 서버 태그](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FOneOrThree%2Fphone%2Fdeployment-status%2Fprod-V2%2Fapp.json)](https://github.com/OneOrThree/phone/actions/workflows/prod-cd-V2.yml)


위 배지는 기존 `deployment-status` 브랜치(현재 미사용인 dev V2·AWS 운영 V2) 기준 기록입니다. 현행 운영(iwinv R2 수동 CI/CD)은 `deployment-status`에 기록하지 않으므로 최신 운영 상태는 [r2-ci.iwinv.yml](.github/workflows/r2-ci.iwinv.yml)·[r2-cd.iwinv.yml](.github/workflows/r2-cd.iwinv.yml) 실행과 [파이프라인 지도](docs/engineering/pipeline-map.md)를 확인합니다.

고양이가 된 사용자들이 섬에서 함께 집중하고, 낚은 물고기로 섬을 키우는 앱입니다.
React Native(Expo) 앱, Spring Boot 서버 4종, 백오피스를 한 저장소에서 관리합니다.

| 바로 시작하기 | 문서 |
| --- | --- |
| 앱을 실행하고 싶어요 | [2.0 앱 시작하기](app/app-dev/README.md#로컬-실행) |
| 서버 스모크 결과·실행 방법을 알고 싶어요 | [전체 실행 흐름](smoke/README.md#전체-실행-흐름) · [로그인 재시도 차트](smoke/server/login-retry.md) |
| 서버 구성을 알고 싶어요 | [서버 전체 문서](server/README.md) |
| 기능 정책·설계를 찾고 싶어요 | [문서 인덱스](docs/README.md) |
| 제품 용어를 확인하고 싶어요 | [용어집](CONTEXT.md) |
| 시스템의 목표 구조를 보고 싶어요 | [서비스 아키텍처](docs/architecture/service-architecture.md) |
| 바꾼 경로가 어디까지 배포되는지 알고 싶어요 | [파이프라인 지도](docs/engineering/pipeline-map.md) |
| 개발 규칙을 확인하고 싶어요 | [Claude Code 규칙](CLAUDE.md) · [Codex·리뷰 규칙](AGENTS.md) |

## 제품과 시스템

앱의 HTTP 요청은 Business API가 받습니다. 섬·집중·물고기 같은 제품 데이터와 규칙은 Data API가 가지고, Business API가 내부 API로 부릅니다. Realtime은 채팅 저장과 웹소켓 기반 섬 이동·집중 관전·바다 방을 맡고, Notification은 알림 사건을 받아 발송 조건을 확인한 뒤 FCM 푸시를 요청합니다. 우체통의 친구 편지는 Data에, 섬 단체 채팅은 Realtime에 저장됩니다. 용어는 [용어집](CONTEXT.md)을 따릅니다.

```mermaid
flowchart LR
  app["Cattus 앱"] -->|"공개 HTTP API"| business["Business API"]
  app -->|"웹소켓 /ws/realtime"| realtime["Realtime"]
  business -->|"내부 HTTP"| data["Data API"]
  business --> notification["Notification"]
  business -->|"섬 채팅 내부 REST"| realtime
  realtime -->|"현재 멤버십 조회"| data
  data --> coreDb[("코어 PostgreSQL")]
  data -->|"집중 presence"| redis[("Shared Redis")]
  data -.->|"focus/rest outbox · 기본 HTTP"| realtime
  data -.->|"알림 outbox"| kafka["Kafka"]
  kafka --> notification
  realtime --> chatDb[("채팅 PostgreSQL")]
  realtime --> redis
  business --> bizRedis[("Business Redis · 폐기 sid")]
  notification --> notiDb[("알림 PostgreSQL")]
  notification --> fcm["FCM"]
  fcm --> app
```

데이터 소유권과 서비스별 실행 방법은 [서버 전체 문서](server/README.md)에서 확인합니다.

## 저장소 지도

| 경로 | 역할 | 상세 문서 |
| --- | --- | --- |
| `app/app-dev/` | **활성 2.0 앱** — React Native·Expo 앱과 iOS·Android 네이티브 프로젝트. 서버 API와 기기 로컬 저장을 함께 쓰고, 목업 데이터는 데모·검토 모드에서만 씁니다 | [2.0 앱 README](app/app-dev/README.md) |
| `server/` | Business·Data·Notification·Realtime와 실행·관측 도구 | [서버 README](server/README.md) |
| `backoffice/` | 운영진용 관리 웹 — 공지·운영진의 편지·고양이 잡지·정책·출시 현황 | [백오피스 README](backoffice/README.md) |
| `docs/` | 기능 정책·설계, 아키텍처, 팀 규약 | [문서 인덱스](docs/README.md) |
| `loadtest/` | k6 부하 테스트 하네스와 결과 해석 | [부하 테스트 README](loadtest/README.md) |
| `.github/workflows/` | 앱·서버·백오피스 CI/CD와 문서 생성 | [파이프라인 지도](docs/engineering/pipeline-map.md) |

## 로컬에서 시작하기

자주 쓰는 첫 실행 명령만 접어 두었습니다. 환경별 설정과 문제 해결은 각 상세 문서를 따릅니다.

<details>
<summary><strong>앱 실행 명령 보기</strong></summary>

```bash
cd app/app-dev
npm ci
npm start
```

플랫폼 실행과 검증 범위는 [2.0 앱 README](app/app-dev/README.md)를 참고합니다. Gromo 1.x 앱 코드는 이 저장소에서 삭제했고(GROMO-2906), 원본은 `OneOrThree/gromo` 저장소에 있습니다.

</details>

<details>
<summary><strong>Data API 실행 명령 보기</strong></summary>

```bash
docker compose -f server/scripts/docker-compose.local.yml up -d db redis
cd server/data-api
test -f src/main/resources/application-local.yml || cp src/main/resources/application-local.yml.example src/main/resources/application-local.yml
./gradlew bootRun --args='--spring.profiles.active=local'
```

이 명령은 내부 Data API만 실행합니다. 주소는 `http://localhost:8080`, Swagger UI는 `http://localhost:8080/swagger-ui/index.html`입니다. 앱의 공개 API는 Business가 받으므로 앱 연동에는 [Business API 실행 설정](server/business-api/README.md#빠른-검증)과 서비스 간 토큰이 추가로 필요합니다. 호스트에서 두 서비스를 함께 실행할 때는 포트를 구분합니다.

</details>

## 문서 찾아가기

| 알고 싶은 것 | 문서 |
| --- | --- |
| 서버 전체 연결·현재 상태 | [server/README.md](server/README.md) |
| Business API | [server/business-api/README.md](server/business-api/README.md) |
| Data API | [server/data-api/README.md](server/data-api/README.md) |
| Notification | [server/notification/README.md](server/notification/README.md) |
| Realtime | [server/realtime/README.md](server/realtime/README.md) |
| 백오피스 | [backoffice/README.md](backoffice/README.md) |
| 관측·배포 | [Observability](server/observability/README.md) · [Scripts](server/scripts/README.md) · [파이프라인 지도](docs/engineering/pipeline-map.md) |
| 2.0 앱 구조·실행·검증 | [app/app-dev/README.md](app/app-dev/README.md) |
| 목표 아키텍처·결정 장부 | [docs/architecture/README.md](docs/architecture/README.md) |
| 기능별 PRD·정책·설계 | [docs/README.md](docs/README.md) |
| 팀 규약 — Git·PR · 지라 티켓 · 백엔드 계층·오류·날짜 · CI | [docs/conventions/](docs/conventions/) |

## 변경에 참여하기

브랜치 이름과 커밋·PR 형식(담당자·라벨·머지 조건 포함)은 [docs/conventions/git-pr-conventions.md](docs/conventions/git-pr-conventions.md), 지라 티켓 양식은 [docs/conventions/jira-ticket-template.md](docs/conventions/jira-ticket-template.md), 리뷰 언어와 심각도 표기는 [AGENTS.md](AGENTS.md)를 따릅니다. 앱과 서버는 툴링을 공유하지 않으므로 변경한 서비스 디렉터리에서 해당 검증 명령을 실행합니다.

## 운영 배포

현행 운영(2026-12-24 기준)은 **iwinv 서울(x86-64) + Cloudflare R2 + Tailscale 사설망** 기반의 수동 CI/CD입니다. 경로별 전체 흐름과 활성 상태는 [파이프라인 지도](docs/engineering/pipeline-map.md), 이전 AWS 운영 V2 기록은 [prod V2 파이프라인](docs/engineering/prod-v2-pipeline.md)을 따릅니다.

- **현행 iwinv 수동 CI/CD**: `main` 또는 `release`에서 [r2-ci.iwinv.yml](.github/workflows/r2-ci.iwinv.yml)로 5서비스(`data-api`·`realtime`·`business-api`·`notification`·`backoffice`) `linux/amd64` 이미지를 R2 슬롯(`a`/`b`)에 수동 발행하고, **선택한 CI 실행과 같은 커밋 SHA·같은 슬롯**으로 [r2-cd.iwinv.yml](.github/workflows/r2-cd.iwinv.yml)을 수동 실행합니다(`main`과 `release` 자체가 같은 SHA일 필요는 없습니다). 두 단계 모두 GitHub 환경 `catus-production-iwinv` 소유자 승인이 필요합니다. **R2 CI 성공은 발행 완료일 뿐 배포 성공이 아니므로** 실제 반영은 CD 결과·R2 `deployments/app/current-iwinv.json`·실서버 이미지로 확인합니다. `role=app`(API 서버 4종)과 `role=backoffice`(기존 Compose 설정을 유지한 백오피스 단독 교체)를 분리하며, `role=data`는 PostgreSQL·Kafka·Redis까지 재구성할 때만 선택합니다.
- **미사용 AWS 운영 V2 · dev V2**: AWS 운영 V2 워크플로 7종(`prod-ci-V2.yml`·`prod-cd-V2.yml`·`kafka-ci.prod-V2.yml`·`kafka-cd.prod-V2.yml`·`redis-ci.prod-V2.yml`·`redis-cd.prod-V2.yml`·`backoffice-cd.prod-V2.yml`)과 dev 자동 배포(`cd-auto.dev-v2.yml`)는 현재 GitHub에서 수동 비활성(`disabled_manually`) 상태입니다.
- **모바일 앱 출시**: `app-android-ci.yml`은 기존 `prod-V2`/dev 호환성 게이트를 통과해야만 게시용 AAB를 만들며, 현재 `main`에서는 검증용 AAB만 빌드·폐기해 Play internal 게시를 차단합니다([Android CI와 Play 내부 테스트 CD](docs/conventions/android-ci-cd.md)). 스토어 심사와 일반 공개는 별도 수동·보류입니다.

아래 배지 표는 기존 AWS 운영 V2의 마지막 `deployment-status` 기록(현재 비활성)입니다.

| 단위 | 기존 AWS V2 CI (비활성) | 기존 AWS V2 CD (비활성) | 마지막 AWS V2 성공 태그 |
| --- | --- | --- | --- |
| 서버 4종 묶음 | `prod-ci-V2.yml` | `prod-cd-V2.yml` | ![서버 4종 V2](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/OneOrThree/phone/deployment-status/prod-V2/app.json) |
| Data | `prod-ci-V2.yml` | `prod-cd-V2.yml` | ![Data V2](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/OneOrThree/phone/deployment-status/prod-V2/data-api.json) |
| Business | 〃 | 〃 | ![Business V2](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/OneOrThree/phone/deployment-status/prod-V2/business-api.json) |
| Realtime | 〃 | 〃 | ![Realtime V2](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/OneOrThree/phone/deployment-status/prod-V2/realtime.json) |
| Notification | 〃 | 〃 | ![Notification V2](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/OneOrThree/phone/deployment-status/prod-V2/notification.json) |
| Kafka | `kafka-ci.prod-V2.yml` | `kafka-cd.prod-V2.yml` | ![Kafka V2](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/OneOrThree/phone/deployment-status/prod-V2/kafka.json) |
| Redis | `redis-ci.prod-V2.yml` | `redis-cd.prod-V2.yml` | ![Redis V2](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/OneOrThree/phone/deployment-status/prod-V2/redis.json) |
| 백오피스 | `backoffice-ci.yml`(PR, 활성) | `backoffice-cd.prod-V2.yml` | ![백오피스 V2](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/OneOrThree/phone/deployment-status/prod-V2/backoffice.json) |

배지는 과거 AWS 운영 V2의 마지막 성공 태그이며 실시간 가용성 감시나 현행 iwinv 배포 기록이 아닙니다.
