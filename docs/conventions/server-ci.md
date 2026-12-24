# 서버 CI 검사와 이미지 입력

서비스별 Gradle `build`(`be-gradle.yml`)는 실행마다 테스트·정적 검사·bootJar 생성을 한다.
`ci-jar`는 같은 Actions 실행 ID·SHA·서비스·checksum으로 JAR를 검증하고, 그 JAR를 현행 iwinv R2 이미지(`r2-ci.iwinv.yml`, `linux/amd64`)와 dev V2 이미지(`JAR_SOURCE=prebuilt`)에 넣는다.
현재 AWS 운영 V2(`prod-ci-V2.yml`·`prod-cd-V2.yml`)와 dev Auto CD(`cd-auto.dev-v2.yml`)는 GitHub에서 수동 비활성(`disabled_manually`) 상태다. 비활성 상태인 AWS 운영 V2 발행(`.github/scripts/v2/prod/catus-runtime-V2.py`)은 `ci-jar` 대신 Docker 안에서 Gradle `bootJar`를 다시 돌려 arm64 이미지를 만드는 방식이었다(`JAR_SOURCE=builder`).
다른 실행의 JAR나 PR 검사 결과를 운영 발행에 재사용하지 않는다.

전체 파이프라인은 [파이프라인 지도](../engineering/pipeline-map.md), [dev V2](../engineering/dev-v2-pipeline.md), [prod V2](../engineering/prod-v2-pipeline.md) 문서를 본다.

| 단계 | Gradle·JAR 책임 | 이미지 검사·발행 |
|---|---|---|
| main 대상 PR | `data-api-ci.dev-v2`가 돌면 Data·Realtime Gradle을 항상 함께 돈다. `satellite-ci.dev-v2`는 변경 서비스만 돈다. iwinv 관련 경로 변경 시 `r2-ci.iwinv`도 4종 Gradle과 `linux/amd64` 아카이브 로드 검사를 돈다(`prod-ci-V2`는 현재 `disabled_manually`) | 발행 없음 |
| release 대상 PR | 같은 저장소 main → release 승격 PR은 서비스별 Gradle을 건너뛴다(`pr-ci-policy.py`의 `full-checks=false`). `prod-ci-V2`는 현재 `disabled_manually` | 발행 없음 |
| main push | dev V2 서비스 CI에서 최종 main SHA 검사 | 같은 실행의 `ci-jar` JAR로 dev amd64 발행(`cd-auto.dev-v2`는 `disabled_manually`라 자동 배포 없음) |
| main/release 수동 iwinv 발행 | `r2-ci.iwinv.yml`에서 단위 테스트 + 4종 `be-gradle.yml`(`ci-jar`) + 백오피스 빌드 | `catus-production-iwinv` 승인 후 `linux/amd64` 아카이브·manifest를 Cloudflare R2 슬롯(`a`/`b`)에 발행. 운영 배포는 동일 SHA·슬롯의 `r2-cd.iwinv.yml` |
| (미사용 AWS) release push·수동 발행 | `prod-ci-V2`는 현재 `disabled_manually` | 재활성화 시 Docker 안에서 다시 빌드해 운영 arm64 발행. 운영 배포는 `prod-cd-V2` |

PR의 SHA와 main/release 최종 SHA는 달라질 수 있으므로 단계 사이의 검사는 생략하지 않는다.

## 최신 대기 실행과 누적 배포 변경

현행 iwinv 운영은 `main` 또는 `release`에서 선택한 `r2-ci.iwinv.yml` 실행과 `r2-cd.iwinv.yml` 실행의 커밋 SHA·슬롯을 일치시켜 수동 실행한다(`main`과 `release` 자체가 같은 SHA일 필요는 없다). R2 CI 성공은 이미지 발행 완료일 뿐 배포 성공이 아니므로 실제 반영은 R2 `deployments/app/current-iwinv.json`과 실서버 이미지로 확인한다.
dev V2의 `cd-auto.dev-v2.yml`은 현재 `disabled_manually` 상태이며, 활성화됐을 때 마지막 성공 상태의 서비스별 지문으로 누적 변경을 판정하고 GCS 성공 상태·호스트 저널·health를 대조했다.
구 단일 VM의 Satellite CD·`dev-vm-deploy` 큐는 제거했다.
