"""Issue #275 M-10：禁用模块源码级扫描。

旧防线只有 test_harness2_offline 里一条 sys.modules 断言：它只导入
adapter/runner/task_stream，未被它导入的模块（eval_pipeline、
apply_candidate、experiment、experiment_run、release_judge、
run_offline）里新增一行 ``import harness2.core.schedule`` 不会被
发现，函数内惰性 import 与 importlib 动态拼装同样漏检。本文件用
AST 遍历 harness2 包全部 .py 的 Import/ImportFrom 逐项比对
constants 白名单＋禁用清单，并扫 importlib.import_module /
__import__ 的字符串字面量参数。扫描根从本文件 __file__ 派生，
不依赖 CWD、不需要上游 harness2 在场（纯源码分析）。

ImportFrom 还逐 alias 展开核查（#277 M2）：``from harness2.core
import schedule`` 的 module 只是被放行的父包，真正的禁用面在被
导入名拼出的完整模块名里，不展开即漏检。
"""

from __future__ import annotations

import ast
from pathlib import Path

from agent_services.evals.harness2.constants import (
    HARNESS2_ALLOWED_CORE_MODULES,
    HARNESS2_FORBIDDEN_MODULES,
)

_PACKAGE_ROOT = (
    Path(__file__).resolve().parents[1]
    / "src"
    / "agent_services"
    / "evals"
    / "harness2"
)

# 白名单模块的父包：``from harness2.core import recursion`` 这类导入
# 语句里出现的是父包名，须与被导入的子模块一并放行。
_ALLOWED_PARENTS = {"harness2", "harness2.core"}


def _module_allowed(name: str) -> bool:
    """harness2.* 导入名是否合规：禁用清单（含子路径）优先，其余须在白名单。"""
    for forbidden in HARNESS2_FORBIDDEN_MODULES:
        if name == forbidden or name.startswith(forbidden + "."):
            return False
    if name in _ALLOWED_PARENTS or name in HARNESS2_ALLOWED_CORE_MODULES:
        return True
    # 白名单模块的子模块（如 harness2.core.spec.xxx）按父模块放行。
    return any(
        name.startswith(allowed + ".") for allowed in HARNESS2_ALLOWED_CORE_MODULES
    )


def _check_module_name(name: str, where: str, problems: list[str]) -> bool:
    """核查一个模块名；违规记入 problems 并返回 True（合规返回 False）。"""
    if name == "litellm" or name.startswith("litellm."):
        problems.append(f"{where}: forbidden import {name!r}")
        return True
    if name == "harness2" or name.startswith("harness2."):
        if not _module_allowed(name):
            problems.append(f"{where}: harness2 import not in allowlist: {name!r}")
            return True
    return False


def find_forbidden_imports(root: Path) -> list[str]:
    """扫 root 下全部 .py，返回违规描述列表（空＝合规）。"""
    problems: list[str] = []
    for path in sorted(root.rglob("*.py")):
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    _check_module_name(
                        alias.name, f"{path.name}:{node.lineno}", problems
                    )
            elif isinstance(node, ast.ImportFrom):
                # 相对 import（level>0）指向本仓包内模块，不是上游
                # harness2，跳过；绝对 import 的 module 逐项核。
                if node.level == 0 and node.module:
                    where = f"{path.name}:{node.lineno}"
                    flagged = _check_module_name(node.module, where, problems)
                    if not flagged:
                        # module 本身是放行的父包（如 harness2.core）时，
                        # 被导入名可能拼出禁用子模块（#277 M2）：
                        # from harness2.core import schedule。module 已
                        # 被记违规时不再展开，避免同一语句重复记账。
                        for alias in node.names:
                            if alias.name == "*":
                                continue
                            _check_module_name(
                                f"{node.module}.{alias.name}", where, problems
                            )
            elif isinstance(node, ast.Call):
                func = node.func
                is_dynamic = (
                    isinstance(func, ast.Attribute)
                    and func.attr == "import_module"
                    and isinstance(func.value, ast.Name)
                    and func.value.id == "importlib"
                ) or (isinstance(func, ast.Name) and func.id == "__import__")
                if is_dynamic and node.args:
                    first = node.args[0]
                    if (
                        isinstance(first, ast.Constant)
                        and isinstance(first.value, str)
                        and "harness2" in first.value
                    ):
                        _check_module_name(
                            first.value,
                            f"{path.name}:{node.lineno} (dynamic)",
                            problems,
                        )
    return problems


def test_package_source_has_no_forbidden_imports() -> None:
    """现状全绿：harness2 包全部 .py 的上游导入都在白名单内。"""
    assert _PACKAGE_ROOT.is_dir()
    assert find_forbidden_imports(_PACKAGE_ROOT) == []


def test_scanner_flags_top_level_and_lazy_forbidden_imports(tmp_path: Path) -> None:
    """扫描能抓到顶层与函数内惰性导入的禁用模块（旧 sys.modules 断言抓不到后者）。"""
    (tmp_path / "bad_top.py").write_text(
        "import harness2.core.schedule\n", encoding="utf-8"
    )
    (tmp_path / "bad_lazy.py").write_text(
        "def f():\n    from harness2.substrate import Thing\n    return Thing\n",
        encoding="utf-8",
    )
    (tmp_path / "bad_litellm.py").write_text(
        "from litellm import completion\n", encoding="utf-8"
    )
    problems = find_forbidden_imports(tmp_path)
    assert len(problems) == 3
    joined = "\n".join(problems)
    assert "harness2.core.schedule" in joined
    assert "harness2.substrate" in joined
    assert "litellm" in joined


def test_scanner_flags_dynamic_import_literals(tmp_path: Path) -> None:
    """importlib.import_module / __import__ 的字面量参数含禁用名同样被抓。"""
    (tmp_path / "bad_dyn.py").write_text(
        "import importlib\n"
        "mod = importlib.import_module('harness2.cli.bridge')\n"
        "other = __import__('harness2.core.schedule')\n",
        encoding="utf-8",
    )
    problems = find_forbidden_imports(tmp_path)
    assert len(problems) == 2
    joined = "\n".join(problems)
    assert "harness2.cli.bridge" in joined
    assert "harness2.core.schedule" in joined


def test_scanner_flags_from_import_aliases(tmp_path: Path) -> None:
    """from-import 别名展开（#277 M2）：父包放行、被导入名是禁用子模块时被抓。"""
    (tmp_path / "bad_alias_core.py").write_text(
        "from harness2.core import schedule\n", encoding="utf-8"
    )
    (tmp_path / "bad_alias_top.py").write_text(
        "from harness2 import cli\n", encoding="utf-8"
    )
    problems = find_forbidden_imports(tmp_path)
    assert len(problems) == 2
    joined = "\n".join(problems)
    assert "harness2.core.schedule" in joined
    assert "harness2.cli" in joined


def test_scanner_allows_whitelisted_imports(tmp_path: Path) -> None:
    """白名单模块、父包导入与无关模块不误报。"""
    (tmp_path / "good.py").write_text(
        "from harness2.core import recursion\n"
        "from harness2.core.library import Library\n"
        "import harness2.core.selection\n"
        "import json\n"
        "from agent_services.evals.harness2 import constants\n",
        encoding="utf-8",
    )
    assert find_forbidden_imports(tmp_path) == []
