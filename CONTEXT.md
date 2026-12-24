# Cattus

이 저장소는 Cattus의 모바일 앱, 서버 4종, 백오피스를 만든다. Cattus는 고양이가 된 사용자들이 섬에서 함께 집중하고, 낚은 물고기로 섬을 키우는 앱이다.

## 제품·이름

**Cattus**:
이 제품의 이름이다. 문장에서 제품을 가리킬 때 쓴다.
_Avoid_: Catus, GroMo, Gromo, fishcat, focuscat, 같이숲(모두 2.0 제품을 가리킬 때)

**집중할고양 · cattus**:
홈 화면에 보이는 앱 이름이다. 한국어는 집중할고양, 그 밖의 언어는 cattus다. 영어 앱 화면의 브랜드 문구는 Focus Cat이다.

**앱**:
사용자가 설치하는 iOS·Android 모바일 앱이다. 문서의 「앱」은 이것만 가리킨다.

**2.0**:
지금 개발하고 운영하는 Cattus 세대다. Gromo 1.x 다음 세대다.

**Gromo 1.x**:
2.0 전의 동결된 앱이다. 스토어 1.1.0까지 나갔고, 2.0 기능을 넣지 않는다.

**바꾸지 않는 식별자**:
제품 이름이 바뀌기 전의 이름이 남은 식별자다. 문장의 제품명과 달라도 그대로 둔다: `GROMO-####`, Jira 프로젝트 키 `GROMO`, 스토어 앱 `com.oneorthree.gromo`(Android, iOS 는 2.3.0 부터 App Store id6774498679), 이전 iOS 번들 `com.oneorthree.focuscat`(스토어 미공개), scheme `gromo`, slug `focuscat`, `gromo_chat`, `gromo-dev-app`, `gromo/dev/env`, `docs/prd/fishcat/`, `catus-*` 호스트·태그·시크릿·버킷, 코드 패키지 `group`.

## 섬과 주민

**섬**:
주민이 함께 집중하고 물고기를 모아 건물을 짓는 공동 공간이다. 코드: `islands`·`group`.
_Avoid_: 그룹(옛 이름)

**주민**:
섬에 가입한 사용자다. 건물 안 화면에서는 이웃이라고도 쓴다. 코드: `group_members`·`MEMBER`.
_Avoid_: 그룹 멤버, 멤버

**섬장**:
섬을 관리하는 주민이다. 섬마다 한 명이고, 위임하면 다른 주민이 섬장이 된다. 코드: `OWNER`·`host`.
_Avoid_: 방장(PRD에 남은 옛 말)

**방문자**:
가입하지 않은 섬을 구경하는 사용자다. 화면에는 「구경 중」으로 보인다.

**고양이**:
사용자가 섬과 바다에서 보이는 모습이다. 털색 여섯 가지 중 하나를 고른다. 코드: `catColor`.
_Avoid_: 캐릭터, 그로몬

**꾸미기**:
고양이에게 입히는 옷과 장신구다. 사용자가 가진 꾸미기는 보유품이다. 코드: `/me/appearance`·`/me/inventory`·`owned_products`.
_Avoid_: 인벤토리

**우리 섬 채팅방**:
같은 섬 주민 모두가 쓰는 단체 채팅이다. 코드: `/islands/{id}/messages`·DB `gromo_chat`.
_Avoid_: 그룹 채팅, 섬 편지방

**메인 섬**:
사용자가 대표로 정한 소속 섬이다. 화면에서는 대표 섬이라고도 쓴다. 코드: `user_main_islands`.

**현재 섬**:
가입한 섬 가운데 지금 들어가 있는 섬이다. 현재 섬을 바꿔도 메인 섬은 그대로다. 코드: `current_island_id`.

**초대 코드 · 초대 링크**:
섬에 사람을 들이려고 공유하는 코드와 링크다. 코드: `group_invite_links`.
_Avoid_: 그룹 초대 링크

**몽돌 · 펠리컨 · 강아지**:
안내를 맡은 NPC다. 몽돌은 튜토리얼, 펠리컨은 우체통과 잡지 배달, 강아지는 상점을 맡는다.

## 집중과 항해

**집중**:
시간을 재며 공부나 일에 몰두하는 일이다. 낚시섬에서 하는 집중과 먼바다에서 하는 항해가 있다. 코드: `/focus-sessions`.

**낚시섬**:
섬 주민이 함께 낚시하며 집중하는 섬이다. 여기서 집중한 시간만큼 물고기를 낚는다. 코드: kind `ISLAND`.
_Avoid_: 집중섬

**휴식하기**:
집중을 잠시 멈추고 모닥불 곁에서 쉬는 일이다. 쉬는 동안은 집중 시간과 물고기가 늘지 않는다. 코드: `/pause`·`PAUSED`.
_Avoid_: 화톳불(→ 모닥불)

