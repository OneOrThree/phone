---
name: prod-release
description: 운영 iwinv 서버·백오피스 출시 — 사전 점검, R2 이미지 수동 발행, role별 배포·환경 승인, 확인, 롤백(미사용 AWS V2 구분 포함).
disable-model-invocation: true
---

# prod-release — 운영 출시 (현행 iwinv R2 수동 CI/CD)

사람이 부르는 절차다. 운영을 바꾸는 명령은 소유자가 요청했을 때만 실행하고, GitHub 환경 승인(`catus-production-iwinv`)과 PR 머지는 소유자가 직접 처리한다. 정본:

- [파이프라인 지도](../../../docs/engineering/pipeline-map.md) — 현행 iwinv R2 CI/CD와 워크플로 활성 상태
- [prod V2 파이프라인](../../../docs/engineering/prod-v2-pipeline.md) — iwinv 운영 전환 현황과 비활성 AWS V2 기록
- [서비스 배포와 V0 동시 전환](../../../docs/prd/fishcat/server-separation/deployment.md) — 마이그레이션 호환 검토
- [AGENTS.md](../../../AGENTS.md) 「main → release 운영 승격」 — 승격 PR 의 변경 요약

현재 AWS 운영 V2 워크플로 7종(`prod-ci-V2.yml`·`prod-cd-V2.yml`·`kafka-ci.prod-V2.yml`·`kafka-cd.prod-V2.yml`·`redis-ci.prod-V2.yml`·`redis-cd.prod-V2.yml`·`backoffice-cd.prod-V2.yml`)과 `cd-auto.dev-v2.yml`은 수동 비활성(`disabled_manually`)이다.

## 1. 사전 점검

1. 최신 원격을 받는다: `git fetch origin main release --tags`
2. 배포할 커밋 범위의 운영 영향을 요약한다:
   ```sh
   git diff --name-only --no-renames <이전 기준 SHA>...origin/main | python3 .claude/prod-impact.py --files
   ```
3. DB 마이그레이션 변경이 있으면 배포 전에 스키마 호환성과 백업을 먼저 확인한다. iwinv `role=app` 배포에서 마이그레이션이 적용되며 이미지 롤백으로는 스키마가 되돌아가지 않는다.
4. 현재 iwinv 운영 호스트에서 사용 중인 R2 슬롯(`a` 또는 `b`)을 확인하고, 새 발행은 **사용 중이 아닌 반대 슬롯**을 고른다(직전 정상 슬롯 보존).

완료 조건: 대상 브랜치(`main` 또는 `release`)·커밋 SHA, 변경 영향, DB 마이그레이션 여부, 사용할 R2 슬롯(`a`/`b`)을 적었다.

## 2. 승격 PR (release 기준 배포일 때)

`r2-ci.iwinv.yml`과 `r2-cd.iwinv.yml`은 `main`과 `release` 둘 다에서 수동 실행할 수 있다. `release` 기준으로 배포할 때만 승격 PR을 연다.

1. 같은 저장소의 head `main` → base `release` 로 연다. 제목 형식: `[CHORE] 최신 main을 운영 배포 대상으로 승격`(티켓이 있으면 `[CHORE]` 뒤에 키). 라벨은 [git-pr-conventions.md](../../../docs/conventions/git-pr-conventions.md) 「메타데이터」 절을 따른다.
2. [AGENTS.md](../../../AGENTS.md) 「main → release 운영 승격」 규칙대로 「운영 승격 변경 요약」 댓글 하나를 직접 단다. 기준 SHA 는 지금 head 다.
3. 소유자가 GitHub 에서 **Create a merge commit** 으로 머지한다(CLI 는 `gh pr merge <번호> --merge`). `release` 보호 때문에 해결 안 된 대화가 하나라도 있으면 머지되지 않는다.

완료 조건: `release` 배포라면 `gh pr view <번호> --json state,mergeCommit` 이 `MERGED` 와 merge 커밋을 보인다. `main` 배포라면 대상 `main` SHA 를 고정했다.

## 3. R2 이미지 수동 발행 (`r2-ci.iwinv.yml`)

1. 배포 브랜치(`main` 또는 `release`), 비어 있는 슬롯(`a` 또는 `b`), 새 버전(`catus-iwinv-vX.Y.Z`)을 각각 `ref`, `slot`, `version`에 지정하고 발행한다.
   ```sh
   gh workflow run r2-ci.iwinv.yml --ref "${ref:?}" -f slot="${slot:?}" -f version="${version:?}"
   ```
2. `publish-java`·`publish-backoffice`·`assemble-manifest` 단계는 GitHub 환경 `catus-production-iwinv` 승인이 필요하다. 소유자가 GitHub 실행 페이지에서 직접 승인한다. 이미지 발행 후 통합 목록 작업이 새로 승인을 요청할 수 있다. 실행 URL의 번호를 `ci_run_id`로 기록한다.
3. 서버 4종과 백오피스 `linux/amd64` 아카이브 및 통합 `manifests/<slot>/release-iwinv.json` 이 Cloudflare R2(`cattus-releases`)에 발행되고 재다운로드·SHA-256·Docker 로드 검증을 통과했는지 확인한다.

