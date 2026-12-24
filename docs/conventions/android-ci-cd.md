# Android CI와 Play 내부 테스트 CD

CI 성공만으로 게시용 AAB가 만들어졌다고 판단할 수 없다. Play 게시 결과는 별도의 Android CD 실행에서 확인한다. 운영 API(`https://catus-api-v2.oneorthree.world`)용 `com.oneorthree.gromo` 앱을 대상으로 한다. 자동 게시는 internal 트랙까지이며, **Play 프로덕션 승격·스토어 심사 제출·일반 공개는 Play 콘솔에서 소유자 판단으로만 진행하며 기본 보류**한다.

```text
PR → Android CI → CI/CD 계약 테스트 (AAB 없음)
main → 필수 앱 검사 → 서버 선행·호환성 게이트
       ├─ (차이 있음 또는 APP_COMPATIBILITY_RUN_ID 없음) → 검증 전용 AAB 빌드·폐기 (CD 생략)
       └─ (모두 통과) → 게시용 AAB + CI 메타데이터
                            ↓ 성공 이벤트
                    Android CD: 원본 CI 검증 → 업로드 키 서명
                                → Play internal 게시·재조회
```

## CI와 버전

`app-android-ci.yml`은 빌드 설정과 AAB까지만 만든다. 빌드 잡에는 AWS·Play·업로드 서명 키를 전달하지 않는다. main의 SDK 공개 설정은 기존 격리된 설정 잡에서 읽으며 Play API를 조회하지 않는다. main 빌드의 PostHog 심볼 전송은 유지한다.

versionCode는 `max(ANDROID_VERSION_CODE_BASE, build.gradle의 versionCode) + GITHUB_RUN_NUMBER`로 정한다. 기준 변수가 비어 있으면 build.gradle 값을 사용한다. 2026-11-02 현재 저장소 변수 `ANDROID_VERSION_CODE_BASE`는 설정돼 있지 않아 build.gradle 값이 기준이다(조정자 확인). 같은 입력과 CI 실행의 재시도는 같은 코드를 사용하고, 다음 CI 실행은 더 큰 코드를 사용한다. CI와 CD가 겹쳐도 'Play 최대값+1'을 동시에 선택하는 경쟁이 없다.

기존 Play 버전이 이 값보다 높거나 workflow 실행 번호를 새로 시작했다면 저장소 변수 `ANDROID_VERSION_CODE_BASE`를 높인 뒤 새 CI를 실행한다. CD가 기존 Play 번호와 충돌하면 게시를 중단하며 임의로 AAB의 버전을 바꾸거나 재빌드하지 않는다. Android versionCode 상한은 코드에서 검증한다.

CI가 Play에 올린 뒤에는 `build.gradle` 값 그대로 로컬에서 올리면 Play가 거절한다. 로컬 업로드가 필요하면 최근 CI 값보다 높은 versionCode를 쓴다.

버전 이름(versionName)은 git 태그로 정한다(GROMO-2731). Android CD가 Play internal 게시에 성공하면 「앱 버전 태그」 잡이 게시한 커밋에 `app-<버전>-android-<versionCode>` 주석 태그를 단다. 태그 메시지는 그때 운영 서버 태그(`server: catus-vX.Y.Z-V2`)다. main CI의 설정 잡은 그 태그 중 최대 버전의 patch + 1을 다음 버전으로 정해 Gradle에 넘긴다(`.github/ci/app-version.py`, `.github/ci/android-version-code.gradle`). `build.gradle`의 `versionName`은 하한이라, minor·major를 올릴 때만 PR로 고친다. 게시할 빌드는 진행 중인 Android CD가 끝나 직전 태그가 붙은 뒤에 버전을 정한다(최대 15분 대기). CD는 서명 전에 버전 이름이 직전 태그보다 큰지 확인하고, 같거나 낮으면 실패해 업로드하지 않는다. 같은 버전·versionCode 태그가 이미 있으면 같은 게시의 재실행으로 보고 통과한다.

게시용 main CI 산출물 `android-ci-<run_id>-<run_attempt>`에는 `app-release.aab`와 `metadata.json`이 들어간다. 메타데이터(schema 4)는 소스 SHA·CI run ID·attempt·versionCode·버전 이름·청중·AAB SHA-256을 연결한다. 14일 보관하며 만료된 경우 새 CI가 필요하다.

## 서버 선행 게이트

main CI의 `server-gate` 잡은 `.github/scripts/app-server-gate.py --android-build-plan`으로 빌드 범위를 정한다.

