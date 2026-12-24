---
name: app-release
description: 앱 출시 — 서버 선행·호환성 게이트, Android 검증용·게시용 구분, iOS·OTA 출시, 스토어 심사·공개 보류, 출시 기록 태그.
disable-model-invocation: true
---

# app-release — 앱 출시

사람이 부르는 절차다. 스토어 심사 제출과 일반 공개는 소유자의 명시적 지시 전까지 보류한다. 기존 Android 게이트를 우회하거나 승인을 생략하지 않는다. 정본:

- [앱 README](../../../app/app-dev/README.md) 「앱 출시 전 서버 선행 게이트」·「TestFlight」
- [Android CI와 Play 내부 테스트 CD](../../../docs/conventions/android-ci-cd.md)
- [앱 출시 검증과 운영 오류 감시](../../../docs/engineering/app-release-safety.md)
- [iOS dev TestFlight 러너](../../../docs/conventions/ios-testflight-dev-runner.md)
- [app-server-gate.py](../../../.github/scripts/app-server-gate.py)

## 1. 서버 선행·호환성 게이트와 현재 차단 상태

- `app-server-gate.py` 는 `deployment-status` 브랜치의 `prod-V2/app.json` 태그 커밋과 HEAD 를 비교해 `server/*/src/main/` 변경이 있으면 막고, release 의 최근 `prod-cd-V2.yml` 실행이 `completed`·`success` 가 아니어도 막는다. 이어서 `smoke/contracts/release_check.py` 가 `APP_COMPATIBILITY_RUN_ID`(main dev smoke 산출물)와 `prod-V2/app-proof.json`·실제 운영 API 응답을 대조한다.
- 로컬 `ota-update.sh`, 운영 `testflight.sh`, 로컬 Android 운영 빌드, Android CI 의 `server-gate` 잡이 이 검사를 부른다.
- **현행 iwinv 운영과의 차이(중요)**: AWS `prod-cd-V2.yml` 과 dev `cd-auto.dev-v2.yml` 은 현재 수동 비활성(`disabled_manually`)이며, 현행 iwinv R2 CD(`r2-cd.iwinv.yml`)는 `deployment-status`(`prod-V2/*`)를 갱신하지 않는다. 따라서 현재 `main` 에서는 기존 `prod-V2`/dev 호환성 게이트가 충족되지 않아 **Android 게시용 빌드·Play 내부 테스트 자동 게시와 로컬 출시 명령이 차단**된다.
- 이 보호를 임의로 무력화하거나 우회하지 않는다. 호환성 근거 체계가 정리되기 전에는 검증용 빌드와 사전 점검까지만 수행한다.
- 미리 보기: 출시할 커밋의 깨끗한 체크아웃에서 `python3 .github/scripts/app-server-gate.py` 를 돌린다. 백오피스 「출시 현황」은 이전 AWS V2 태그와 main의 차이만 보여 주므로 이 검사를 대신할 수 없다.

완료 조건: 게이트 상태(통과 또는 차단 사유)를 확인해 적었다.

## 2. iOS 운영 빌드 (TestFlight · 심사 및 공개 보류)

iOS 2.3.0부터 1.x와 같은 App Store 앱을 업데이트한다. App Store Connect ID는 `6774498679`이고 번들 ID는 `com.oneorthree.gromo`다. Fastfile의 `APP_ID`, Appfile의 `app_identifier`, Xcode의 Cattus 타깃이 이 번들 ID를 사용한다. 업로드 전 아카이브의 `CFBundleIdentifier`와 확장 타깃의 버전·빌드 번호를 대조한다.

1. 최신 main 의 깨끗한 워크트리를 만들고 `cd app/app-dev && npm ci` 를 돌린다.
2. 준비물을 둔다. 깨끗한 워크트리에는 gitignore 된 파일이 없다.
   - App Store Connect 키: `ios/fastlane/.env`(양식 `ios/fastlane/.env.example`) 또는 환경변수 `ASC_KEY_ID`·`ASC_ISSUER_ID`·`ASC_KEY_PATH`.
   - 푸시 설정 파일: `GROMO_IOS_CREDENTIALS_DIR` 가 레포 밖 폴더를 가리킨다. 그 아래 `dev/`·`prod/` 에 `GoogleService-Info.plist` 가 있다.
   - `AIRBRIDGE_APP_TOKEN`: 레포 변수와 같은 값이다. 없으면 Airbridge 설정 단계에서 빌드가 막힌다.
3. 셸의 `EXPO_PUBLIC_*` 를 모두 빼고 출시 값만 준다. 이미지 변수는 넣지 않는다.
   ```sh
   cd ios
   env $(env | sed -n 's/^\(EXPO_PUBLIC_[A-Za-z0-9_]*\)=.*/-u \1/p') \
     AIRBRIDGE_APP_TOKEN="$(gh variable get AIRBRIDGE_APP_TOKEN)" \
     EXPO_PUBLIC_API_URL=https://catus-api-v2.oneorthree.world EXPO_PUBLIC_APPLE_LOGIN_ENABLED=1 \
     ./testflight.sh
   ```