완료 조건: `gh run view "$ci_run_id" --json headSha,status,conclusion` 이 `completed`·`success` 이고, 발행된 커밋 SHA 와 슬롯(`a`/`b`)을 적었다.

## 4. iwinv 수동 배포 (`r2-cd.iwinv.yml`)

정상 배포(`rollback=false`)는 **선택한 3절 CI 실행과 4절 CD 실행의 커밋 SHA·`slot`이 정확히 일치**해야 한다(`main`과 `release` 브랜치 자체가 같은 SHA일 필요는 없다 — 예: `main`과 `release` merge 커밋은 SHA가 다르고 소스 트리만 같을 수 있다). 커밋이나 슬롯이 다르면 manifest 검증에서 중단된다. **R2 CI 성공은 이미지 발행 완료일 뿐 운영 배포 성공이 아니므로** 4절 배포와 5절 실서버·R2 기록 확인을 별도로 마친다.

1. **API 서버 4종 배포 (`role=app`)**:
   ```sh
   gh workflow run r2-cd.iwinv.yml --ref "${ref:?}" -f role=app -f slot="${slot:?}"
   ```
   소유자가 GitHub 환경 `catus-production-iwinv` 를 직접 승인한다. `canary_passive` 기본값은 `false`(정상 운영 배포)다.
2. **백오피스 단독 교체 (`role=backoffice`)**:
   `role=app` 기동과 DB·계약 호환을 확인한 뒤, 같은 커밋·같은 슬롯으로 백오피스만 분리 배포한다:
   ```sh
   gh workflow run r2-cd.iwinv.yml --ref "${ref:?}" -f role=backoffice -f slot="${slot:?}"
   ```
   `role=backoffice` 는 `data` 호스트의 PostgreSQL·Kafka·Redis 를 재시작하지 않고 기존 Compose 설정을 유지한 채 백오피스 컨테이너만 교체하며, 실패 시 직전 설정으로 복구를 시도한다.
3. **`role=data` 주의**:
   `role=data`는 PostgreSQL·Kafka·Redis를 재구성한다. 기본값은 `enable_backoffice=true`이므로 백오피스도 함께 기동한다. 실행 전에 백오피스 포함 여부를 확인한다. 일상적인 백오피스 변경에는 쓰지 않고, 데이터 기반 서비스 변경이 필요할 때만 소유자 확인 뒤 선택한다.

완료 조건: 실행한 각 `r2-cd.iwinv.yml` 이 `completed`·`success` 다(`gh run view "$cd_run_id" --json headSha,status,conclusion`).

CI와 CD의 실행 번호를 구분하고 각 CD 실행 번호를 `cd_run_id`로 기록한다. 승인 뒤 SSH 연결 시간이 초과되면 실패한 단계와 호스트의 실제 이미지부터 확인한다. 일부만 반영된 상태에서 같은 슬롯을 다시 발행하지 않는다. 직접 복구한 경우에도 GitHub 실패 기록은 남겨 두고, 승인한 실행과 복구 결과를 구분해 보고한다.

## 5. 확인

- [배포 현황](../deploy-status/SKILL.md)의 `--iwinv-record`로 R2의 `deployments/app/current-iwinv.json`을 확인한다. 호스트의 현재 기록, 컨테이너 4종의 이미지와 상태를 대조한다. 백오피스는 데이터 호스트의 `backoffice-app`을 따로 확인한다.
- 공개 HTTPS API(`catus-api-v2.oneorthree.world`)와 백오피스(`backoffice-v2.oneorthree.world`), 호스트 컨테이너 health 와 배포 기록을 확인한다.
- Datadog 모니터 `23468982`·`23469020`·`23469271` 이 조용하다(prod-logs 스킬).
- 주의: iwinv R2 CD 는 `deployment-status` 브랜치(`prod-V2/*.json`)를 갱신하지 않는다. 기존 앱 출시 게이트(`app-server-gate.py`·`release_check.py`)와 백오피스 「출시 현황」은 아직 `prod-V2/*` 와 dev 호환성 기록을 참조하므로, iwinv 배포만으로 Android 게시 게이트가 자동으로 열리지 않는다.

완료 조건: 운영 헬스·모니터와 위 제약 영향 여부를 확인했다.

## 6. 롤백

- `role=data` 롤백에도 `enable_backoffice=true`가 기본 적용된다. 백오피스를 포함할지 확인하고 제외하려면 아래 명령에 `-f enable_backoffice=false`를 추가한다.
- 복구할 역할(`app` 또는 `data`)과 이전 정상 슬롯을 `role`과 `previous_slot`에 설정한다. `rollback=true`로 수동 실행하고 소유자가 `catus-production-iwinv`를 승인한다.
  ```sh
  gh workflow run r2-cd.iwinv.yml --ref "${ref:?}" -f role="${role:?}" -f slot="${previous_slot:?}" -f rollback=true
  ```
- `role=backoffice` 는 교체 실패 시 직전 Compose 설정으로 자동 복구를 시도한다. 수동 복구가 필요하면 직전 정상 이미지가 남은 슬롯을 확인한다.
- DB 마이그레이션은 이미지 롤백으로 되돌아가지 않는다. 스키마 복구는 사전 백업과 별도 복구 계획으로 처리한다.

완료 조건: 롤백 실행이 `completed`·`success` 이고 서비스 헬스가 정상이다.