- **검증용 AAB (`mode=validation`)**: `deployment-status`(`prod-V2/app.json`) 기록과 서버 실행 코드가 다르거나 `APP_COMPATIBILITY_RUN_ID`가 없으면 `validation-build` 잡이 일회용 키로 검증용 AAB만 빌드·확인하고 폐기한다. 심볼 업로드 키(`POSTHOG_CLI_API_KEY`·`SENTRY_AUTH_TOKEN`)를 전달하지 않으며 CD용 아티팩트를 올리지 않는다. 이 실행 ID로 CD를 수동 실행해도 게시용 산출물이 없어 서명·게시가 생략된다.
- **게시용 AAB (`mode=release`)**: 서버 선행 검사와 호환성 검사(`smoke/contracts/release_check.py`) 및 앱 필수 검사를 모두 통과해야 `release AAB 빌드` 잡이 게시용 AAB와 메타데이터를 만든다. CD도 원본 CI의 동일 시도에서 서버 검사가 성공했는지 확인한다.
- **실패 유지(fail closed)**: 배포 기록을 조회하지 못하거나 지정한 호환성 검사 근거가 일치하지 않으면 검증용으로 내리지 않고 CI가 실패한다.
- **현행 iwinv 운영과의 관계(2026-12-24 기준)**: 기존 `app-server-gate.py`와 `release_check.py`는 아직 `deployment-status`(`prod-V2/app.json`·`prod-V2/app-proof.json`), `release`의 `prod-cd-V2.yml` 실행, dev smoke(`APP_COMPATIBILITY_RUN_ID`)를 참조한다. 현재 AWS `prod-cd-V2.yml`과 dev `cd-auto.dev-v2.yml`은 수동 비활성(`disabled_manually`)이며 현행 iwinv R2 CD(`r2-cd.iwinv.yml`)는 `deployment-status`를 갱신하지 않는다. 따라서 현재 `main`에서는 Android CI가 검증용 AAB만 빌드하고 Play internal 게시를 차단한다. **기존 Android 게이트를 무력화하거나 승인을 생략하지 않고 이 보호를 유지한다.**

PR과 main 외 브랜치의 수동 실행은 게시하지 않으므로 게이트를 실행하지 않는다.
Gradle은 `.github/ci/android-build-gate.py`에서 같은 저장소 Android CI의 `build`와 `validation-build` 잡이
`ci-throwaway` 키를 쓸 때만 서버 검사 중복 실행을 생략한다.
로컬 운영 빌드는 기존 `app-server-gate.py`의 버전·실제 응답 검사를 수행한다.

## 독립 CD와 신뢰 경계

`app-android-cd.yml`은 Android CI 완료 이벤트를 받고, 성공한 같은 저장소의 main push 또는 main 수동 CI만 선택한다. PR·fork·다른 workflow·실패 실행·현재 main 이력에 없는 SHA·재실행된 다른 attempt·누락/만료된 산출물은 거부한다. 산출물 이름과 checksum만 믿지 않고 GitHub API의 원본 실행 정보도 확인한다.

CD는 현재 main의 검증 코드만 checkout한다. 다운로드한 AAB나 메타데이터 안의 코드는 실행하지 않는다. 읽기 전용 source 잡에서 검증한 뒤 별도 sign 잡이 메타데이터를 다시 검증하고 업로드 키를 사용한다. 빌드 의존성 설치·Gradle 실행과 서명 키 사용은 별도 VM에 남는다.

서명과 게시 잡은 GitHub `play-internal` 환경을 사용한다.
서명 잡은 `ANDROID_UPLOAD_KEYSTORE_B64`, `ANDROID_UPLOAD_STORE_PASSWORD`, `ANDROID_UPLOAD_KEY_ALIAS`, `ANDROID_UPLOAD_KEY_PASSWORD`를 읽는다.
업로드 키를 교체할 때는 Play Console의 새 키 유효 시각을 확인하고, 공개 인증서의 SHA-1 지문을 `app-android-cd.yml`과 `play-signing-check.yml`의 `ANDROID_UPLOAD_CERT_SHA1`, `kakaoAndroidConfig.test.js`에 함께 반영한다.
사용자 기기에 전달하는 앱 서명 키는 그대로 유지한다.

Play 게시 잡은 별도의 `PLAY_SERVICE_ACCOUNT_JSON`이 필요하다. 서명된 AAB checksum을 확인하고, 게시 전 Play 버전·AAB SHA-256과 게시 후 internal 트랙 상태·AAB SHA-256을 재조회한다. Play 실패가 이미 성공한 CI 실행의 결과를 바꾸지 않는다.

CI와 CD는 진행 중 실행을 유지하고 대기를 최신 하나만 남긴다. main의 앱 변경 판정은 마지막 실제 게시 SHA부터 누적하므로, 테스트·도구 push가 대기 실행을 대체해도 미게시 런타임 변경은 최신 실행에서 다시 빌드·게시한다. 수동 CI 검증의 완료 이벤트는 Play 자동 게시와 별도 그룹을 사용한다.

## 수동 실행·재시도

