# prod V2 파이프라인 (AWS V2 기록 · 현행 운영은 iwinv R2)

> **2026-12-24 현행 상태**: 운영 환경은 **iwinv 서울(x86-64) + Cloudflare R2 + Tailscale 사설망**으로 전환됐으며, 아래 AWS EC2 4대 기반 운영 V2 워크플로 7종(`prod-ci-V2.yml`·`prod-cd-V2.yml`·`kafka-ci.prod-V2.yml`·`kafka-cd.prod-V2.yml`·`redis-ci.prod-V2.yml`·`redis-cd.prod-V2.yml`·`backoffice-cd.prod-V2.yml`)은 오배포 방지를 위해 GitHub에서 수동 비활성(`disabled_manually`) 상태다.
>
> - **현행 운영 발행/배포**: [r2-ci.iwinv.yml](../../.github/workflows/r2-ci.iwinv.yml) → [r2-cd.iwinv.yml](../../.github/workflows/r2-cd.iwinv.yml). `main` 또는 `release`에서 수동 실행하며, 정상 배포는 **선택한 CI 실행과 CD 실행의 커밋 SHA와 슬롯(`a`/`b`)이 일치**해야 하고(`main`과 `release` 자체가 같은 SHA일 필요는 없다) GitHub 환경 `catus-production-iwinv` 소유자 승인이 필요하다. **R2 CI 성공은 발행 완료일 뿐 배포 성공이 아니므로**, 실제 반영은 CD 결과·R2 `deployments/app/current-iwinv.json`·실서버 이미지로 확인한다. `role=app`(API 서버 4종)과 `role=backoffice`(기존 Compose 설정을 유지한 백오피스 단독 교체)를 분리하며, `role=data`는 PostgreSQL·Kafka·Redis 재구성이 필요할 때만 선택한다. 전체 흐름은 [파이프라인 지도](pipeline-map.md)와 [daily-rewards-commerce.md 「iwinv 운영 반영」](daily-rewards-commerce.md#iwinv-운영-반영)을 따른다.
> - **기존 `prod-V2`/dev 호환성 의존**: `.github/scripts/app-server-gate.py`, `smoke/contracts/release_check.py`, `backoffice/server/release-status.mjs`는 아직 `deployment-status`(`prod-V2/app.json`·`prod-V2/app-proof.json`), `prod-cd-V2.yml` 실행, dev smoke(`APP_COMPATIBILITY_RUN_ID`)를 참조한다. iwinv 배포는 `deployment-status`를 갱신하지 않으므로, 기존 보호를 우회하지 않는 한 현재 `main` Android CI는 검증용 AAB만 빌드·폐기해 Play internal 게시를 차단한다.

아래 본문은 AWS EC2 4대 운영 V2의 구성·규칙 기록과 여전히 참조되는 계약(`catus-plan.py` 지문, `app-server-gate.py`, DB 마이그레이션 주의사항)을 보존한다.

- DB 마이그레이션이 든 배포는 [DB 전환이 든 V2 배포](../prd/fishcat/server-separation/deployment.md#db-전환이-든-v2-배포)를 따른다.
- 관측 스택을 켜는 절차는 [서버 로그 관측 rollout](../architecture/server-log-observability/rollout.md)을 따른다.
- dev는 [dev V2 파이프라인](dev-v2-pipeline.md)을 본다.

구 운영 V1 워크플로 `prod-ci.yml`, `prod-cd.yml`은 제거했다. 백오피스용 `backoffice-cd.prod-V2.yml`도 AWS V2 전환 종료에 따라 현재 비활성(`disabled_manually`)이며, 현행 백오피스 배포는 `r2-cd.iwinv.yml`(`role=backoffice`)이다.

구 Gromo 1.x·Cattus·백오피스 서버는 2026-11-02 종료했다. 기존 네트워크·RDS `catus-prod-db`·서버 시크릿 원본은 운영 V2가 사용하므로 유지한다.

## 구성

| 호스트 | 인스턴스 | 디스크(gp3) | 실행 대상 |
| --- | --- | --- | --- |
| `catus-prod-V2` | m6g.large | 부팅 30 GiB | nginx, Data, Realtime, Business, Notification |
| `catus-kafka-prod-V2` | m6g.medium | 부팅 20 GiB + 데이터 30 GiB | Kafka 3.8.1 |
| `catus-redis-prod-V2` | m6g.medium | 부팅 20 GiB + 데이터 20 GiB | Redis 7.4.11 두 개 |
| `catus-backoffice-prod-V2` | t4g.small | 부팅 20 GiB + 데이터 10 GiB | 백오피스 |
| RDS `catus-prod-db` | db.t4g.small | 20 GiB | 운영 V1 종료 후에도 V2가 사용하는 기존 DB |
| RDS `catus-prod-db-v2` | db.t4g.small | 20 GiB, 최대 50 GiB | 전용 DB로 만들어 뒀지만 아직 쓰지 않음 |

공개 주소는 `catus-api-v2.oneorthree.world`, `backoffice-v2.oneorthree.world`다. `backoffice.oneorthree.world`는 Cloudflare의 프록시 켠 `AAAA 100::`와 Redirect Rule로 V2 백오피스 주소에 302 이동한다. 더미 AAAA가 서버에 직접 라우팅하는 것은 아니다. V2 DNS·nginx·로그인 Origin은 유지한다.

### 파일 소유권

| 대상 | 위치 |
| --- | --- |
| AWS 자원, SSM 문서, 서버·백오피스 Compose, env 계약 | Infra `prod/catus-v2/` |
| Kafka·Redis Compose와 설정 | phone `server/scripts/v2/prod/` |
| 발행·배포 스크립트 | phone `.github/scripts/v2/prod/catus-runtime-V2.py` |
| 서버 변경 판정 | phone `.github/scripts/catus-plan.py` |

시크릿 표, 인증서 발급, Grafana 수동 설정은 Infra `prod/catus-v2/README-V2.md`를 따른다. 시크릿은 Infra가 소유한다.

서버 env는 배포할 때 시크릿에서 만든다. 값을 바꿔도 실행 중 컨테이너는 그대로이고, 다음 서버 배포 때 반영된다. Redis 비밀번호를 바꾸면 Redis CD를 서버보다 먼저 실행한다.

## 단위별 파이프라인

| 단위 | CI | CD | 태그 |
| --- | --- | --- | --- |
| 서버 4종 | `prod-ci-V2.yml` | `prod-cd-V2.yml` | `catus-vX.Y.Z-V2` |
| Kafka | `kafka-ci.prod-V2.yml` | `kafka-cd.prod-V2.yml` | `kafka-vX.Y.Z-V2` |
| Redis | `redis-ci.prod-V2.yml` | `redis-cd.prod-V2.yml` | `redis-vX.Y.Z-V2` |

공통 흐름은 다음과 같다.

```mermaid
flowchart LR
    subgraph CI["CI · 검사와 발행"]
        direction LR
        C1["main·release 대상 PR<br/>검사만"] --> C2["main → release<br/>merge commit 승격"]
        C2 --> C3["release push 또는 수동 실행<br/>단위별 발행"]
        C3 --> C4["S3 불변 산출물<br/>Git 태그"]
    end
    subgraph CD["CD · 수동 적용"]
        direction LR
        D1["release에서 실행<br/>version 입력"] --> D2["환경 catus-production-V2<br/>승인 1회(2026-11-02 적용)"]
        D2 --> D3["태그·릴리스 일치 확인<br/>SSM 전송"]
        D3 --> D4{"호스트 검증 통과?"}
        D4 -->|예| D5["current-V2.json 기록<br/>배지·PR 댓글"]
        D4 -->|아니오| D6["실패 기록<br/>성공 상태 유지"]
    end
    C4 --> D1
```

- 발행과 배포는 분리돼 있다. release 머지는 산출물만 만들고 운영을 바꾸지 않는다.
- 배포는 항상 수동 CD다. 환경 `catus-production-V2`는 2026-11-02부터(GROMO-2695) 승인자 3명 중 1명의 승인을 받은 뒤 배포한다(본인 승인 허용). 승인자는 GitHub 환경 설정이 정본이다.
- 승인 대기 중인 실행도 끝나지 않은 실행이다. 그 실행이 release의 최근 `prod-cd-V2` 실행이면 앱 출시 게이트가 막는다(아래 「모바일 앱 출시 순서」의 한계). 실행을 승인 대기로 오래 두지 않는다.
- CD는 `release` 브랜치에서만 돈다. 단위마다 concurrency 그룹이 달라 서버와 Kafka 배포가 서로를 막지 않는다. 동시 실행은 피한다.
- 승격 PR의 검사 범위는 [PR 대상에 따른 서버 CI 정책](pr-ci-policy.md)을 따른다.

### 처음 구성할 때의 순서

Redis → Kafka → 서버 순서로 배포한다. 서버 배포는 V2 DB 시크릿이 없을 때만 전용 RDS를 준비한다. 지금은 공유 DB용 시크릿이 있어 이 단계가 돌지 않는다.

Redis CD는 먼저 서버 호스트에서 비밀번호를 파생 Redis 시크릿으로 옮긴 뒤 Redis 호스트에 적용한다. 서버 배포는 원본과 파생 자격이 다르면 Redis 선행 배포를 요구한다.

## 서버

### 빌드 대상

PR에서는 base와 head의 변경으로 검사 대상을 고른다. release 발행에서는 마지막 운영 성공 상태 `deployments/app/current-V2.json`의 서비스별 지문과 비교한다. 마지막 커밋 하나와 비교하면 여러 PR의 누적 변경을 놓치기 때문이다.

| 변경 | 빌드 대상 |
| --- | --- |
| `server/business-api/**` | Business |
| `server/notification/**` | Notification |
| `server/data-api/**` 또는 `server/realtime/**` | Data + Realtime |
| `catus-plan.py`의 `SHARED` 경로(`ci-jar`, `be-gradle.yml`, `.dockerignore`, `server/gradle*` 등) | 네 서비스 |
| Markdown, `/docs/` 아래 일반 문서 | 없음. Data의 DB 전환 도구는 예외 |
| Kafka·Redis | 없음. 각자의 CI가 담당 |
| 백오피스 | 없음. 서버 빌드와 별개로 `backoffice-cd.prod-V2.yml`이 발행한다 |

새 공통 모듈을 추가하면 `SHARED`도 갱신한다.

이미지는 `linux/arm64`로 빌드해 ECR `catus-prod/<service>-v2`(Infra `prod/catus-v2/storage-V2.tf` 기준)에 digest로 올린다. 릴리스에는 재사용 이미지까지 네 서비스 digest 조합을 기록한다. `prod-ci-V2.yml`은 `CATUS_PROD_INFRA_REVISION_V2`로 Infra 커밋을 고정한다.

### 버전

`publish`는 `-V2`로 끝나는 기존 태그와 S3 `versions/` 기록 중 가장 큰 버전의 patch를 1 올린다. 숫자가 더 큰 V1 태그(`catus-v2.1.0`~`catus-v3.0.0`)가 따로 있지만 세지 않는다. 서버 기본 시작값은 `catus-v2.0.0-V2`, 나머지는 `v1.0.0-V2`다.

`release:major·minor·patch` 라벨은 V2 스크립트가 읽지 않는다. 지금 V2에서는 patch만 오른다. 스크립트에 버전 지정 인자가 있지만 워크플로가 넘기지 않는다.

### 배포

`prod-cd-V2.yml`의 입력은 세 개다.

| 입력 | 뜻 |
| --- | --- |
| `version` | 배포할 `catus-vX.Y.Z-V2` 태그. 필수 |
| `rollback` | 이전 태그로 명시적 복구 |
| `allow_migration` | DB 마이그레이션이 든 릴리스 승인. `rollback`과 함께 쓸 수 없고 서버 배포에서만 유효 |

서버 CD는 서비스를 고르지 못한다. Infra `deploy-V2.py`가 네 서비스를 모두 `up -d --no-deps`로 넘기고, Compose가 이미지·env·라벨이 바뀐 서비스만 재생성한다. Infra 버전 고정값만 바뀌고 서버 설정이 같으면 Realtime·Business·Notification은 재시작하지 않는다. Data는 고정값을 `OBS_INFRA_REVISION`으로 받아 백오피스에 보여 주므로, 고정값이 바뀐 릴리스를 배포하면 재생성된다.

마이그레이션 지문이 직전 성공과 다르면 기본으로 멈춘다. 절차는 [DB 전환이 든 V2 배포](../prd/fishcat/server-separation/deployment.md#db-전환이-든-v2-배포)를 따른다.

### 모바일 앱 출시 순서: 서버 먼저 (GROMO-2684)

앱이 서버보다 먼저 나가면 새 API가 운영에서 404가 된다(`POST /islands/{id}/intro-arrivals` 100건 실패). 순서는 항상 서버 운영 배포(현행 iwinv `r2-ci.iwinv.yml` → `r2-cd.iwinv.yml` `role=app`) 다음 앱이다.

- **현재 구현의 `prod-V2`/dev 의존(2026-12-24 기준)**: `.github/scripts/app-server-gate.py`와 `smoke/contracts/release_check.py`는 아직 `deployment-status`의 `prod-V2/app.json`·`prod-V2/app-proof.json`, `release`의 최신 `prod-cd-V2.yml` 실행, dev smoke(`APP_COMPATIBILITY_RUN_ID`)를 참조한다. AWS `prod-cd-V2.yml`과 dev `cd-auto.dev-v2.yml`이 비활성이고 iwinv 배포는 `deployment-status`를 갱신하지 않으므로, 현재 `main` Android CI는 검증용 AAB만 빌드·폐기해 Play internal 게시를 차단한다([Android CI와 Play 내부 테스트 CD](../conventions/android-ci-cd.md)). 기존 게이트를 우회하거나 무력화하지 않는다.
- 게이트: `.github/scripts/app-server-gate.py`. CD `record` 단계가 성공 배포마다 공개 브랜치 `deployment-status`의 `prod-V2/app.json`에 기록하는 배포 태그(`message`, `catus-vX.Y.Z-V2`)를 GitHub contents API로 읽고(raw CDN은 최대 5분 늦다), `git fetch origin refs/tags/<태그>`로 받아 커밋으로 푼 뒤 `git diff --no-renames <운영커밋>...HEAD`로 현재 HEAD와 비교해, `server/(business-api|data-api|realtime|notification)/src/main/` 아래 파일이 있으면 exit 1로 막는다. 조회·git 실패도 판정 불가로 막는다(fail closed).
- 호출: `app/app-dev/scripts/ota-update.sh`(미커밋 검사 직후), `app/app-dev/ios/testflight.sh`(운영 분기만, `--dev` 제외), `app/app-dev/android/app/build.gradle`(운영 청중의 release 산출 작업).
- 예외: 서버 변경이 앱과 무관하다고 직접 확인했으면 `ALLOW_SERVER_GAP="사유"`를 설정하고 실행한다. 공백만 있는 값은 무시한다.
- 한계: 기준은 `deployment-status` 기록이다. 이전 태그 배포·롤백도 기록된 태그를 따르므로 맞게 판정한다. `record` 작업이 실패하면 기록이 롤백 전 값으로 남을 수 있어, 게이트와 출시 현황은 release 의 최근 `prod-cd-V2.yml` 실행(`runs?branch=release`)이 끝났고 성공일 때만 기록을 믿는다. 실패·취소·진행 중이거나 조회가 안 되면 판정 불가로 막는다. 기록·태그 조회가 실패하면 판정 불가로 막는다.
- 잡지 못하는 것: `server/*/src/main/` 밖의 의존성이다. Infra 구성과 시크릿 변경(예: 초대 링크의 nginx 랜딩과 `LINK_BASE_URL`)은 게이트와 출시 현황 어디에도 나타나지 않으므로 앱 PR의 출시 순서를 따로 확인한다. 태그가 main에 없는 release 전용 커밋을 가리키면 그 커밋의 서버 변경도 비교에서 빠진다.
- 출시 현황의 결과는 10분 캐시라 일시 장애의 「판정 불가」나 main 머지 직후의 낡은 「앱 출시 가능」이 잠시 남을 수 있다. 화면의 기준 시각으로 확인하고, 실제 차단은 캐시를 쓰지 않는 게이트가 맡는다.
- 정규식은 `backoffice/server/release-status.mjs`의 `SERVER_RUNTIME`과 같이 고친다. 테스트는 `test_app_server_gate.py`(`backoffice-ci.yml`에서 실행).

### 배포 후 확인

CI는 코드와 빌드를 검사하지만 운영의 자격 증명, 네트워크, DB 연결, nginx 라우팅은 보증하지 않는다. 그래서 CD가 실제 요청 경로까지 확인한 뒤 성공으로 기록한다.

서버 최소 점검은 공개 HTTPS와 60초 진단 토큰의 WSS/STOMP CONNECT·DISCONNECT, 무인증 CONNECT 거부다. 고객 DB 행을 만들거나 메시지를 발행하지 않는다. 사용자 생성, 집중 시작, 채팅 발송 같은 쓰기는 CD에서 돌리지 않는다.

## Kafka·Redis

- PR과 release push에서 단위 테스트와 `plan`을 돌린다. 이미지를 빌드하지 않고 구성 산출물만 발행한다.
- 지문은 `server/scripts/v2/prod/`에서 역할 이름이 든 `*-V2.*` 파일로 만든다.
- `CATUS_PROD_INFRA_REVISION_V2`가 바뀌어도 이 두 단위는 자동으로 다시 배포되지 않는다. 필요하면 CD를 수동 실행한다.
- 공식 이미지 버전을 바꾸는 복구나 Kafka 다운그레이드는 별도 호환 계획이 필요하다.

## 백오피스

- **현행 iwinv 배포 (2026-12-24 기준)**: AWS `backoffice-cd.prod-V2.yml`은 `disabled_manually`로 꺼져 있으며, 현행 운영 백오피스는 `r2-ci.iwinv.yml` 발행 뒤 같은 커밋 SHA(`main` 또는 `release`)·슬롯으로 `r2-cd.iwinv.yml`(`role=backoffice`, `catus-production-iwinv` 소유자 승인)을 수동 실행해 배포한다. `role=backoffice`는 `data` 호스트의 PostgreSQL·Kafka·Redis를 재시작하지 않고 백오피스 컨테이너만 교체한다(`role=data`는 데이터 기반 서비스 재구성이 필요할 때만 선택).
- 기존 AWS V2 경로(GROMO-2666, 현재 `disabled_manually`): `backoffice/**`(Markdown 제외)를 main에 머지 → `backoffice-cd.prod-V2.yml`이 테스트·빌드 → 환경 `backoffice-production` 승인 1회 → `backoffice-vX.Y.Z-V2`(patch +1) 발행 → SSM으로 `catus-backoffice-prod-V2`에 배포 → 관련 PR 댓글·배지 기록. 워크플로 파일의 `main` push 트리거가 남아 있어 재활성화 시 자동 시작된다.
- 수동 실행: 입력을 비우면 현재 main을 발행·배포한다. `version`에 기존 태그를 넣으면 발행 없이 그 태그를 배포한다. 발행 뒤 배포만 실패한 태그는 그대로 다시 넣는다. 현재 운영보다 이전 태그로 되돌릴 때만 `rollback`을 켠다. `rollback`은 `version`과 함께만 쓴다. 수동 실행은 main에서 한다. 다른 ref에서는 job이 조용히 건너뛰어진다.
- 입력이 비어 있으면 코드가 그대로여도 새 patch 태그를 발행한다. 이미지는 직전 것을 다시 쓴다.
- 승인을 기다리는 실행이 동시 실행 그룹을 잡는다. 승인을 미루면 뒤의 머지가 대기열에 쌓인다(대기는 최신 1건만 남는다). 배포하지 않을 실행은 취소한다.
- `release` 허용은 이력 확인용이다. `backoffice-v1.0.4-V2`까지의 태그는 release merge 커밋에서 발행돼 main 이력에 없다. 그래서 롤백할 때는 그 커밋이 release 조상인지 확인하고, 새 발행의 순서 검사(직전 태그가 새 커밋의 조상인지)에서는 이 태그들을 뺀다. main에서 발행한 태그끼리는 순서를 지킨다. 실행 ref는 environment가 main으로 제한한다.
- 선행 조건: Infra가 AWS 역할 `catus-backoffice-release-V2`(신뢰 대상 `repo:OneOrThree/phone:environment:backoffice-production`)를 먼저 적용해야 한다.
- 백오피스가 서버 변경보다 먼저 운영에 나갈 수 있다(서버는 release 경유). 의존 계약이 없어 백오피스가 시작을 거부하면 SSM 배포가 실패하고, 호스트가 직전 버전으로 되돌린다.
- PR 검사는 `backoffice-ci.yml`이다.
- 「출시 현황」 화면(`/api/system/release-status`): `deployment-status`에 기록된 운영 서버 배포 태그(`prod-V2/app.json`)의 커밋 기준으로(앱 게이트와 같은 기준) GitHub compare를 호출해 「서버 먼저 배포」·「앱 출시 가능」·「판정 불가」를 보이고, 서버·백오피스·Kafka·Redis의 배포 태그(`deployment-status` 기록)·커밋·마지막 성공 배포 실행의 KST 시각. 운영 백오피스(`BACKOFFICE_ENV=prod`)에서만 판정하고 dev에서는 조회하지 않는다. 표에는 서버·백오피스·Kafka·Redis의 배포 정보와 App Store·Play·DB 번호를 표로 보인다. 앱 게이트와 같은 판정이며 앱 출시 전에 눈으로 확인하는 용도다.
- 서버 배포는 백오피스 운영자 시크릿을 계속 읽는다.

## 복구

- 서버 적용이 실패하면 Infra `deploy-V2.py`가 직전 릴리스로 자동 복구를 시도한다. Kafka·Redis는 자동 복구하지 않는다.
- CD의 `rollback` 입력은 지정한 이전 태그로 복구한다. 첫 배포에는 복구할 V2 버전이 없다.
- 수동 `rollback`은 현재 성공 기록과 마이그레이션 지문이 다르면 거부된다. `allow_migration` 승인이 있어도 같다.
- 자동 복구는 `allow_migration` 배포가 실패해도 동작한다. 실패한 배포는 성공 기록을 바꾸지 않아 복구 대상과 지문이 같기 때문이다. 이미 적용된 스키마는 되돌리지 않으므로 이전 이미지가 새 스키마와 호환돼야 한다. 절차는 [DB 전환이 든 V2 배포](../prd/fishcat/server-separation/deployment.md#db-전환이-든-v2-배포)를 따른다.
- 실패나 부분 적용은 `failed_or_partial`로 남기고 성공 상태로 기록하지 않는다.
- SSM 응답이 유실되면 S3의 전송 의도를 조회해 재사용한다. 확인되지 않은 명령을 자동으로 다시 보내지 않는다.
- 배포는 성공했는데 기록 job만 실패했다면 운영을 재배포하지 말고 `record` job만 다시 실행한다.
- 스키마 복구는 [DB 전환이 든 V2 배포](../prd/fishcat/server-separation/deployment.md#db-전환이-든-v2-배포)의 복구 항목을 따른다.

## 사양 판단: Kafka를 m6g.medium으로 둔 이유

2026-10 설계 판단이다. 작업별 경로에 근거한 초기 사양이며, 축소한 서버에서 같은 부하를 통과했다는 뜻은 아니다. 근거는 `OneOrThree/documentation` `77610d9`의 시험 결과와 경로 설명이다.

| 부하 시험 작업 | Kafka 경유 여부 |
| --- | --- |
| 계정·도서관·홈 조회 | 아니다. HTTP·DB·캐시 경로다 |
| 채팅 | 아니다. DB 저장 후 Redis fanout이다 |
| 집중 상태·섬 사건 | REALTIME 기본은 HTTP다. 플래그를 켜면 `realtime-events`를 탄다 |
| 이동·presence | 아니다. Redis·Realtime 경로다 |
| 알림 사건·탈퇴 | 그렇다. `notification-events`와 Notification 소비 경로다 |

Kafka는 전체 서비스 RPS가 아니라 알림 사건률과 배치 피크로 크기를 정한다.

디스크는 7일 보관, RF=1, 이벤트 2 KiB를 가정한 원시 payload로 계산했다. 측정값이 아닌 민감도 계산이다.

| 평균 이벤트 | 7일 원시 payload | 데이터 30 GiB 판단 |
| --- | --- | --- |
| 1건/초 | 약 1.15 GiB | 여유 있음 |
| 10건/초 | 약 11.54 GiB | 초기 후보. 실제 증가량 확인 |
| 50건/초 | 약 57.68 GiB | 부족. 보관 기간·볼륨 재산정 |

사용률 60%를 재검토 기준으로 두면 평균 약 15.6건/초가 예산 18 GiB에 해당한다.

다음이 보이면 m6g.large 이상을 검토한다.

- REALTIME Kafka나 SCORE 스트림 활성화
- 지속 CPU 포화, consumer lag 증가, 발행 지연, 메모리 압박
- 복구·재처리 구간의 부족

서버 호스트와 Redis에는 이 축소 논리를 적용하지 않는다. 둘 다 채팅과 presence 부하를 직접 받는다.

## 설계안과 현재의 차이

EC2별 CI/CD 설계안과 비교했다.

| 항목 | 설계안 | 현재 |
| --- | --- | --- |
| 서버 EC2 | 8 GiB 메모리 유지 | m6g.large. 같다 |
| 서버 CD 대상 | `deploy_services`만 pull·교체 | 네 서비스를 넘기고 Compose가 변경분만 재생성 |
| DB 변경 | 호환 마이그레이션 적용 | 기본 중단, `allow_migration` 승인 시 통과 |
| 일부 서비스 실패 | 호환되는 이전 조합 복구 | 같다. 호환 여부는 사람이 승격 전에 검토한다 |

Infra `README-V2.md`가 Kafka·Redis 구성 위치로 적은 `runtime-V2/` 폴더는 이 저장소에 없다. 실제 위치는 `server/scripts/v2/prod/`다.

## 구 서버 정리 (2026-11-02)

구 dev·운영 서버 종료에 따라 아래 workflow 14개를 제거했다. 이름에 V2가 없는 공용
`be-gradle.yml`·`satellite-check.yml`과 release 계약 검사 `satellite-ci.prod.yml`은 계속 사용한다.

| 구분 | 제거한 파일 |
| --- | --- |
| 제거한 V1 구 dev CI | `data-api-ci.dev.yml`, `realtime-ci.dev.yml`, `satellite-ci.dev.yml` |
| 제거한 V1 구 dev CD·스모크 | `data-api-cd.dev.yml`, `satellite-cd.dev.yml`, `ops-smoke.dev.yml` |
| 제거한 V1 구 운영 CI/CD | `prod-ci.yml`, `prod-cd.yml` |
| 제거한 V1 구 dev 제어·상태 | `ops-datadog.dev.yml`, `ops-kafka.dev.yml`, `ops-monitor.dev.yml`, `ops-redeploy.dev.yml`, `ops-stack.dev.yml` |
| 제거한 V1 구 배지 감시 | `ops-deployment-badges.yml` |

`cd-auto.dev-v2.yml`이 호출하는 `deployment-badges.py`는 유지한다. `loadtest.yml`도 유지하지만,
현재 등록된 러너에는 `loadtest` 라벨이 없어 실행 전 별도 러너 준비가 필요하다.

- DNS `api`, `catus-api`, `focuscat-api`, `link`는 삭제했다. 구 주소의 API·초대 링크는 제공하지 않는다.
- 운영 V2 EC2 4대에서 Datadog Agent가 `healthy`이고 자체 health 검사가 PASS인 것을 확인했다.
  이 점검은 Datadog 웹 화면의 최신 로그·APM 수신까지 확인한 것은 아니다.
- 구 배포 S3 `catus-prod-deploy-artifacts-808715036056`는 객체·이전 버전과 버킷을 삭제했다.
- 구 로그 S3 `catus-prod-logs-808715036056`는 객체·이전 버전 5,187개가 삭제됐으며 빈 버킷은 유지한다.
- 구 백오피스 백업 S3 `catus-backoffice-prod-backups-808715036056`는 객체 7개와 버킷을 유지한다.
  V2 S3 3개는 별도이며 유지한다. 기존 S3 삭제 내역을 데이터 이전·복구 완료로 해석하지 않는다.
- Terraform `dev`, `prod/gromo`, `prod/catus`, `prod/backoffice`, `prod/catus-v2` 원격 state는
  refresh 전용 plan으로 최신화했다. 관리 대상 중 누락된 기존 자원이 없어 추가 import는 없었다.
  정리 전 IaC 브랜치를 apply하면 삭제된 자원이 다시 생성될 수 있다.
- 앱 dev 주소 전환은 별도 미완료 작업이다. Android CI·TestFlight·앱의 기존 dev 주소를 이 변경에서 바꾸지 않았다.
