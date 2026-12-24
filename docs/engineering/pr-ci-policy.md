# PR 대상에 따른 서버 CI 정책

피처 브랜치에 하위 PR을 쌓을 때 Data API 같은 전체 기능·통합 테스트를 매번 반복하지 않는다.
통합 검증은 main 대상 PR에서 수행한다. 자동 코드 리뷰와 가벼운 상시 검사는 별도로 유지한다: `migration-immutable`(마이그레이션 불변과 DB 전환 도구 검사)과 `agent-harness`(하네스 문서·스킬·워크플로 지도 검사).

| 경로 | 자동 검사·발행 |
| --- | --- |
| 피처 → 피처 | 서버 전체 기능 CI 생략. 필요할 때 해당 브랜치에서 수동 검사 |
| 피처 → main | 변경 서비스의 빌드·기능 테스트·계약 검사 필수 |
| 같은 저장소 main → release | 승격 출처·버전 라벨 개수와 허용값 검증. 전체 Gradle 기능 테스트와 이미지 재빌드는 PR에서 생략(`prod-ci-V2.yml`은 현재 `disabled_manually`) |
| main 병합 후 | 최종 main SHA 검사·JAR 생성·dev 이미지 발행(`cd-auto.dev-v2.yml`과 `backoffice-cd.prod-V2.yml`은 현재 `disabled_manually`라 자동 배포 없음) |
| 운영 발행·배포 (현행 iwinv) | `main` 또는 `release`에서 선택한 `r2-ci.iwinv.yml`(발행)과 같은 커밋 SHA·슬롯으로 `r2-cd.iwinv.yml`(배포) 수동 실행 + `catus-production-iwinv` 소유자 승인(`main`과 `release` 자체가 같은 SHA일 필요 없음, CI 성공 ≠ 배포 성공). AWS `prod-ci-V2.yml`·`prod-cd-V2.yml`은 현재 `disabled_manually` |

경로와 상관없이 모든 PR에서 `agent-harness`가, release 대상이 아닌 모든 PR에서 `migration-immutable`이 돈다. 둘 다 가벼워서 피처 → 피처 PR에서도 생략하지 않는다.

main → release는 소유자(사람)가 **Create a merge commit**으로 머지해 main 부모 이력을 보존한다.
`release:major`, `release:minor`, `release:patch`는 최대 하나만 붙인다. `pr-ci-policy.yml`이 개수와 허용값만 검사하며 V2 버전에는 영향이 없다. 현재 AWS `prod-ci-V2.yml`·`backoffice-cd.prod-V2.yml`은 `disabled_manually` 상태이고, 현행 운영은 iwinv R2 수동 CI/CD(`r2-ci.iwinv.yml`·`r2-cd.iwinv.yml`)를 사용한다([파이프라인 지도](pipeline-map.md)).
포크 저장소의 main 또는 선별 이식 브랜치 → release는 main 승격으로 간주하지 않고 기존 기능 검증을 유지한다.
PR 대상 브랜치를 바꾸는 `edited` 이벤트도 검사한다. 승격 라벨 변경은 가벼운 정책 workflow만 다시 실행하고 전체 기능 테스트는 재시작하지 않는다.

## 피처 브랜치에서 수동으로 기능 검사하기

```sh
gh workflow run data-api-ci.dev-v2.yml --ref feat/작업-브랜치
gh workflow run satellite-ci.dev-v2.yml --ref feat/작업-브랜치
gh workflow run backoffice-ci.yml --ref feat/작업-브랜치
```

GitHub Actions의 **Run workflow**에서 브랜치를 선택해도 된다. 정책을 적용한 workflow가 해당 브랜치에도 있어야 한다.
Realtime 검사는 `data-api-ci.dev-v2.yml`이 함께 돈다. `realtime-ci.dev-v2.yml`에는 수동 실행 트리거가 없다.
피처 브랜치 수동 실행은 기능·계약 검사만 수행한다. GAR 이미지 발행과 Auto CD 호출은 `main` ref 조건이 있으므로 main에서 수동 실행하면 발행·배포로 이어질 수 있다.
Business API·Notification 수동 검사는 두 서비스를 모두 검사한다. 자동 main PR에서는 기존 변경 서비스 판정을 따른다.

피처 간 검사를 생략하면 통합 문제 발견이 main 대상 PR까지 늦어질 수 있다. 긴 작업 중에는 위 수동 검사를 실행하고 main PR의 필수 검사가 끝나기 전에 병합하지 않는다.

## 구현 위치

- `.github/scripts/pr-ci-policy.py`: 같은 저장소 main 승격과 전체 검사 대상 판정
- `.github/workflows/pr-ci-policy.yml`: 가벼운 정책·브랜치 경계 회귀 검사
- `.github/workflows/migration-immutable.yml`: 적용된 Flyway 파일 불변 검사와 `db-tools` 잡(`server/data-api/docs/db/test-*.py` 4종). 경로 필터가 없다
- `.github/workflows/agent-harness.yml`: 설정·게이트 자체 검사, 하네스 문서 검사(`.github/scripts/check-agent-harness.py`), `.claude/skills/*/scripts`의 `test_*.py`. 모든 PR과 main push에서 돈다
- Data·Realtime·Satellite·Backoffice dev CI: main 대상 필터와 수동 검사
- `prod-ci-V2.yml`: 승격 PR의 전체 Gradle·이미지 검사 생략
- `satellite-ci.prod.yml` → `satellite-check.yml`: 승격 PR에서 공개 명령·Outbox의 Data API 통합 테스트 생략, 가벼운 격리 계약 검사 유지
