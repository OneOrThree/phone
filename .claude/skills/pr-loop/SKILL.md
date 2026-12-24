---
name: pr-loop
description: PR 을 열 때, 리뷰 지적을 처리할 때, 머지해도 되는지 판단할 때 쓴다. 감시 절차와 머지 3조건 판정 스크립트가 있다.
---

# pr-loop — PR 머지 루프

규칙(브랜치·제목·본문·라벨·머지 조건·지적 처리 표)의 정본은 [git-pr-conventions.md](../../../docs/conventions/git-pr-conventions.md)다. 이 스킬은 그 규칙을 돌리는 절차와 판정 도구만 담는다. 같은 저장소의 main → release 승격 PR 은 이 루프를 쓰지 않는다. 사람이 `/prod-release` 로 진행한다.

리뷰 봇(@claude·codex)은 2026-12-07 에 머지 조건에서 뺐다. PR 을 연 뒤 봇을 부르지 않는다.

## 도구

둘 다 조회만 한다. 저장소는 이 체크아웃의 `gh` 기본 저장소다.

- `python3 .claude/skills/pr-loop/scripts/pr_state.py <번호>` — 머지 3조건을 head 커밋 하나에서 판정한다. 세 줄이 모두 `OK` 면 exit 0, 하나라도 `NO` 거나 조회가 실패하면 exit 1. 요약 줄에 head 전체 SHA 가 있다.
- `python3 .claude/skills/pr-loop/scripts/pr_state.py --watch <목록 파일>` — 목록의 PR 을 90초마다 보고, 상태가 바뀐 PR 만 한 줄 낸다. 머지·닫힘은 한 번 알리고 목록에서 뺀다. 목록이 비면 끝난다.

## 절차

1. **연다.** 정본 「메타데이터」 절의 `gh pr create` 한 줄로 연다. 완료 조건: `gh pr view <번호> --json isDraft,assignees,labels` 가 담당자 본인·정본 표와 맞는 라벨을 보인다.
2. **같은 턴에 감시를 건다.** 저장소 밖 임시 파일(세션 스크래치패드 등)에 번호를 한 줄 적는다. Monitor 로 `python3 .claude/skills/pr-loop/scripts/pr_state.py --watch <그 파일>` 을 `timeout_ms` 1800000 으로 돌린다. 만료 알림이 오면 같은 명령으로 다시 건다. 완료 조건: 그 PR 의 첫 상태 줄이 왔다.
3. **사람의 지적을 처리한다.** 상태 줄의 ① 이 `NO` 면 `gh api --paginate repos/{owner}/{repo}/pulls/<번호>/comments` 로 지적을 읽는다. 처리는 정본 「리뷰 루프」의 표를 따른다. 지적마다 그 스레드에 답글을 단다 — 고쳤으면 고친 커밋을, 고치지 않으면 판단을 적는다. 완료 조건: 상태 줄의 ① 이 `OK(0건)` 이다.
4. **판정한다.** `pr_state.py <번호>` 를 돌린다. 완료 조건: exit 0 이고, 출력 네 줄을 보고에 붙였다.
5. **머지는 소유자(사람)가 직접 한다.** 소유자가 해당 배치를 명시적으로 위임한 경우에만 에이전트가 4의 head 로 고정해 머지한다: `gh pr merge <번호> --squash --match-head-commit <요약 줄의 head SHA>`. 운영에 닿는 PR(서버·백오피스·운영 워크플로·앱 배포 입력·`release` 대상)이면 `.claude/prod-impact.py` 가 확인창을 띄우며, 소유자의 명시적 확인 없이 머지하지 않는다. 완료 조건: 감시 줄이 `MERGED … — 목록에서 뺐다` 를 냈다.

## 함정

- 세 조건은 같은 커밋에서 동시에 성립해야 한다. push 하면 ②·③ 을 다시 판정한다.
- `gh api` 목록은 30건에서 잘린다. 지적은 `--paginate` 로 읽는다.
- ③ `UNKNOWN` 은 GitHub 가 병합 가능성을 계산하는 중에도 나온다. 열린 PR 이면 잠시 뒤 다시 본다. 머지된 PR 은 늘 `UNKNOWN` 이다.
- base 가 main 이 아닌 PR(에픽 피처 브랜치 등)에서는 서버·앱 CI 가 돌지 않는다. 그 PR 의 ② 는 상시 검사만 본다([PR 대상에 따른 서버 CI 정책](../../../docs/engineering/pr-ci-policy.md)).
- 스크립트 한계: 리뷰 스레드와 CI 검사는 100개까지 본다. 넘으면 NO 로 알린다.
