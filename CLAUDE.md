# CLAUDE.md

Rules for Claude Code in this repository. They apply everywhere. A nested guide adds rules for its subtree and loads when you work there:

| Subtree | Nested guide |
| --- | --- |
| `app/app-dev/` | `app/app-dev/CLAUDE.md` (UI work: `app/app-dev/DESIGN.md`) |
| `server/data-api/` | `server/data-api/CLAUDE.md` |
| `server/realtime/` | `server/realtime/CLAUDE.md` |
| `backoffice/` | `backoffice/CLAUDE.md` → `backoffice/AGENTS.md` |

Before you change a server, read `server/<service>/README.md`: run commands, contracts and deploy notes live there.

## Product and words

Cattus is the app in which users, as cats, focus together on islands and grow their island with the fish they catch. This repository builds the mobile app, the four servers (Business API, Data API, Realtime, Notification) and the backoffice.

- Write with the terms in [CONTEXT.md](CONTEXT.md). Its `_Avoid_` lines list the old words.
- Keep identifiers that carry old names as they are (`GROMO-####`, `com.oneorthree.gromo`, `gromo_chat`, `catus-*`, code package `group`, …). CONTEXT.md lists them.
- 2.0 is the generation in development and production. Gromo 1.x is retired: its app code was removed from this repository on 2026-11-21 (GROMO-2906) and survives in the `OneOrThree/gromo` repository and in git history.

## Hard lines

Follow these in every task. An earlier approval, an open ticket or "keep going" does not lift them.

1. Start a production deploy only when the owner asks for that deploy. This covers running or rerunning iwinv R2 publish/deploy (`r2-ci.iwinv.yml`, `r2-cd.iwinv.yml`), legacy/disabled AWS V2 CDs (`prod-cd-V2`, `kafka-cd.prod-V2`, `redis-cd.prod-V2`, `backoffice-cd.prod-V2`), `app-android-cd`, and approving a production environment (`catus-production-iwinv`, `catus-production-V2`, `backoffice-production`). The owner handles GitHub environment approvals and PR merges directly unless explicitly delegated.
2. Keep load tests off AWS. Run no load, stress, limit or soak test against AWS or anything hosted there, from any machine, and create no test data for one (permanent since 2026-10-29). For performance work, use saved results, read-only logs and metrics, and isolated local runs.
3. Reach `main` and `release` only through PRs. Commit and push on your work branch only. Never force-push.
4. Use the active iwinv R2 manual CI/CD (`r2-ci.iwinv.yml`, `r2-cd.iwinv.yml`) for current production. The 7 AWS production V2 workflows (`prod-ci-V2`, `prod-cd-V2`, `kafka-ci.prod-V2`, `kafka-cd.prod-V2`, `redis-ci.prod-V2`, `redis-cd.prod-V2`, `backoffice-cd.prod-V2`) and dev Auto CD (`cd-auto.dev-v2`) are currently unused and `disabled_manually`. The 14 V1 workflows were removed; see the pipeline map.
5. Treat the production fingerprint inputs as production. Changing one byte under `.github/scripts/catus-plan.py` `SHARED` (`.github/actions/ci-jar/`, `.github/scripts/ci-jar.py`, `.github/scripts/catus-*`, `.github/scripts/v2/prod/catus-runtime-V2.py`, `.github/workflows/prod-ci-V2.yml`, `.github/workflows/be-gradle.yml`, `.dockerignore`, `server/gradle*`) rebuilds all four servers on AWS V2 if re-enabled, and shared build inputs (`be-gradle.yml`, `ci-jar`, `.dockerignore`, `server/gradle*`) also affect iwinv and dev builds. Change them only when the ticket is about them.
6. Treat a backoffice code merge as production-impacting. Currently `backoffice-cd.prod-V2` is `disabled_manually` and backoffice deploys manually via iwinv `r2-ci.iwinv.yml` + `r2-cd.iwinv.yml` (`role=backoffice`, separate from `data` host services) after `catus-production-iwinv` approval. There is no dev backoffice, and `backoffice-cd.prod-V2.yml` still keeps its `main` push trigger if re-enabled.

## Repository map