**항해**:
뗏목을 타고 먼바다에서 하는 집중이다. 도착하면 「섬에 내리기」로 목적지 섬에 내린다. 코드: `POST /focus-sessions/sea`·kind `SEA`.

**먼바다**:
섬 밖의 바다다. 항해 중이거나 표류 중인 고양이가 여기 있다.

**뗏목**:
모든 사용자가 같은 모양으로 가진 배다. 섬과 바다를 오갈 행선지도 뗏목에서 고른다. 코드: 화면 `boat`·`/screens/raft`.

**한마디**:
고양이가 남기는 짧은 한 줄이다. 먼바다 뗏목 위 말풍선과 방명록 글에 쓴다. 코드: `sea_remarks`(먼바다).

**응원**:
같은 섬에서 집중 중인 주민에게 이모티콘을 보내는 일이다.

**스크린타임**:
폰 사용 시간 측정이다. 사용자가 측정 앱으로 고른 앱의 사용 시간을 잰다. 코드: `screen_time_observations`·`/me/screen-time`.

**허용 앱**:
집중하는 동안에도 쓰도록 고른 앱이다. iOS는 집중 중에 허용 앱 밖의 앱을 막는다. 앱 복귀를 지원하는 Android 빌드는 사용자의 접근성 동의·권한과 유효한 집중 확인이 있을 때 비허용 앱에서 Cattus로 돌아오게 한다.

**AI 집중 측정**:
낚시섬에서 카메라로 손과 공부 도구를 확인해 인증 시간을 재는 선택 기능이다. 화면 스위치 이름은 AI집중측정이다. 코드: i18n `verification`.

## 물고기와 건설

**물고기**:
Cattus의 유일한 재화다. 집중한 섬의 섬 통장에 쌓이고, 마리로 센다. 코드: `village_points`.
_Avoid_: 코인, 재화(물고기를 가리킬 때), 마을 포인트, 개인 물고기

**섬 통장**:
섬이 가진 물고기 잔액이다. 주민 개인 지갑은 없다. 코드: `island_wallets`.
_Avoid_: 지갑, 개인 지갑

**황금 물고기**:
두 명 이상이 함께 집중할 때 확률로 낚이는 특별한 물고기다. 낚으면 섬 통장에 한꺼번에 많은 물고기가 들어온다. 코드: 열 `golden_fish`.
_Avoid_: 금물고기

**건물**:
섬 통장의 물고기로 짓는 섬의 시설이다. 마을회관·게시판·축음기·도서관·우체통·전망대·상점 7종이다. 코드: `construction_buildings`(`hall`·`board`·`gram`·`library`·`mail`·`tower`·`shop`).

**건설하기**:
섬장이 고른 다음 건물을 섬 물고기로 짓기 시작하는 일이다. 짓는 동안은 공사 중, 다 지으면 완공이다.

**청사진**:
다음에 지을 건물의 목표 물고기와 모인 물고기를 보여 주는 게시판의 설계도다.

**마을회관**:
섬의 첫 건물이다. 건설 목표를 정하고, 공동 가계부를 보고, 주민과 섬을 관리하는 곳이다. 코드: `hall`.
_Avoid_: 회관(PRD·DB 표시명)

**공동 가계부**:
섬 통장의 적립·사용 내역을 보는 마을회관의 장부다. 코드: `/islands/{id}/resources/ledger`.

**게시판**:
섬장의 공지, 퀘스트, 청사진, 방명록을 보는 건물이다. 코드: `/notices`·`group_announcements`.
_Avoid_: 그룹 공지

**방명록**:
주민과 방문자가 섬에 남기는 한마디 목록이다. 코드: `/islands/{id}/guestbook`.

**퀘스트**:
섬장이 게시판에 여는 섬 공동 목표다. 시간대 집중 퀘스트와 하루 폰 사용 퀘스트가 있고, 화면에는 오늘 퀘스트·일일 퀘스트로 보인다. 코드: `island_quests`(`type=focus|screen`).
_Avoid_: 섬 퀘스트(PRD 말), 챌린지(퀘스트를 가리킬 때)

**상점**:
섬 물고기로 꾸미기를 사는 건물이다. 강아지가 주인이다. 코드: `shop`.

**축음기**:
섬 물고기로 산 음악을 낚시섬에서 함께 트는 장치다. 코드: `gram`·`playback`.
_Avoid_: 방송기(PRD·DB 표시명)

**도서관**:
주민의 집중·폰 사용 기록을 일기장으로 보는 건물이다. 내 일기장과 이웃 일기장이 있다. 코드: `library`·`/screens/library`.
_Avoid_: 통계, 회관 기록

