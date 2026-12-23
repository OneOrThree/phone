"""pr_state 판정을 고정 응답(fixtures/pr1545.json)으로 확인한다. 네트워크를 쓰지 않는다.

    python3 -m unittest discover -s .claude/skills/pr-loop/scripts -v
"""
import copy
import io
import json
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

import pr_state

FIXTURE = json.loads((Path(__file__).with_name("fixtures") / "pr1545.json").read_text(encoding="utf-8"))
HEAD = "514c352b4b690e7bb6d1eea92e6a904f4420f72e"


def world():
    """머지된 PR #1545 — 검사 13개 통과, UNKNOWN."""
    return copy.deepcopy(FIXTURE["graphql"])


def row(rows, mark):
    return next(r for r in rows if r[0].startswith(mark))


class Captured(unittest.TestCase):
    def test_merged_pr_has_two_ok_and_unknown_merge_state(self):
        pr = world()
        rows = pr_state.judge(pr)
        self.assertEqual([ok for _, ok, _ in rows], [True, True, False])
        self.assertEqual(row(rows, "②")[2], "통과 13/13")
        self.assertEqual(row(rows, "③")[2], "UNKNOWN")
        self.assertEqual(pr_state.report(1545, pr, rows)[-1], "PR #1545 MERGED → main · head %s · 2/3" % HEAD)


class Threads(unittest.TestCase):
    def thread(self, resolved, last_author, path="a.py"):
        return {"isResolved": resolved, "path": path, "comments": {"nodes": [{"author": {"login": last_author}}]}}

    def test_reviewer_last_word_is_unanswered(self):
        pr = world()
        pr["reviewThreads"]["nodes"] = [self.thread(False, "chatgpt-codex-connector", "app/x.ts"),
                                        self.thread(False, "pr-author"), self.thread(True, "chatgpt-codex-connector")]
        label, ok, detail = row(pr_state.judge(pr), "①")
        self.assertFalse(ok)
        self.assertEqual(detail, "1건 — app/x.ts")

    def test_author_reply_or_resolution_answers(self):
        pr = world()
        pr["reviewThreads"]["nodes"] = [self.thread(False, "pr-author"), self.thread(True, "someone")]
        self.assertTrue(row(pr_state.judge(pr), "①")[1])

    def test_more_than_hundred_threads_is_not_ok(self):
        pr = world()
        pr["reviewThreads"]["pageInfo"]["hasNextPage"] = True
        self.assertFalse(row(pr_state.judge(pr), "①")[1])


class Checks(unittest.TestCase):
    def ci(self, nodes, more=False):
        pr = world()
        contexts = pr["commits"]["nodes"][0]["commit"]["statusCheckRollup"]["contexts"]
        contexts["nodes"], contexts["pageInfo"]["hasNextPage"] = nodes, more
        return row(pr_state.judge(pr), "②")

    def run_(self, status, conclusion=None, name="build"):
        return {"__typename": "CheckRun", "name": name, "status": status, "conclusion": conclusion}

    def test_waiting_failed_cancelled_are_not_all_passed(self):
        label, ok, detail = self.ci([self.run_("COMPLETED", "SUCCESS"), self.run_("IN_PROGRESS")])
        self.assertFalse(ok)
        self.assertEqual(detail, "통과 1/2 · 대기 1")
        label, ok, detail = self.ci([self.run_("COMPLETED", "FAILURE", "lint"), self.run_("COMPLETED", "CANCELLED", "test")])
        self.assertFalse(ok)
        self.assertEqual(detail, "통과 0/2 · 실패 lint=FAILURE, test=CANCELLED")

    def test_neutral_skipped_and_status_contexts(self):
        nodes = [self.run_("COMPLETED", "NEUTRAL"), self.run_("COMPLETED", "SKIPPED"),
                 {"__typename": "StatusContext", "context": "ext", "state": "SUCCESS"}]
        self.assertTrue(self.ci(nodes)[1])
        self.assertFalse(self.ci([{"__typename": "StatusContext", "context": "ext", "state": "PENDING"}])[1])
        self.assertFalse(self.ci([{"__typename": "StatusContext", "context": "ext", "state": "ERROR"}])[1])

    def test_no_checks_or_too_many_is_not_ok(self):
        self.assertFalse(self.ci([])[1])
        self.assertFalse(self.ci([self.run_("COMPLETED", "SUCCESS")], more=True)[1])
        pr = world()
        pr["commits"]["nodes"][0]["commit"]["statusCheckRollup"] = None
        self.assertFalse(row(pr_state.judge(pr), "②")[1])


