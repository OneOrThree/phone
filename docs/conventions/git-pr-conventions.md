# Git · PR 규약

브랜치·커밋·PR 제목·본문·담당자·라벨·리뷰·머지에 대한 **단일 정본**이다. 2026-09-15 에 최근 머지
60건의 실태(담당자=작성자 59건 · 라벨 정확히 1개 59건 · draft 0건)를 그대로 규칙으로 적었다.
루트 `CLAUDE.md`·`AGENTS.md` 와 `.claude/pr-gate.py` 훅은 이 문서를 가리키고, 어긋나면 이 문서가 맞다.

## 1. 브랜치

```
<area><type>/<kebab-slug>
```

지라 티켓은 없어도 된다(2026-12-07). 티켓이 있으면 슬러그 앞에 키를 붙여도 된다: `afix/GROMO-1637-focus-shield`.

| `<area>` | 범위 | 예 |
| --- | --- | --- |
| `b` | `server/**` 전체 — data-api · realtime · business-api · notification | `bfeat/chat-auth` |
| `a` | `app/**` | `afix/focus-shield` |
| (없음) | 횡단 — `.github/` · `.claude/` · `backoffice/` · `smoke/` · `assets-cdn/` · 루트 스크립트 · 여러 영역 동시 | `chore/conventions-and-gates` |
| `doc/` | `docs/**` 만 | `doc/readme-overhaul` (신규 PRD 는 `doc/prd-<기능>`, 수정은 `doc/fix-prd-<기능>`) |

`<type>` ∈ `feat` · `fix` · `refactor` · `chore`. 슬러그는 영문 kebab-case, 티켓 키를 붙이면 대문자.

- **코딩 전에 브랜치를 만든다.** `main` 에서 편집하지 않는다. `main` 은 통합 브랜치, `release` 는 배포 브랜치다.
- 새 브랜치는 **만드는 즉시 origin 에 push** 한다 (Claude Code 는 `.claude/settings.json` 훅이 자동으로 한다. 안 됐으면 `git push -u origin <branch>`).
- 스쿼시 머지라 스택 브랜치는 부모가 머지되면 충돌한다. 형제 PR 과 겹치면 `git merge origin/main` 머지 커밋으로 풀고 force push 는 쓰지 않는다.
- main 대상 PR 은 squash 로 머지한다. 에픽 피처 브랜치에 하위 PR 을 쌓을 때(`/epic-batch`)는 하위 PR 을 피처 브랜치에 merge commit 으로 머지한다 — squash 하면 그 위에 쌓인 하위 브랜치가 충돌한다.
- 브랜치 push 로 API 문서(gh-pages·Apidog)를 발행하는 것은 `bfeat/`·`bfix/`·`brefactor/` 뿐이다(`api-dog-generate.yml`). 서버 변경을 다른 접두로 하면 main 머지 전에는 그 브랜치의 문서가 나오지 않는다.

## 2. 커밋 · PR 제목

```
[TYPE] 한 줄 요약
[TYPE] GROMO-#### 한 줄 요약   ← 티켓이 있을 때
```

- `TYPE` ∈ `FEAT` · `FIX` · `CHORE` · `REFACTOR` — **4종 고정**. `[DOC]`, `[GROMO-####]`, `[GROMO-1/GROMO-2]` 같은 대체 표기는 쓰지 않는다. 티켓 키는 `[TYPE]` 뒤에 한 칸 띄워 하나만 쓴다. 문서 PR 은 `[CHORE]`.
- 스쿼시 머지라 **PR 제목이 곧 main 커밋 메시지**다. 티켓은 없어도 된다 — 티켓을 만들려고 작업을 멈추지 않는다.
- 한국어로 쓴다. 본문은 「무엇」보다 **「왜」**, 특히 판단이 갈렸던 지점.

## 3. PR 본문

`.github/pull_request_template.md` 의 섹션을 **이름 그대로** 쓴다:

| 섹션 | 언제 |
| --- | --- |
| `## Jira` | 티켓이 있을 때만 (없으면 삭제) — `- [GROMO-####](https://romance.atlassian.net/browse/GROMO-####)` |
| `## 변경 유형` | 항상 — FEAT / FIX / CHORE / REFACTOR |
| `## Summary` | 항상 — 무엇을 왜, 2~3줄 |
| `## 커밋 목록` | 항상 — `git log origin/main..HEAD --oneline` |
| `## Changes` | 항상 |
| `## 빌드/배포 영향` | `app/**` 변경이 있을 때만 (없으면 삭제) |
| `## DB 변경 (백엔드)` | 스키마 변경이 있을 때만 (없으면 삭제) — 마이그레이션 파일과 `schema.dbml` 을 같이 적는다 |
| `## 주의사항` | 리뷰어가 알아야 할 것이 있을 때만 (없으면 삭제) |