## 섬 밖

**전망대**:
다른 섬들과의 주간 순위를 보고 섬 이름을 검색하는 건물이다. 코드: 건물 `tower`, 앱 화면 `observatory`.
_Avoid_: 타워

**주간 순위**:
섬끼리 겨루는 한 주 단위 순위다. 전망대에서 본다. 코드: `GET /rankings/islands`·`island_weekly_focus`.

**망원경**:
뗏목에서 보는, 지금 항해해 갈 섬 목록이다. 목록은 시간대마다 바뀐다. 코드: `/me/telescope`.

**망원경에 넣기**:
전망대나 고양이 잡지에서 고른 섬을 망원경 목록에 고정하는 일이다. 잡지에서 넣은 섬에는 「찜」 표시가 붙는다. 코드: `telescope_pins`.

**고양이 잡지**:
매일 아침 7시에 새 호가 나오는 섬 홍보지다. 제호는 「냐옹」이다. 코드: `/me/magazine`.
_Avoid_: 매거진

**섬 홍보**:
섬장이 고양이 잡지에 싣는 자기 섬 소개 칸이다. 코드: `island_promotions`.

**우체통**:
친구 편지, 섬 시스템 편지, 고양이 잡지를 받는 건물이다. 코드: 건물 `mail`·`/letters`.
_Avoid_: post-office

**운영진의 편지**:
운영진이 게시한 개발자 공지를 앱을 켠 사용자에게 한 번 편지로 보이는 것이다. 지난 공지는 설정의 개발자 공지 목록에 있다. 코드: `/me/developer-notices`.

**친구**:
요청을 보내고 수락해 맺은 사용자 관계다. 친구에게 편지를 보내고, 친구의 오늘 집중 시간을 본다. 코드: `/friends`.

## 서버

**서버 4종**:
Business API, Data API, Realtime, Notification을 함께 부르는 말이다. 운영 V2에서는 한 묶음으로 발행하고 태그 하나를 붙인다.
_Avoid_: 앱, 앱 4종(서버 묶음을 가리킬 때. `prod-V2/app.json`·`--role app` 같은 식별자의 app은 그대로 둔다)

**Business API**:
모바일 앱의 공개 HTTP API를 맡는 서버다. 화면 묶음 응답 `/screens/*`도 여기서 만든다. 코드: `server/business-api`.
_Avoid_: BFF(화면 묶음 응답만 가리킨다), satellite·위성(문서마다 가리키는 서버가 다르다)

**Data API**:
섬·집중·물고기 같은 제품 데이터와 그 규칙을 가진 서버다. Business API가 내부 API로 부른다. 코드: `server/data-api`.

**Realtime**:
웹소켓(STOMP)으로 채팅과 접속 상태를 실시간으로 나르는 서버다. 자기 DB `gromo_chat`을 쓴다. 코드: `server/realtime`.

**Notification**:
푸시 알림을 보내는 서버다. Kafka로 받은 알림 사건을 처리한다. 코드: `server/notification`.
_Avoid_: satellite·위성(문서마다 가리키는 서버가 다르다), 알림 위성

**백오피스**:
운영진이 공지·출시 현황·운영 설정을 다루는 관리 웹이다. 코드: `backoffice`.

## 환경

**dev V2**:
GCP VM 3대(`catus-dev-v2-app`·`catus-dev-v2-data`·`catus-dev-v2-redis`)로 구성한 개발 환경이다. 현재 `cd-auto.dev-v2.yml`이 수동 비활성(`disabled_manually`)이라 미사용 상태이며 main을 자동 배포하지 않는다(dev CI 검사는 PR·push에서 계속 돈다). Datadog에는 보고하지 않는다.
_Avoid_: dev, 개발 서버(단독으로 쓰면 옛 dev VM과 섞인다)

**옛 dev VM**:
dev V2 전에 쓰던 개발 서버 VM `gromo-dev-app`이다. 주소는 `oneorthree.dev.mooo.com`이었다. 2026-11-02에 VM·디스크·GitHub 러너 등록을 삭제했다(`docs/engineering/dev-v2-pipeline.md:11`). 삭제 전에는 `dev` 라벨 러너를 겸했고 Datadog의 `env:dev`는 이 VM이었다. 지금 `env:dev`로 보이는 로그는 옛 기록이다.