키를 교체한 뒤에는 `gh workflow run play-signing-check.yml --ref main`으로 GitHub 환경에 등록한 키를 확인한다.
러너에서 고정된 테스트 파일을 서명하고 Android CD와 같은 인증서 지문을 대조한 뒤 임시 파일을 삭제한다.
실제 AAB나 Play 서비스 계정을 사용하지 않는다. Play Console의 키 활성화 상태와 게시 권한은 따로 확인한다.

PR에서는 AAB를 만들지 않는다. R8·JS 번들링·운영 가드처럼 릴리스 빌드에서만 드러나는 문제는 main CI에서 확인한다. 네이티브 라이브러리 추가처럼 위험한 변경은 그 브랜치에서 Android CI를 수동 실행해 머지 전에 빌드한다.

Android CI 수동 실행은 빌드까지이며 자동 게시하지 않는다. 다른 브랜치의 수동 CI도 게시하지 않는다. Android CD를 main에서 수동 실행할 때 `ci-run-id`에 성공한 main CI 실행 ID를 지정한다. CI의 현재 성공 attempt만 선택한다.

게시 후 PR 표시 등에서 실패했다면 CD의 실패한 게시 job만 재실행해 같은 서명 AAB를 재사용한다. 동일 versionCode의 기존 번들이 현재 업로드 바이트와 다르면 성공으로 간주하지 않는다. 서명까지 전체 재실행해 bytes가 바뀐 경우에는 새 CI를 실행하거나 게시 완료 상태를 별도 확인해야 한다.

`PLAY_INTERNAL_RELEASE_STATUS=draft`는 기존처럼 콘솔 출시 전 업로드 상태다. completed와 구분해 코멘트하고 배포 완료 라벨은 completed일 때만 붙인다.

## 코드와 검증

- `.github/ci/android-artifact.py` — 실행별 버전·AAB 메타데이터·checksum
- `.github/ci/android-cd-source.py` — 신뢰한 성공 CI·main 이력·attempt 산출물 확인
- `.github/ci/play-verify-bundle.py` — 버전 충돌과 게시 바이트 검증
- `.github/scripts/app-server-gate.py` — 운영 V2 서버 선행 판정
- `.github/ci/test_android_pipeline.py` — 네트워크·실제 키 없이 경계 검사
- `.github/scripts/test_workflow_refactor.py` — 독립 실행·필수 검사·자격 증명 순서
- [Play Bundle API](https://developers.google.com/android-publisher/api-ref/rest/v3/edits.bundles) — 게시 AAB의 versionCode·SHA-256

실제 Play 게시와 GitHub Actions 실행은 로컬 회귀 검사와 별도 검증이다.

### 자동 게시 입력

`app-change-plan.py`는 검증용 AAB 생성과 스토어 자동 게시 여부를 별도로 판정한다.
마지막 게시 이후 테스트·Markdown만 변경하면 AAB를 만들지 않고, workflow·CI helper 변경만 있으면 AAB를
검증하되 Play에는 자동 게시하지 않는다. 이전 취소·실패 실행의 미게시 런타임 변경이 있으면 함께 게시 대상으로 선택한다. 플랫폼별 네이티브 입력은 해당 플랫폼만,
공유 소스·asset·의존성·`ios/release-config.sh`는 두 플랫폼의 게시 입력이다.

Android CI 산출물의 schema 4 메타데이터에는 `publish`와 `audience`가 포함된다. `audience`가
`prod`가 아니면 수동 실행을 포함해 CD가 서명·게시하지 않는다. CD는 checksum과
원본 실행을 검증한 뒤 `publish`가 true인 경우에만 자동 서명·게시한다. CI를 수동 실행한
경우에도 자동 게시하지 않으며, 실제 게시 시험은 성공한 main CI 실행 ID로 Android CD를
명시적으로 수동 실행한다. schema 2 이하의 과거 산출물(dev 서버 빌드)은 CD가 거절하므로 새 CI 실행으로 다시 생성해야 한다.

필수 Lint·Android Checks는 main 실행별 그룹으로 보존한다. 게시 job만 보존하고 선행 검사를 취소하면 동일 SHA 게이트가 실패해 런타임 변경의 게시가 누락될 수 있기 때문이다. PR 검사는 기존처럼 PR별 최신 실행으로 대체한다.

게시 성공 뒤 `app-publication` 산출물에 플랫폼·실제 소스 SHA를 90일간 기록한다. AAB 생성 성공이나 workflow_run의 이벤트 시점 head_sha를 게시 기준으로 삼지 않는다. 최초 전환에서는 기존 workflow의 실제 트랙 재조회·TestFlight 업로드 성공도 인정한다. 성공 기준을 확인할 수 없으면 자동 판정을 실패시키며, main 수동 게시로 기준을 초기화한다.
