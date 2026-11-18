"""Sample model answers for the session write-up tests."""
import copy
import json
import threading

from reinvent.generate.bedrock import Usage

VOCABULARY = {
    "topic": {"compute": "Compute", "storage": "Storage"},
    "interest": {"cost-optimization": "Cost Optimization"},
    "role": {"developer-engineer": "Developer / Engineer"},
    "industry": {"financial-services": "Financial Services"},
    "service": {"amazon-ec2": "Amazon EC2"},
}

CAPTION = json.dumps({"events": [
    {"tStartMs": 0, "segs": [{"utf8": "Hello and welcome. I am Ana Lee from AWS."}]},
    {"tStartMs": 600000, "segs": [{"utf8": "Now the numbers."}]},
]}).encode()

KO_DETAIL = (
    "Graviton으로 옮길 때 무엇을 먼저 봐야 하는지 다룹니다. 비용을 줄이려는 팀에 쓸모가 있습니다.\n\n"
    "## 소개\n[00:00](#t=0)\n\n"
    "Arm 기반 프로세서를 고른 까닭을 설명합니다. 근거 없는 문장입니다.\n\n"
    "## 성능\n[10:00](#t=600)\n\n벤치마크 결과를 보여 줍니다.\n\n"
    "## 정리\n\n- 작은 워크로드부터 옮깁니다.\n- 측정한 뒤 넓힙니다.\n- 컴파일 옵션을 확인합니다.\n\n"
    + "덧붙이는 설명입니다. " * 20
).strip()

EN_DETAIL = (
    "This talk covers what to check first when moving to Graviton.\n\n## Intro\n[00:00](#t=0)\n\n"
    "The speakers explain why they chose Arm. " + "More detail follows here. " * 20
    + "\n\n## Performance\n[10:00](#t=600)\n\nBenchmarks are shown.\n\n## Takeaways\n\n- Start small.\n"
).strip()


def facts_answer():
    return {
        "chapters": [{"startSec": 0, "title": "Intro", "points": ["Why Arm"]},
                     {"startSec": 600, "title": "Performance", "points": ["Benchmarks"]}],
        "claims": [{"text": "Graviton is cheaper", "atSec": 120}],
        "services": [{"name": "Amazon EC2", "features": ["Graviton4"]}],
        "customers": [], "numbers": [], "demos": [],
        "speakers": [{"name": "Ana Lee", "title": "Principal SA", "company": "AWS"}],
        "tags": {"topics": ["compute"], "interests": ["cost-optimization"], "roles": ["developer-engineer"], "industries": []},
    }


def write_answer(**changes):
    answer = {
        "oneLine": {"ko": "Graviton으로 옮길 때 먼저 확인할 것", "en": "What to check first when moving to Graviton."},
        "summary": {
            "ko": {"text": "Graviton으로 옮기는 순서를 설명합니다. 작은 워크로드부터 옮기고 측정한 뒤 넓히라고 권합니다.",
                   "points": ["작은 워크로드부터 이전", "측정 뒤 확대", "컴파일 옵션 확인"]},
            "en": {"text": "The talk explains the order of a Graviton migration and recommends starting small.",
                   "points": ["Start with small workloads", "Measure, then widen", "Check compiler flags"]},
        },
        "chapters": [{"startSec": 0, "ko": "소개", "en": "Intro"}, {"startSec": 600, "ko": "성능", "en": "Performance"}],
        "detail": {"ko": KO_DETAIL, "en": EN_DETAIL},
    }
    answer.update(changes)
    return answer


class ScriptedModel:
    """Answers by the task named in the prompt. Each task has a queue of replies; the last one repeats."""

    model = "fake-sonnet"
    _TASKS = (("작업 1:", "facts"), ("작업 2:", "write"), ("작업 3:", "verify"), ("작업 4:", "fix"))

    def __init__(self, **replies):
        self.replies = {"facts": [facts_answer()], "write": [write_answer()], "verify": [{"unsupported": []}], **replies}
        self.calls = []
        self.prompts = []
        self._lock = threading.Lock()

    def complete(self, prompt, schema, max_tokens, system=None):
        task = next(name for marker, name in self._TASKS if marker in prompt)
        with self._lock:
            self.calls.append(task)
            self.prompts.append(prompt)
            queue = self.replies[task]
            reply = queue.pop(0) if len(queue) > 1 else queue[0]
        if isinstance(reply, Exception):
            raise reply
        return copy.deepcopy(reply), Usage(1000, 100)