**운영 iwinv**:
iwinv 서울(x86-64) `app`·`data` 호스트와 Cloudflare R2(`cattus-releases` 2슬롯 `a`·`b`), Tailscale 사설망으로 운영하는 지금의 운영 환경이다. 공개 주소는 `catus-api-v2.oneorthree.world`·`backoffice-v2.oneorthree.world`다. `main` 또는 `release`에서 선택한 `r2-ci.iwinv.yml`과 `r2-cd.iwinv.yml` 실행의 커밋 SHA·슬롯을 일치시켜 수동 실행하고(`main`과 `release` 자체가 같은 SHA일 필요는 없다) `catus-production-iwinv` 소유자 승인을 거쳐 배포한다. R2 CI 성공은 발행 완료일 뿐 배포 성공이 아니며, `deployment-status` 브랜치는 갱신하지 않고 R2 `deployments/app/current-iwinv.json`과 실서버 이미지로 실제 반영을 확인한다.

**운영 V2**:
AWS EC2 4대(`catus-prod-V2` 등)로 구성했던 이전 운영 환경이다. iwinv 운영 전환 뒤 현재 미사용이며 관련 워크플로 7종이 수동 비활성(`disabled_manually`)이다. 다만 기존 앱 출시 게이트(`app-server-gate.py`·`release_check.py`)와 백오피스 출시 현황은 아직 이 환경의 `deployment-status` 기록(`prod-V2/*`)과 `prod-cd-V2.yml` 실행을 참조한다.
_Avoid_: prod, 운영(단독으로 쓰면 운영 V1·운영 iwinv와 섞인다)

**운영 V1**:
운영 V2 전의 Catus 운영 스택이다(EC2 `catus-prod`). 배포 워크플로는 꺼졌고, 운영 DB `catus-prod-db`는 운영 V2와 같이 쓴다.

**Gromo 1.x 운영**:
동결된 Gromo 1.x 앱이 쓰는 운영 서버다(`gromo-prod`). Cattus 운영과 분리돼 있다.

## 버전

**버전 축**:
앱 버전, 빌드 번호, runtimeVersion, 서버 태그, Flyway 번호처럼 따로 오르는 번호 체계다. 숫자 크기로 최신을 판단하지 않는다. 축이나 세대가 다르면 큰 번호가 옛 것이기도 하다.

**앱 버전**:
스토어에 보이는 모바일 앱의 마케팅 버전이다. iOS는 `CFBundleShortVersionString`, Android는 `versionName`이다.

**빌드 번호**:
같은 앱 버전 안에서 스토어 업로드를 가르는 정수다. iOS는 `CFBundleVersion`, Android는 `versionCode`다.

**runtimeVersion**:
OTA 업데이트와 네이티브 바이너리의 호환 표시다. 값이 같은 바이너리만 같은 OTA 업데이트를 받는다.

**서버 태그**:
운영 V2에 발행한 서버 4종 묶음의 git 태그다. 형식은 `catus-vX.Y.Z-V2`다. Kafka·Redis·백오피스는 `kafka-vX.Y.Z-V2` 같은 자기 태그를 쓴다.
_Avoid_: 앱 버전, Catus V2 앱 버전(서버 태그를 가리킬 때)

**파이프라인 V1 · V2**:
CI/CD 세대 이름이다. V2는 dev V2와 AWS 운영 V2에 쓰던 파이프라인이다. 현재 dev V2의 CI는 유지하고 자동 배포와 AWS 운영 V2 발행·배포는 중단했다. 현행 운영은 iwinv R2 수동 CI/CD를 쓴다. V1은 옛 dev VM과 운영 V1에 쓰던 파이프라인이다.
_Avoid_: 단독 「V2」(파이프라인 세대·제품 2.0·Flyway V2·호스트 이름이 섞인다)

**Flyway 번호**:
DB 스키마 변경 파일의 순번이다. 서비스와 폴더마다 따로 센다. data-api는 `db/v0`이 현행이고 `db/migration`은 동결된 과거 기록이라, `db/v0`의 번호가 작아도 `db/migration`의 어느 번호보다 새것이다.

## 2.0 에 없는 개념

**챌린지 · 내기**:
2.0에는 없다. 참가비를 걸던 그룹 챌린지는 테이블째 은퇴했다. 퀘스트는 챌린지의 후신이 아닌 별개 기능이다.

**리그 · 주민 순위**:
2.0에는 없다. 순위는 전망대의 섬 주간 순위 하나다.

**코인**:
2.0에는 없다. 재화는 섬 통장의 물고기 하나다.

**캐릭터 생성**:
2.0에는 없다. 사용자는 털색을 고른 고양이로 나온다.

**친구 핀**:
2.0에는 없다. 핀은 망원경에 섬을 넣는 일만 가리킨다.

**배 종류**:
2.0에는 없다. 모든 사용자가 같은 기본 뗏목을 탄다.

**봇 · 태그 · 직업 · 뽀모도로 · 연속 기록**:
2.0에는 없다. V0 전환에서 관련 테이블을 은퇴시켰다.