4. 버전 이름과 빌드 번호는 Fastfile 이 정한다. 버전 이름은 `app-*-ios-*` 태그 중 최대의 patch + 1(하한 pbxproj 값), 빌드 번호는 그 버전의 TestFlight 최대 + 1 이다. 업로드가 끝나면 Fastfile 이 그 커밋에 `app-<버전>-ios-<빌드>` 태그를 단다(GROMO-2731).
5. TestFlight 업로드와 App Store 심사 제출·일반 공개는 별도다. 심사 제출과 공개는 소유자의 명시적 결정 전까지 보류한다.

완료 조건: TestFlight 업로드가 끝났고, 빌드 번호와 빌드한 커밋(HEAD)을 적었다.

- `./testflight.sh --dev` 빌드는 dev V2(`oneorthree-v2.dev.mooo.com`)를 가리키지만 현재 dev Auto CD(`cd-auto.dev-v2.yml`)는 비활성 상태다.
- main 머지의 dev TestFlight 자동 업로드는 레포 변수 `IOS_DEV_RUNNERS` 가 없어 돌지 않는다.

## 3. Android (검증용·게시용 구분 · 심사 및 공개 보류)

- **검증용 AAB vs 게시용 AAB (`app-android-ci.yml`)**:
  - PR 은 CI/CD 계약 테스트만 돌고 AAB 를 만들지 않는다.
  - `main` push·수동 실행에서는 `server-gate`(`app-server-gate.py --android-build-plan`)가 범위를 정한다.
  - `prod-V2/app.json` 대비 서버 실행 코드 차이가 있거나 `APP_COMPATIBILITY_RUN_ID` 가 비어 있으면 **검증용 AAB**(`validation-build`)만 일회용 키로 빌드·검증하고 폐기한다. 심볼 업로드 키를 넘기지 않으며 CD 산출물도 남기지 않으므로 `app-android-cd.yml` 은 서명·게시를 건너뛴다.
  - 서버 선행과 호환성 검사를 모두 통과해야 **게시용 AAB**(`release AAB 빌드`)를 만들 수 있다. `main` push에서 `publish=true`인 경우에만 CD가 자동으로 재서명하고 Play internal 트랙에 올린다.
  - 수동 Android CI는 `publish=false`다. 게시 요청이 있으면 성공한 `main` CI의 게시용 산출물을 확인한 뒤 `app-android-cd.yml`을 `main`에서 별도로 실행한다. `ci-run-id`에 원본 CI 실행 번호를 지정하고 `play-internal` 환경의 승인과 서명·업로드 결과를 확인한다.
  - 배포 기록 조회 실패나 호환성 증거 불일치는 검증용으로 내리지 않고 CI 실패로 유지한다.
- Android CI·CD 는 AWS OIDC·Secrets Manager 를 제거했다. 공개 SDK 설정은 GitHub 변수 `POSTHOG_PROJECT_TOKEN`·`POSTHOG_REGION`, 서명·게시는 `play-internal` 환경 시크릿을 쓴다. 업로드 키 확인은 게시 없는 `play-signing-check.yml` 로 수행한다.
- Play internal 업로드와 Play 프로덕션 승격·스토어 심사·일반 공개는 별도다. 프로덕션 승격과 공개는 Play 콘솔에서 소유자 판단으로만 진행하며 기본 보류한다.
- 버전 이름(`app-*-android-*` 태그 최대의 patch + 1, 하한 `android/app/build.gradle`), `versionCode`, 수동 CD 실행은 [android-ci-cd.md](../../../docs/conventions/android-ci-cd.md) 를 따른다.

완료 조건: 검증용 빌드인지 게시용 CD 완료인지 구분해 기록하고, 게시 완료 시 버전 이름·versionCode 와 원본 Android CI 커밋을 적었다.

## 4. OTA

- `cd app/app-dev && ./scripts/ota-update.sh [--platform ios|android|all] "수정 내용 한 줄"`. 스크립트가 서버 선행 게이트를 먼저 부르고 `EXPO_PUBLIC_*` 를 스스로 비운다.
- runtimeVersion 이 같은 바이너리만 이 업데이트를 받는다(`app.config.js`).

완료 조건: 업데이트 발행이 끝났고 그 커밋(HEAD)을 적었다.

## 5. 출시 기록

스토어 업로드가 끝나면 출시한 커밋에 주석 태그를 단다. 1.x 의 `app-1.1.0-7` 과 같은 방식이다. Android CD(「앱 버전 태그」 잡)와 fastlane `beta` 는 이 태그를 스스로 단다. 아래는 그 자동 단계가 실패했을 때만 손으로 한다 — 다음 버전 계산이 이 태그에 기대므로 빠뜨리지 않는다.

```sh
gh api -H 'Accept: application/vnd.github.raw+json' 'repos/{owner}/{repo}/contents/prod-V2/app.json?ref=deployment-status' --jq .message
git tag -a app-<버전>-<ios|android>-<빌드> <커밋> -m "server: <운영 서버 태그 또는 iwinv 릴리스 식별자>"
git push origin refs/tags/app-<버전>-<ios|android>-<빌드>
```

- 참고: 위 `prod-V2/app.json` 은 기존 AWS 운영 V2 기록이다. iwinv 운영 기준 출시 기록을 남길 때는 실제 배포한 iwinv 커밋·슬롯·버전을 함께 확인한다.
- Jira fixVersion 은 앱 버전 축이다. 그 버전이 Jira 에 없으면 만든다.

완료 조건: `git ls-remote --tags origin 'app-*'` 에 새 태그가 있다.