- Jira 링크 호스트는 `romance.atlassian.net` 이다.
- **claude.ai 세션 링크를 넣지 않는다.**

## 4. 티켓 참조

Jira 연동은 `GROMO-####` **전체 키**를 보고 PR 이력을 그 티켓에 붙인다. 그래서:

- 이 PR 이 **구현하는 티켓 하나만** 전체 키로 쓴다 (제목 + `## Jira`).
- 관련·참조 티켓은 **번호만** 쓴다 — 「티켓 455 에서 결정」. 전체 키를 쓰면 그 티켓에 엉뚱한 PR 이 붙는다.
- `pr-gate` 는 제목에 키가 있는 PR 에서만 본문 키를 검사한다. 키 없는 PR 도 참조는 번호만 쓴다.

## 5. 메타데이터 — 담당자 · 라벨 · draft

| 항목 | 규칙 |
| --- | --- |
| 담당자 | **PR 작성자 본인** (`gh pr create --assignee @me`) |
| 라벨 | **정확히 1개**, 제목 TYPE 과 대응(아래 표). `CHORE` 인데 어느 것도 맞지 않을 때만 없음. 새 라벨을 만들지 않는다 |
| reviewer | 필요하면 사람을 지정한다. 리뷰 봇은 없다(2026-12-07 제거) |

라벨은 제목의 `TYPE` 에서 결정한다:

| TYPE | 라벨 |
| --- | --- |
| `FEAT` | `enhancement` |
| `FIX` | `bug` |
| `REFACTOR` | `refactoring` |
| `CHORE` | **내용으로 택1** — `docs/**` 만 → `documentation` · CI·워크플로·스크립트·훅 → `workflow` · 테스트만 → `test` · 그 외 → 라벨 없음 |

`release:*` 라벨은 일반 개발 PR에는 붙이지 않는다. **`release` 대상 릴리스 PR**에는 `release:major` · `release:minor` · `release:patch` 중 하나를 추가할 수 있다. 릴리스 라벨은 TYPE 라벨과 별도로 허용하며 둘 이상 동시에 선택하지 않는다. AWS V2 발행(`prod-ci-V2.yml`)은 현재 비활성(`disabled_manually`)이며 재활성화돼도 이 라벨을 읽지 않고 patch만 올린다. 현행 iwinv 운영은 `main` 또는 `release`에서 선택한 `r2-ci.iwinv.yml` 실행과 `r2-cd.iwinv.yml` 실행의 커밋 SHA·슬롯을 일치시켜 수동 실행해 배포한다(`main`과 `release` 자체가 같은 SHA일 필요는 없으며, CI 성공만으로 배포 완료가 아니다. [파이프라인 지도](../engineering/pipeline-map.md)). 기존 AWS V2 태그(`catus-vX.Y.Z-V2`, `<역할>-vX.Y.Z-V2`) 규칙은 `docs/engineering/prod-v2-pipeline.md`의 「버전」을 따른다.

한 줄로:

```bash
gh pr create --assignee @me --label <라벨> --title "[TYPE] 요약" --body-file body.md
```

Claude Code 에서는 `.claude/pr-gate.py` 훅이 위 규칙을 어긴 `gh pr create` 를 거부한다 (사유를 돌려주고, 사용자 확인창은 뜨지 않는다). 담당자는 `@me` 그대로만, 라벨은 TYPE 과의 대응까지 검사하며, `--fill`·`--web`·`--body-file -`(제목·본문을 파일로 명시해야 검사가 된다)도 거부한다. 변수·서브셸이 든 값은 검사를 건너뛰지만, 따옴표가 깨진 명령과 `$'…'` 인용은 읽을 수 없으므로 거부한다.

## 6. 리뷰 루프

- 같은 저장소의 **head=`main`, base=`release`** 운영 승격은 `AGENTS.md`의 「main → release 운영 승격」을 따른다. 코드 리뷰 요청 대신 변경 요약 댓글을 확인한다. 아래 코드 리뷰 루프는 그 외 PR에 적용한다.
- 리뷰 봇(`@claude` 워크플로·codex)은 2026-12-07 에 머지 조건과 이 루프에서 뺐다. PR 을 연 뒤 봇을 부르지 않는다.
- 사람이 단 지적은 성격으로 처리한다:

| 지적 | 처리 |
| --- | --- |
| P1 · 동작이 깨짐 · 데이터 손실 · 계약 파괴 | 즉시 고친다 |
| P2 인데 **이 PR 자신의 계약**과 모순 (표가 본문과 다름 등) | 즉시 고친다 |
| 그 외 P2 | 스레드에 판단을 답글로 남기고 후속 작업으로 뺀다 |

- 지적을 반영하기 전에 **그 동작에 기대고 있던 것**부터 찾는다. 「막는다」가 아니라 「좁힌다」로 푼다.

## 7. 머지 조건

같은 저장소의 main → release 운영 승격은 코드 리뷰 판정 대신 `AGENTS.md`의 변경 요약을 확인한다. 적용 대상 CI 전부 통과와 `mergeStateStatus=CLEAN` 조건은 유지한다. 미해결 리뷰 스레드는 main 대상 PR에서 처리한 근거를 답글로 남기고 해결 처리한다 — `release` 브랜치 보호(2026-11-02 적용, [release 브랜치 보호](release-protection.md))가 대화 해결을 요구해, 스레드가 하나라도 남으면 머지가 막힌다. 아래 세 조건은 그 외 PR에 적용한다.

세 가지가 **같은 커밋**에서 동시에 성립해야 한다:

1. 미답변 루트 리뷰 스레드 **0**
2. CI **전부 통과** — 「실패 0」 ≠ 「전부 통과」. 대기·취소가 남아 있으면 아니다
3. `mergeStateStatus` = `CLEAN`

리뷰 봇 판정(codex·`@claude`)은 2026-12-07 에 조건에서 뺐다.

main 이 아닌 브랜치(에픽 피처 브랜치 등)를 대상으로 한 PR 에서는 서버·앱 CI 가 돌지 않는다 — 그 워크플로의 PR 트리거가 base `main`(일부는 `release`까지)만 받는다. 그래서 그 PR 의 「CI 전부 통과」는 상시 검사만 뜻한다. 통합 검증은 main 대상 에픽 PR 에서 다시 본다([PR 대상에 따른 서버 CI 정책](../engineering/pr-ci-policy.md)).

이 레포엔 정식 APPROVE 가 없다(모든 리뷰가 `COMMENTED`). 「승인받았다」는 표현은 쓰지 않는다.
머지와 GitHub 배포 환경 승인(`catus-production-iwinv` 등)은 소유자(사람)가 직접 한다. 소유자가 배치 머지를 명시적으로 위임한 경우에만 에이전트가 같은 커밋에서 세 조건을 확인하고 머지한다. 운영에 닿는 PR(백오피스 코드 `backoffice/**` `.md` 제외, 서버, 운영 워크플로, `release` 대상 등)은 위임에 그 PR 이 명시돼 있고 소유자 확인을 받은 경우에만 에이전트가 머지한다 — 현재 AWS `backoffice-cd.prod-V2.yml` 은 비활성(`disabled_manually`)이고 백오피스는 iwinv `r2-cd.iwinv.yml`(`role=backoffice`) 수동 배포지만, 재활성화 시 main 머지가 운영 배포를 부르므로 같은 보호를 유지한다. Claude Code 에서는 `.claude/prod-impact.py` 가 운영에 닿는 PR 의 `gh pr merge` 앞에서 확인을 받는다.
Flyway 마이그레이션 번호 순서 = 머지 순서다 (`out-of-order` 꺼져 있음).

## 8. git 실행 권한 (에이전트)

- `git add` · `commit` · `push` 는 **행동마다** 사용자 승인. 승인은 **하네스 권한 프롬프트**로 받는다 — 채팅에서 「커밋할까요?」 하고 묻지 않는다. 한 번의 승인은 다음 행동으로 이어지지 않는다.
- 예외: 새 브랜치의 **초기 push** 는 브랜치 생성의 일부다 (§1).
- `main` · `release` 에 직접 커밋·push 하지 않는다. force push 는 쓰지 않는다.
- **서버 작업은 `app/` 을 건드리지 않는다** (반대도 같다). 착수 전 `git diff --name-only origin/main | cut -d/ -f1 | sort -u` 로 최상위 경로를 확인한다.
- 리뷰 계수는 `gh api --paginate` 로 센다 — 30건 초과가 조용히 잘린다.

## 관련 문서

- `.github/pull_request_template.md` — 본문 골격
- `docs/conventions/jira-conventions.md` — 티켓 분류 4축
- `docs/conventions/jira-ticket-template.md` — 티켓 본문 양식과 생성 게이트
- `.claude/pr-gate.py` — `gh pr create` 훅 (Claude Code)