| Path | What it is |
| --- | --- |
| `app/app-dev/` | The 2.0 mobile app: React Native + Expo (TypeScript) with native iOS and Android projects. It calls Business API over HTTP and Realtime over `/ws/realtime`, and keeps local state on the device. Mock data runs only in demo and review modes. |
| `server/business-api/` | Public HTTP API of the app, including the screen bundles `/screens/*`. |
| `server/data-api/` | Product data and its rules. Business API calls it over `/internal/*`. |
| `server/realtime/` | STOMP chat and presence over WebSocket, with its own database `gromo_chat`. |
| `server/notification/` | Push notifications: takes notification events from Kafka and sends them through FCM. |
| `server/scripts/` | Compose files for local runs, the old dev VM and the Gromo 1.x production host (`server/scripts/README.md`). The V2 runtime files are in `server/scripts/v2/` (`dev/`, `prod/`); the rest of the V2 runtime lives in the Infra repository. |
| `server/observability/` | Monitoring settings: Prometheus, Grafana and Loki for the old dev VM, and Datadog. Production V2 Agents are managed by Infra; dev V2 has no running Agent. |
| `backoffice/` | Operators' web: notices, operators' letters, minimum app versions, the cat magazine, policies, release status. |
| `smoke/` | Server smoke cases. `ops-smoke.dev-v2` runs them after a dev V2 deploy. |
| `assets-cdn/`, `scripts/assets-cdn/` | Image CDN packs and their publisher (dev CDN only). |
| `loadtest/` | k6 harness for GCP runners. See `loadtest/README.md`. |
| `docs/` | Team docs. Index: [docs/README.md](docs/README.md). |
| `.github/` | Workflows and CI scripts. |
| `.claude/` | Hooks, commands and agents for Claude Code. |