class Watch(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "prs.txt"
        self.states = {}

    def tearDown(self):
        self.tmp.cleanup()

    def look(self, n):
        if self.states[n] == "error":
            raise RuntimeError("HTTP 502")
        pr = world()
        pr["state"], pr["mergeStateStatus"] = self.states[n], "CLEAN" if self.states[n] == "OPEN" else "UNKNOWN"
        return pr, pr_state.judge(pr)

    def test_prints_changes_once_and_drops_merged(self):
        self.path.write_text("#1 2\n2\n", encoding="utf-8")
        self.states = {1: "OPEN", 2: "MERGED"}
        last = {}
        lines = pr_state.watch_once(self.path, last, self.look)
        self.assertEqual(len(lines), 2)
        self.assertTrue(lines[0].startswith("#1 OPEN 3/3 · ①OK(0건) ②OK(통과 13/13) ③OK(CLEAN)"))
        self.assertTrue(lines[0].endswith("→ 3조건 충족"))
        self.assertTrue(lines[1].endswith(" — 목록에서 뺐다"))
        self.assertEqual(pr_state.read_list(self.path), [1])
        self.assertEqual(pr_state.watch_once(self.path, last, self.look), [])      # 바뀐 것이 없으면 조용하다
        self.states[1] = "error"
        self.assertEqual(pr_state.watch_once(self.path, last, self.look), ["#1 조회 실패 — HTTP 502"])
        self.assertEqual(pr_state.watch_once(self.path, last, self.look), [])      # 같은 오류는 한 번만
        self.states[1] = "CLOSED"
        self.assertEqual(len(pr_state.watch_once(self.path, last, self.look)), 1)
        self.assertEqual(pr_state.read_list(self.path), [])

    def test_watch_ends_when_list_is_empty(self):
        self.path.write_text("", encoding="utf-8")
        out = io.StringIO()
        with redirect_stdout(out):
            self.assertEqual(pr_state.watch(self.path, sleep=self.fail), 0)
        self.assertEqual(out.getvalue(), "감시할 PR 이 없다 — 끝낸다\n")
        self.assertEqual(pr_state.read_list(Path(self.tmp.name) / "missing.txt"), [])


class Main(unittest.TestCase):
    def test_exit_codes(self):
        real, out = pr_state.look, io.StringIO()

        def missing(n):
            raise RuntimeError("HTTP 404")
        try:
            with redirect_stdout(out), redirect_stderr(out):
                pr_state.look = missing
                self.assertEqual(pr_state.main(["1"]), 1)                    # 조회 실패
                pr_state.look = lambda n: (world(), pr_state.judge(world()))
                self.assertEqual(pr_state.main(["1545"]), 1)                 # ③ UNKNOWN
                pr_state.look = lambda n: self.clean()
                self.assertEqual(pr_state.main(["#1545"]), 0)
                self.assertEqual(pr_state.main([]), 2)
        finally:
            pr_state.look = real
        self.assertIn("PR #1 조회 실패 — HTTP 404", out.getvalue())

    def clean(self):
        pr = world()
        pr["state"], pr["mergeStateStatus"] = "OPEN", "CLEAN"
        return pr, pr_state.judge(pr)


if __name__ == "__main__":
    unittest.main()
