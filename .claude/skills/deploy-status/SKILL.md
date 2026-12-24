---
name: deploy-status
description: PR 이나 커밋이 어디까지 배포됐는지 물을 때 쓴다. 현행 iwinv R2 수동 실행 이력과 기존 deployment-status(미사용 dev·AWS V2) 기록을 구분해 확인한다.
---

# deploy-status — 이 변경은 어디까지 갔나

경로별 흐름의 정본은 [파이프라인 지도](../../../docs/engineering/pipeline-map.md)다.

**중요 구분 (2026-12-24 기준)**:
- 현행 운영은 **iwinv R2 수동 CI/CD**(`r2-ci.iwinv.yml`·`r2-cd.iwinv.yml`)이며 `deployment-status` 브랜치에 기록하지 않는다.
- 기존 **AWS 운영 V2 워크플로 7종**과 **dev Auto CD(`cd-auto.dev-v2.yml`)** 는 현재 수동 비활성(`disabled_manually`, 미사용)이다.
- 옵션 없이 실행한 `where_is.py` 는 기존 `deployment-status` 브랜치(`state.json`, `prod-V2/*.json`)를 읽는다. 이 기록은 앱 출시 게이트(`app-server-gate.py`)가 아직 참조하는 기준이므로 게이트 차단 원인을 볼 때 유용하지만, **현행 iwinv 운영 반영 여부로 오해하면 안 된다**.

## 1. 현행 iwinv 운영 반영 확인 (조회만)

```sh
gh run list --workflow r2-ci.iwinv.yml --event workflow_dispatch -L 5
gh run list --workflow r2-cd.iwinv.yml -L 5
# 승인된 R2 읽기 권한과 Wrangler가 있는 로컬 환경에서 실행한다.
target=1701  # 확인할 PR 번호 또는 SHA로 바꾼다
record=$(mktemp)
npx --offline wrangler r2 object get cattus-releases/deployments/app/current-iwinv.json --remote --file "$record" &&
  python3 .claude/skills/deploy-status/scripts/where_is.py "$target" --iwinv-record "$record"
```

- 배포 기록에서 `linux/amd64` 플랫폼과 릴리스 ID(`<SHA>-<실행 번호>-<시도 번호>`)를 검사한다. 서버 4종의 이미지 이름과 태그는 서비스명·버전·발행 실행 번호로 다시 구성해 발행 목록과 배포 기록 양쪽에 대조한다. 발행한 이미지의 SHA와 슬롯을 실제 배포에 사용한 SHA와 슬롯과 대조한다. `main`과 `release`의 병합 커밋이 다르면 트리도 비교한다.
- `manifests/<slot>/release-iwinv.json`은 이미지 발행 목록이다. 위 명령은 앱 서버 4종의 **배포 기록**만 비교한다. 명령이 성공해도 출력의 포함 여부와 시각을 읽는다.
- 승인 뒤 SSH 연결 실패 등으로 직접 복구한 경우에는 GitHub 실행 결과와 운영 상태가 다를 수 있다. 호스트의 `current-app-iwinv.json`, 컨테이너 이미지·상태, 운영 API를 대조한다. 백오피스는 데이터 호스트에서 별도로 확인한다.

## 2. 기존 deployment-status 조회 (`where_is.py`, 미사용 dev·AWS V2 및 앱 게이트 기준)

```sh
python3 .claude/skills/deploy-status/scripts/where_is.py <PR번호|SHA>
```

기존 단위 8개(dev data-api·realtime·business-api·notification, AWS 운영 서버, 백오피스, Kafka, Redis)마다 한 줄을 내고, 끝에 현행 iwinv 와 구분하라는 안내 한 줄을 붙인다. 머지되지 않은 PR 은 머리 줄과 닿는 단위만 낸다. 조회만 한다. 완료 조건: exit 0 이고, 머지된 변경이면 단위 8줄이 다 나왔다. 「확인 못 함」이나 「닿음 판정 못 함」 줄이 있으면 exit 1 이다.

| 판정 | 뜻 |
| --- | --- |
| 반영됨 | 이 변경이 그 단위의 빌드 입력이고, `deployment-status` 기록 커밋에 들어 있다 |
| 아직 안 감 | 빌드 입력인데 `deployment-status` 기록 커밋에 없다 |
| 해당 없음 | 그 단위의 빌드 입력이 아니다. 뒤의 「포함」은 기록 커밋에 들어 있다는 뜻일 뿐이다 |
| 확인 못 함 | 기록이나 비교를 읽지 못했다. 이유가 같은 줄에 있다 |

- 빌드 입력(닿음) 판정: dev 4종은 `.github/scripts/v2/dev/dev-fingerprint-V2.py` 의 입력 목록, 운영 서버는 `.claude/prod-impact.py` 의 `build_inputs`(운영 지문 조건)를 쓴다. 백오피스·Kafka·Redis 는 prod-impact 규칙 3·4 와 같은 경로 조건이다.
- 포함 판정: GitHub compare `<커밋>...<기록 커밋>` 의 status 가 `ahead`·`identical` 이다.
- 기록: `deployment-status` 브랜치의 `state.json`(dev, 성공 기록만 믿는다)과 `prod-V2/<역할>.json`(마지막 AWS 운영 V2 성공 태그).

## 3. 아직 안 갔으면

| 단위 | 다음 단계 |
| --- | --- |
| 현행 iwinv 서버 4종 | main(또는 release 승격) 커밋으로 `r2-ci.iwinv.yml` 수동 발행 → 같은 SHA·슬롯으로 `r2-cd.iwinv.yml`(`role=app`) 수동 실행 + 소유자 `catus-production-iwinv` 승인(`/prod-release`) |
| 현행 iwinv 백오피스 | `role=app` 반영 확인 후 같은 SHA·슬롯으로 `r2-cd.iwinv.yml`(`role=backoffice`) 수동 실행 + 소유자 승인(`data` 기반 서비스 재시작 없음) |
| 기존 dev 4종 · AWS V2 | 현재 미사용(`cd-auto.dev-v2.yml` 및 AWS V2 7종 `disabled_manually`). main 머지로 자동 배포되지 않는다 |
| 앱 | 스토어·OTA 로만 사용자에게 간다. 현재 main Android CI 는 기존 `prod-V2`/dev 호환성 게이트 미충족으로 검증용 AAB 만 빌드·폐기해 Play 게시가 차단된다(`/app-release`) |

## 4. 함정

- `where_is.py` 의 「운영 서버 — 아직 안 감」은 AWS `prod-V2/app.json` 기준이다. iwinv 에 이미 배포됐더라도 이 줄은 바뀌지 않는다.
- 백오피스 「출시 현황」은 이전 AWS V2 태그와 main의 서버 코드만 비교한다. 앱 출시 게이트는 추가로 `prod-V2/app-proof.json`과 dev smoke(`APP_COMPATIBILITY_RUN_ID`) 등 호환성 증거를 확인한다.
- `state.json` 의 `prod/catus` 와 `prod.json` 은 운영 V1 기록이다.
- 피처 브랜치(에픽)로 머지한 PR 은 그 커밋이 main 에 스쿼시돼 기록에 들어가지 않는다. 그 브랜치를 main 에 넣은 PR 번호로 본다.
- release 대상 PR(승격)은 main 머지 단위와 별개로 본다.
- 태그 숫자 크기로 최신을 판단하지 않는다([파이프라인 지도](../../../docs/engineering/pipeline-map.md) 「버전 축」).