Local-only, gitignored folders: `doc/` (owner's planning scratch), `logs/`, `server/data-api/docs/` except its `db/` folder, `app/app-dev/.docs/`. Put anything for teammates in `docs/`.

## Language

Write commit messages, PR text, code comments and docs in Korean. Keep code identifiers in English. `CLAUDE.md` files are in English.

## Git and PRs

The canon is [docs/conventions/git-pr-conventions.md](docs/conventions/git-pr-conventions.md). When this summary and the canon disagree, the canon wins.

- Create the branch before the first edit: `<area><type>/<slug>`. A Jira ticket is optional; when one exists you may put its key before the slug (`afix/GROMO-1637-focus-shield`). `b` = `server/**`, `a` = `app/**`, `doc/` = `docs/**` only, no prefix for cross-cutting work (`.github/`, `.claude/`, `backoffice/`, `smoke/`, `assets-cdn/`). The settings hook pushes a new branch when you create it.
- Title commits and PRs `[TYPE] 한 줄 요약`, with TYPE one of `FEAT`, `FIX`, `CHORE`, `REFACTOR`. When the PR implements a ticket, put its key right after the TYPE (`[FIX] GROMO-1637 …`). Write the body with the sections of `.github/pull_request_template.md`; `## Jira` only when there is a ticket.
- Get approval for each `git add`, `git commit` and `git push` through the permission prompt.
- Review bots (`@claude`, codex) were removed on 2026-12-07; do not call them on a PR.
- Merge only when the three merge conditions hold on the same commit. A person merges unless the owner delegated merging for the batch.
- A same-repository `main` → `release` promotion follows [AGENTS.md](AGENTS.md) 「main → release 운영 승격」.

Hooks in `.claude/settings.json` enforce part of this:

- `.claude/pr-gate.py` rejects a `gh pr create` that breaks the canon.
- `.claude/jira_gate.py` rejects a Jira ticket with a missing or vague 완료 조건 or 산출물.
- `.claude/prod-impact.py` warns when an edit reaches production, and asks before you merge a PR that reaches production or rerun a production CD.
- `permissions.ask` asks before production workflow dispatches.

## Jira

Tickets are optional: branches, commits and PRs do not need one. When you do create a ticket, the canon is [docs/conventions/jira-conventions.md](docs/conventions/jira-conventions.md) (classification, field ids) and [docs/conventions/jira-ticket-template.md](docs/conventions/jira-ticket-template.md) (body, creation gate).

- Give each task exactly one `도메인`. Epics take none.
- Create tickets with `/jira-assign` (one ticket) or `/jira-sync` (a whole PRD). Search for duplicates first.
- When the gate rejects a ticket, ask the user for the missing pieces in one AskUserQuestion. Do not invent them.
- To work on someone else's ticket, open a new ticket and link it in a comment.

## CI/CD

The map is [docs/engineering/pipeline-map.md](docs/engineering/pipeline-map.md): changed path → PR checks → after merge → production, plus workflows, environments and version axes. Read it before you change a workflow or plan a release. Facts to keep in mind:

- Active production is iwinv R2 manual CI/CD (`r2-ci.iwinv.yml` → `r2-cd.iwinv.yml`), runnable from `main` or `release` (`main` and `release` do not need the same SHA; the chosen CI run and CD run must match in commit SHA and `slot` `a`/`b`), with owner approval on `catus-production-iwinv`. R2 CI success only publishes images and is not deploy success; verify actual deploy via CD result, R2 `deployments/app/current-iwinv.json`, and live host images. Deploy `role=app` and `role=backoffice` separately; use `role=data` only for PostgreSQL/Kafka/Redis reconfiguration.
- AWS production V2 (7 workflows) and dev V2 Auto CD (`cd-auto.dev-v2.yml`) are currently unused and `disabled_manually`. Dev CI workflows still run on PR/push, but `main` does not auto-deploy to dev V2.
- `.github/scripts/app-server-gate.py` and `smoke/contracts/release_check.py` still check legacy `deployment-status` (`prod-V2/app.json`, `prod-V2/app-proof.json`), `prod-cd-V2.yml` on `release`, and dev smoke (`APP_COMPATIBILITY_RUN_ID`). iwinv deploys do not update `deployment-status`, so this gate blocks app release publishing until compatibility evidence is aligned. Do not weaken or bypass this gate or skip approvals.
- `release` is protected (since 2026-11-02): changes arrive only by PR, and every review conversation must be resolved before the merge.
- Android: `app-android-ci.yml` splits `main` builds into **validation-only AAB** (built with a throwaway key and discarded when server code differs from `prod-V2/app.json` or `APP_COMPATIBILITY_RUN_ID` is unset) vs **release AAB** (only when server-first and compatibility checks pass). `app-android-cd.yml` signs with `play-internal` secrets and uploads to Play internal only from a release AAB; AWS OIDC/Secrets Manager were removed (use GitHub vars `POSTHOG_PROJECT_TOKEN`/`POSTHOG_REGION` and `play-signing-check.yml`). Store review submission and public release remain held until explicit owner action.
- iOS: the dev TestFlight upload on `main` push is skipped (`IOS_DEV_RUNNERS` is unset); `ios/testflight.sh --dev` points at `oneorthree-v2.dev.mooo.com` (currently unused dev V2). Store review and public release are held until owner decision.
- iwinv production secrets live in GitHub environment `catus-production-iwinv` (`CATUS_PROD_ENV_JSON`, etc.) and host infra (`deploy-iwinv.py`). Legacy dev V2 env filters (`.github/scripts/write-compose-env.py`, `.github/scripts/v2/dev/dev-env-V2.py`, tested by `.github/scripts/test_config_contract.py`) and AWS V2 (`OneOrThree/cattus-infra` `prod/catus-v2/runtime/env_writer-V2.py`) remain in the repo for those unused environments.

The old `gromo-dev-app` VM, disk and runner registration were deleted on 2026-11-02. The V2 build runner remains.

## Key docs

- [CONTEXT.md](CONTEXT.md): glossary.
- [docs/README.md](docs/README.md): index of PRDs (`docs/prd/fishcat/` = 2.0, `docs/prd/gromo/` = 1.x), architecture, engineering records.
- `docs/conventions/`: team rules. Git and PRs, Jira, API errors, backend layering, date axis, outbox events, server CI, Android CI/CD, iOS dev TestFlight runner, release protection.
- `server/data-api/docs/db/schema.dbml`: the tracked DB schema. Add a new Flyway file to `server/data-api/src/main/resources/db/v0/` as the highest number + 1; `db/migration` is frozen history. Details: `server/data-api/CLAUDE.md` 「Database changes」.
