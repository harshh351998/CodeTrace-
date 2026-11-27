import ast
import json
import sys


def _rank(term):
    order = {
        "1": 0,
        "log n": 1,
        "n": 2,
        "n log n": 3,
        "n^2": 4,
        "n^2 log n": 5,
        "n^3": 6,
        "2^n": 7,
        "unknown": 99,
    }
    return order.get(term, 50)


def _format_big_o(term):
    if term == "unknown":
        return "Unknown"
    mapping = {
        "1": "O(1)",
        "log n": "O(log n)",
        "n": "O(n)",
        "n log n": "O(n log n)",
        "n^2": "O(n²)",
        "n^2 log n": "O(n² log n)",
        "n^3": "O(n³)",
        "2^n": "O(2ⁿ)",
    }
    return mapping.get(term, f"O({term})")


def _max_term(a, b):
    if a == "unknown" or b == "unknown":
        return "unknown"
    return a if _rank(a) >= _rank(b) else b


def _mul_term(a, b):
    if a == "unknown" or b == "unknown":
        return "unknown"
    if a == "1":
        return b
    if b == "1":
        return a
    pair = tuple(sorted([a, b], key=_rank))
    table = {
        ("log n", "log n"): "n",  # conservative approx if nested log
        ("log n", "n"): "n log n",
        ("n", "n"): "n^2",
        ("n", "n log n"): "n^2 log n",
        ("n", "n^2"): "n^3",
        ("n^2", "n"): "n^3",
    }
    if pair in table:
        return table[pair]
    if "2^n" in pair:
        return "2^n"
    if _rank(pair[1]) >= 6:
        return pair[1]
    return "n^3"


def _collect_lines(node):
    lines = []
    for child in ast.walk(node):
        ln = getattr(child, "lineno", None)
        if ln is not None:
            lines.append(ln)
    if not lines and hasattr(node, "lineno"):
        lines.append(node.lineno)
    return sorted(set(lines))


def _expr_has_name(node, name):
    for n in ast.walk(node):
        if isinstance(n, ast.Name) and n.id == name:
            return True
    return False


def _extract_var_names(node):
    names = []
    for n in ast.walk(node):
        if isinstance(n, ast.Name):
            names.append(n.id)
    return names


def _classify_range_arg(arg_node, known_collections, known_scalars):
    # range(10) -> constant unless large symbolic? Constant int -> 1
    if isinstance(arg_node, ast.Constant) and isinstance(arg_node.value, int):
        return ("1", None, f"fixed {arg_node.value} iterations")
    # range(len(arr)) -> n
    if (
        isinstance(arg_node, ast.Call)
        and isinstance(arg_node.func, ast.Name)
        and arg_node.func.id == "len"
        and len(arg_node.args) == 1
        and isinstance(arg_node.args[0], ast.Name)
    ):
        col = arg_node.args[0].id
        return ("n", col, f"length of {col}")
    # range(n) -> n
    if isinstance(arg_node, ast.Name):
        return ("n", arg_node.id, f"bound {arg_node.id}")
    # range(n - 1) / range(len(arr) - 1)
    if isinstance(arg_node, ast.BinOp):
        for v in _extract_var_names(arg_node):
            if v in known_collections:
                return ("n", v, f"length of {v}")
        for v in _extract_var_names(arg_node):
            if v in known_scalars:
                return ("n", v, f"bound {v}")
        names = _extract_var_names(arg_node)
        if names:
            return ("n", names[0], f"expression over {names[0]}")
    return ("n", None, "linear range")


def _is_midpoint_expr(expr_node):
    """Return True for structural midpoint halving expressions like (lo + hi) // 2 or lo + (hi - lo) // 2."""
    if isinstance(expr_node, ast.BinOp) and isinstance(expr_node.op, ast.FloorDiv):
        if isinstance(expr_node.right, ast.Constant) and expr_node.right.value == 2:
            if isinstance(expr_node.left, ast.BinOp):
                return True
    if isinstance(expr_node, ast.BinOp) and isinstance(expr_node.op, ast.Add):
        if isinstance(expr_node.right, ast.BinOp) and isinstance(expr_node.right.op, ast.FloorDiv):
            if isinstance(expr_node.right.right, ast.Constant) and expr_node.right.right.value == 2:
                return True
    return False


def _detect_while_pattern(while_node):
    # Look for binary search or halving/doubling vs linear increment vs unknown
    test = while_node.test

    has_halving = False
    has_mid_calc = False
    has_mid_bounds = False
    has_linear_step = False
    has_pop = False
    has_early_break = False

    # First pass: collect structural midpoint variables assigned (...) // 2
    mid_vars = set()
    for child in ast.walk(while_node):
        if isinstance(child, ast.Assign) and len(child.targets) == 1 and isinstance(child.targets[0], ast.Name):
            if _is_midpoint_expr(child.value):
                mid_vars.add(child.targets[0].id)
                has_mid_calc = True

    for child in ast.walk(while_node):
        if isinstance(child, ast.Break) or isinstance(child, ast.Return):
            has_early_break = True
        if isinstance(child, ast.AugAssign):
            if isinstance(child.op, ast.FloorDiv) and isinstance(child.value, ast.Constant) and child.value.value in (2,):
                has_halving = True
            elif isinstance(child.op, ast.Mult) and isinstance(child.value, ast.Constant) and child.value.value in (2,):
                has_halving = True
            elif isinstance(child.op, ast.RShift):
                has_halving = True
            elif isinstance(child.op, (ast.Add, ast.Sub)):
                has_linear_step = True
        elif isinstance(child, ast.Assign):
            if isinstance(child.value, ast.BinOp) and isinstance(child.value.op, ast.FloorDiv):
                if isinstance(child.value.right, ast.Constant) and child.value.right.value == 2:
                    if not _is_midpoint_expr(child.value):
                        has_halving = True
                elif isinstance(child.value.right, ast.Constant) and child.value.right.value > 2:
                    has_halving = True
            # Bound update referencing a structural midpoint variable (e.g. lo = m + 1 / hi = m - 1)
            if isinstance(child.value, ast.BinOp) and isinstance(child.value.op, (ast.Add, ast.Sub)):
                left_is_mid = isinstance(child.value.left, ast.Name) and child.value.left.id in mid_vars
                right_is_mid = isinstance(child.value.right, ast.Name) and child.value.right.id in mid_vars
                if left_is_mid or right_is_mid:
                    has_mid_bounds = True
                elif isinstance(child.value.left, ast.Name) and len(child.targets) == 1 and isinstance(child.targets[0], ast.Name):
                    if child.value.left.id == child.targets[0].id:
                        has_linear_step = True
        elif isinstance(child, ast.Call) and isinstance(child.func, ast.Attribute):
            if child.func.attr in ("pop", "popleft"):
                has_pop = True

    # Infinite while True without obvious bounded progression
    is_while_true = isinstance(test, ast.Constant) and test.value is True

    if has_mid_calc and has_mid_bounds:
        return ("log n", "high", has_early_break, "search space halves on each iteration (binary search)")
    if has_halving and not is_while_true:
        return ("log n", "high", has_early_break, "loop variable scales by a factor of 2 each iteration")
    if (has_linear_step or has_pop) and not is_while_true:
        return ("n", "medium", has_early_break, "loop progresses linearly toward termination condition")
    if is_while_true and has_early_break:
        return ("unknown", "needs_review", True, "while True loop relies on a conditional break whose bound cannot be statically proven")
    return ("unknown", "needs_review", has_early_break, "while loop termination condition cannot be statically bounded")


def _count_effective_recursive_calls(node, fn_name):
    """
    Returns (max_calls_per_invocation, call_nodes, step_kinds)
    Properly treats mutually exclusive if/elif/else branches as max() instead of sum().
    """
    calls_found = []

    def _always_exits(stmts):
        for st in stmts:
            if isinstance(st, (ast.Return, ast.Raise)):
                return True
            if isinstance(st, ast.If) and st.orelse and _always_exits(st.body) and _always_exits(st.orelse):
                return True
        return False

    def walk_stmt_list(stmts):
        total = 0
        for idx, s in enumerate(stmts):
            if isinstance(s, (ast.Return, ast.Raise)):
                total += walk_node(s)
                break
            if isinstance(s, ast.If) and not s.orelse and _always_exits(s.body):
                cond_calls = walk_expr(s.test)
                body_calls = walk_stmt_list(s.body)
                rest_calls = walk_stmt_list(stmts[idx + 1:])
                return total + cond_calls + max(body_calls, rest_calls)
            total += walk_node(s)
        return total

    def walk_node(n):
        if isinstance(n, ast.If):
            cond_calls = walk_expr(n.test)
            body_calls = walk_stmt_list(n.body)
            else_calls = walk_stmt_list(n.orelse)
            return cond_calls + max(body_calls, else_calls)
        if isinstance(n, (ast.For, ast.While)):
            # Recursive call inside a loop multiplies branching
            body_calls = walk_stmt_list(n.body) + walk_stmt_list(n.orelse)
            return body_calls * 2 if body_calls > 0 else 0
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            return 0
        if isinstance(n, ast.stmt):
            cnt = 0
            for child in ast.iter_child_nodes(n):
                cnt += walk_expr(child)
            return cnt
        return walk_expr(n)

    def walk_expr(e):
        if isinstance(e, ast.IfExp):
            return walk_expr(e.test) + max(walk_expr(e.body), walk_expr(e.orelse))
        if isinstance(e, ast.Call):
            here = 0
            if isinstance(e.func, ast.Name) and e.func.id == fn_name:
                calls_found.append(e)
                here = 1
            for a in e.args:
                here += walk_expr(a)
            for kw in e.keywords:
                here += walk_expr(kw.value)
            return here
        cnt = 0
        for child in ast.iter_child_nodes(e):
            cnt += walk_expr(child)
        return cnt

    eff = walk_stmt_list(node.body)
    mid_vars = set()
    for sub in ast.walk(node):
        if isinstance(sub, ast.Assign) and len(sub.targets) == 1 and isinstance(sub.targets[0], ast.Name):
            if _is_midpoint_expr(sub.value):
                mid_vars.add(sub.targets[0].id)

    step_kinds = set()
    slice_in_call = False
    for c in calls_found:
        for arg in c.args:
            if isinstance(arg, ast.Subscript) and isinstance(arg.slice, ast.Slice):
                slice_in_call = True
                step_kinds.add("slice")
            elif isinstance(arg, ast.BinOp):
                left_is_mid = isinstance(arg.left, ast.Name) and arg.left.id in mid_vars
                right_is_mid = isinstance(arg.right, ast.Name) and arg.right.id in mid_vars
                if isinstance(arg.op, ast.FloorDiv):
                    step_kinds.add("halving")
                elif left_is_mid or right_is_mid:
                    step_kinds.add("halving")
                elif isinstance(arg.op, (ast.Sub, ast.Add)):
                    step_kinds.add("decrement")
            elif isinstance(arg, ast.Attribute) and arg.attr in ("left", "right", "next"):
                step_kinds.add("tree_or_list_ptr")
    return eff, calls_found, step_kinds, slice_in_call


class StaticAnalyzer:
    def __init__(self, source):
        self.source = source
        self.tree = ast.parse(source)
        self.lines = source.splitlines()
        self.collections = {}  # name -> {"kind": list|dict|set|tuple|str, "length": int|None, "line": int, "dynamic": bool}
        self.scalars = set()
        self.inputs = []
        self.operations = []
        self.source_locations = []
        self.functions = {}
        self.dynamic_reasons = []
        self.confidence = "high"
        self.confidence_reason = "All loops, operations, and storage allocations are statically analyzable."
        self.limitations = []
        self.aux_collections = {}  # name -> {"term": str, "line": int, "kind": str}
        self.cases_differ = False
        self.best_case = None
        self.avg_case = None
        self.op_counter = 0

    def _next_id(self, prefix):
        self.op_counter += 1
        return f"{prefix}-{self.op_counter}"

    def _downgrade_confidence(self, level, reason):
        rank = {"high": 2, "medium": 1, "needs_review": 0}
        if rank[level] < rank[self.confidence]:
            self.confidence = level
            self.confidence_reason = reason

    def analyze(self):
        self._scan_inputs_and_defs()
        top_time, top_aux, _ = self._analyze_block(self.tree.body, loop_stack=[], in_fn=None)

        # Incorporate function definitions if top-level didn't call them (e.g. user only defined def factorial(n):)
        called_fns = {op["fnName"] for op in self.operations if op.get("kind") == "function_call" and op.get("fnName")}
        for fn_name, fn_info in self.functions.items():
            if fn_name not in called_fns and (fn_info["is_recursive"] or fn_info["time"] != "1"):
                top_time = _max_term(top_time, fn_info["time"])
                top_aux = _max_term(top_aux, fn_info["space"])

        if self.dynamic_reasons:
            determined = False
            self._downgrade_confidence("needs_review", self.dynamic_reasons[0])
            top_time = "unknown"
            top_aux = "unknown"
        else:
            determined = top_time != "unknown" and top_aux != "unknown"

        # Compute space details
        input_vars = []
        for inp in self.inputs:
            if inp["kind"] in ("collection", "string"):
                input_vars.append({"name": inp["name"], "complexity": "O(n)"})
            else:
                input_vars.append({"name": inp["name"], "complexity": "O(1)"})

        aux_vars = []
        for var_name, info in self.aux_collections.items():
            aux_vars.append({"name": var_name, "complexity": _format_big_o(info["term"])})

        # Ensure input variables include loop bounds if none detected from top-level collections
        if not self.inputs:
            for op in self.operations:
                if op.get("_boundName"):
                    bname = op["_boundName"]
                    is_col = bname in self.collections
                    self.inputs.append({
                        "name": bname,
                        "estimatedSize": f"n = length({bname})" if is_col else f"n = {bname}",
                        "kind": "collection" if is_col else "numeric",
                    })
                    break

        # Add recursion stack if recursive
        max_rec_space = "1"
        for fn_name, fn_info in self.functions.items():
            if fn_info["is_recursive"]:
                max_rec_space = _max_term(max_rec_space, fn_info["space"])
                aux_vars.append({"name": f"{fn_name}() call stack", "complexity": _format_big_o(fn_info["space"])})

        final_aux = _max_term(top_aux, max_rec_space)
        if not aux_vars:
            scalar_preview = sorted(list(self.scalars))[:4]
            label = ", ".join(scalar_preview) if scalar_preview else "scalar variables"
            aux_vars.append({"name": label, "complexity": "O(1)"})

        input_space = "O(n)" if any(v["complexity"] == "O(n)" for v in input_vars) else "O(1)"

        # Explanations
        time_expl = self._build_time_explanation(top_time, determined)
        space_expl = self._build_space_explanation(final_aux, input_space, aux_vars, determined)

        worst_fmt = _format_big_o(top_time) if determined else "Undetermined"
        best_fmt = _format_big_o(self.best_case) if (determined and self.cases_differ and self.best_case) else None
        avg_fmt = _format_big_o(self.avg_case) if (determined and self.cases_differ and self.avg_case) else None

        if not self.limitations and self.confidence != "high":
            self.limitations.append(self.confidence_reason)

        return {
            "language": "python",
            "determined": determined,
            "time": {
                "bestCase": best_fmt,
                "averageCase": avg_fmt,
                "worstCase": worst_fmt,
                "casesDiffer": bool(determined and self.cases_differ and best_fmt),
                "explanation": time_expl,
            },
            "space": {
                "auxiliary": _format_big_o(final_aux) if determined else "Undetermined",
                "callStack": _format_big_o(max_rec_space) if determined else "Undetermined",
                "input": input_space,
                "inputVariables": input_vars,
                "auxiliaryVariables": aux_vars,
                "explanation": space_expl,
            },
            "inputs": [
                {
                    "name": i["name"],
                    "estimatedSize": i["estimatedSize"],
                    "kind": i["kind"],
                }
                for i in self.inputs
            ],
            "operations": sorted(
                [
                    {k: v for k, v in op.items() if k not in ("fnName", "_boundName")}
                    for op in self.operations
                ],
                key=lambda o: (min(o["lines"]) if o["lines"] else 9999, 0 if o["kind"] in ("loop", "nested_loop", "recursion") else 1),
            ),
            "sourceLocations": self.source_locations,
            "confidence": self.confidence,
            "confidenceReason": self.confidence_reason,
            "limitations": self.limitations,
        }

    def _scan_inputs_and_defs(self):
        # Scan top-level assignments & function signatures for input variables
        for stmt in self.tree.body:
            if isinstance(stmt, ast.Assign) and len(stmt.targets) == 1 and isinstance(stmt.targets[0], ast.Name):
                name = stmt.targets[0].id
                val = stmt.value
                if isinstance(val, (ast.List, ast.Dict, ast.Set, ast.Tuple)):
                    lit_len = len(val.elts) if hasattr(val, "elts") else len(val.keys)
                    kind = "list" if isinstance(val, ast.List) else "dict" if isinstance(val, ast.Dict) else "set" if isinstance(val, ast.Set) else "tuple"
                    self.collections[name] = {"kind": kind, "length": lit_len, "line": stmt.lineno, "dynamic": lit_len == 0}
                    if lit_len > 0:
                        self.inputs.append({
                            "name": name,
                            "estimatedSize": f"n = length({name})",
                            "kind": "collection",
                        })
                elif isinstance(val, ast.Call) and isinstance(val.func, ast.Name) and val.func.id == "list":
                    self.collections[name] = {"kind": "list", "length": None, "line": stmt.lineno, "dynamic": True}
                    self.inputs.append({
                        "name": name,
                        "estimatedSize": f"n = length({name})",
                        "kind": "collection",
                    })
                elif isinstance(val, ast.ListComp):
                    self.collections[name] = {"kind": "list", "length": None, "line": stmt.lineno, "dynamic": True}
                elif isinstance(val, ast.Constant) and isinstance(val.value, str) and len(val.value) > 1:
                    self.collections[name] = {"kind": "str", "length": len(val.value), "line": stmt.lineno, "dynamic": False}
                else:
                    self.scalars.add(name)
            elif isinstance(stmt, ast.FunctionDef):
                # Analyze function definitions
                self.functions[stmt.name] = self._analyze_function_def(stmt)

        # If no collection inputs were found, check function parameters
        if not self.inputs:
            for fn_node in [s for s in self.tree.body if isinstance(s, ast.FunctionDef)]:
                for arg in fn_node.args.args:
                    if arg.arg != "self":
                        # Check if arg is iterated or numeric
                        is_col = False
                        for child in ast.walk(fn_node):
                            if isinstance(child, ast.For) and isinstance(child.iter, ast.Name) and child.iter.id == arg.arg:
                                is_col = True
                            if isinstance(child, ast.Call) and isinstance(child.func, ast.Name) and child.func.id == "len":
                                if len(child.args) == 1 and isinstance(child.args[0], ast.Name) and child.args[0].id == arg.arg:
                                    is_col = True
                        self.inputs.append({
                            "name": arg.arg,
                            "estimatedSize": f"n = length({arg.arg})" if is_col else f"n = {arg.arg}",
                            "kind": "collection" if is_col else "numeric",
                        })
                        if is_col:
                            self.collections[arg.arg] = {"kind": "list", "length": None, "line": fn_node.lineno, "dynamic": False}
                        break
                if self.inputs:
                    break

    def _analyze_function_def(self, fn_node):
        fn_name = fn_node.name
        eff_calls, call_nodes, step_kinds, slice_in_call = _count_effective_recursive_calls(fn_node, fn_name)
        is_recursive = len(call_nodes) > 0

        body_time, body_aux, _ = self._analyze_block(fn_node.body, loop_stack=[], in_fn=fn_name)

        if not is_recursive:
            return {
                "name": fn_name,
                "is_recursive": False,
                "time": body_time,
                "space": body_aux,
                "lines": [fn_node.lineno, getattr(fn_node, "end_lineno", fn_node.lineno)],
            }

        # Analyze recursive complexity
        rec_time = "unknown"
        rec_space = "unknown"
        detail = ""

        if eff_calls == 1:
            if "halving" in step_kinds:
                rec_time = _mul_term("log n", body_time)
                rec_space = _max_term("log n", body_aux)
                detail = f"{fn_name}() halves the problem size on each recursive call (depth O(log n))"
                self.cases_differ = True
                self.best_case = "1"
                self.avg_case = rec_time
            elif "decrement" in step_kinds:
                per_call = _max_term("n", body_time) if slice_in_call else body_time
                rec_time = _mul_term("n", per_call)
                rec_space = _max_term("n", body_aux)
                detail = (
                    f"{fn_name}() makes n recursive calls with list slicing O(n) per call"
                    if slice_in_call
                    else f"{fn_name}() makes n linear recursive calls and stack grows to depth n"
                )
            elif "slice" in step_kinds:
                rec_time = _mul_term("n", _max_term("n", body_time))
                rec_space = _max_term("n", body_aux)
                detail = f"{fn_name}() slices input across n recursive calls"
            elif "tree_or_list_ptr" in step_kinds:
                rec_time = _mul_term("n", body_time)
                rec_space = _max_term("n", body_aux)
                detail = f"{fn_name}() traverses nodes linearly via pointer recursion"
                self._downgrade_confidence("medium", "Linked/pointer recursion depth depends on structure shape.")
            else:
                self.dynamic_reasons.append(
                    f"Recursive call in {fn_name}() uses a step pattern that cannot be statically bounded."
                )
        elif eff_calls >= 2:
            if "decrement" in step_kinds:
                rec_time = "2^n"
                rec_space = "n"
                detail = f"{fn_name}() makes {eff_calls} recursive calls per invocation with decremented input, causing exponential branching"
            elif "tree_or_list_ptr" in step_kinds:
                rec_time = "n"
                rec_space = "n"
                detail = f"{fn_name}() visits each node across {eff_calls} child branches (O(n) total nodes, up to O(n) stack depth)"
                self._downgrade_confidence("medium", "Tree recursion stack depth depends on tree balance (O(log n) balanced, O(n) skewed).")
            elif "halving" in step_kinds:
                rec_time = "n log n" if body_time in ("n", "1") else _mul_term("n log n", body_time)
                rec_space = _max_term("n" if body_aux == "n" else "log n", body_aux)
                detail = f"{fn_name}() splits input into {eff_calls} subproblems recursively"
                self._downgrade_confidence("medium", "Divide-and-conquer branching assumes balanced splits.")
            else:
                self.dynamic_reasons.append(
                    f"{fn_name}() has {eff_calls} recursive branches whose growth rate cannot be statically determined."
                )

        if rec_time != "unknown":
            lines = _collect_lines(fn_node)
            self.operations.append({
                "id": self._next_id("rec"),
                "kind": "recursion",
                "label": f"Recursion ({fn_name})",
                "countOrCost": "depth n" if rec_space == "n" else "depth log n",
                "complexity": _format_big_o(rec_time),
                "detail": detail,
                "lines": [fn_node.lineno] + [c.lineno for c in call_nodes],
                "nestingDepth": 1,
                "fnName": fn_name,
            })
            self.source_locations.append({
                "label": f"{fn_name}() recursion",
                "startLine": fn_node.lineno,
                "endLine": getattr(fn_node, "end_lineno", lines[-1] if lines else fn_node.lineno),
                "complexity": _format_big_o(rec_time),
            })

        return {
            "name": fn_name,
            "is_recursive": True,
            "time": rec_time,
            "space": rec_space,
            "lines": [fn_node.lineno, getattr(fn_node, "end_lineno", fn_node.lineno)],
        }

    def _analyze_block(self, stmts, loop_stack, in_fn, conditional_depth=0):
        max_time = "1"
        max_aux = "1"
        has_early_exit = False
        current_loop_factor = "1"
        for lf in loop_stack:
            current_loop_factor = _mul_term(current_loop_factor, lf)

        for stmt in stmts:
            # Skip function defs during top-level walk (analyzed separately)
            if isinstance(stmt, ast.FunctionDef) and in_fn is None:
                continue

            # Check dynamic built-in calls anywhere in statement
            for node in ast.walk(stmt):
                if isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
                    if node.func.id in ("eval", "exec", "getattr", "setattr", "__import__", "compile"):
                        self.dynamic_reasons.append(
                            f"Use of dynamic builtin '{node.func.id}()' prevents reliable static complexity analysis."
                        )

            if isinstance(stmt, ast.For):
                factor, target_col, desc = self._classify_for_loop(stmt)
                new_stack = loop_stack + [factor]
                combined = "1"
                for f in new_stack:
                    combined = _mul_term(combined, f)

                body_time, body_aux, body_early = self._analyze_block(stmt.body, new_stack, in_fn)
                else_time, else_aux, _ = self._analyze_block(stmt.orelse, new_stack, in_fn)
                loop_total = _max_term(_mul_term(factor, body_time), _mul_term(factor, else_time))

                # If body already includes combined loop factor? Wait: body_time is the per-iteration cost of inner work!
                # Let's avoid double-counting loop_stack inside _analyze_block:
                # body_time returned by _analyze_block is relative to the block itself (1 iteration of this loop).
                # Wait: operations recorded inside _analyze_block use `new_stack` for their total complexity!
                max_time = _max_term(max_time, loop_total)
                max_aux = _max_term(max_aux, body_aux)
                max_aux = _max_term(max_aux, else_aux)

                is_nested = len(new_stack) > 1
                start_ln = stmt.lineno
                end_ln = getattr(stmt, "end_lineno", start_ln)
                all_loop_lines = [s_ln for s_ln in range(start_ln, end_ln + 1)]
                self.operations.append({
                    "id": self._next_id("loop"),
                    "kind": "nested_loop" if is_nested else "loop",
                    "label": "Nested loop" if is_nested else "Loop",
                    "countOrCost": f"{combined} iterations" if combined != "1" else "constant",
                    "complexity": _format_big_o(combined),
                    "detail": f"{desc} (depth {len(new_stack)})",
                    "lines": list(range(start_ln, min(end_ln + 1, start_ln + 40))),
                    "nestingDepth": len(new_stack),
                    "_boundName": target_col,
                })
                # For sourceLocations, store full range so clicking highlights loop header/range
                self.source_locations.append({
                    "label": f"{'Nested ' if is_nested else ''}Loop (L{start_ln})",
                    "startLine": start_ln,
                    "endLine": end_ln,
                    "complexity": _format_big_o(combined),
                })

                if isinstance(stmt.target, ast.Name) and stmt.target.id not in self.collections:
                    self.scalars.add(stmt.target.id)

                if body_early and combined != "1":
                    self.cases_differ = True
                    self.best_case = "1"
                    self.avg_case = combined

            elif isinstance(stmt, ast.While):
                factor, conf, early, desc = _detect_while_pattern(stmt)
                if conf == "needs_review":
                    self.dynamic_reasons.append(desc)
                    new_stack = loop_stack + ["unknown"]
                else:
                    if conf == "medium":
                        self._downgrade_confidence("medium", "While-loop iteration count is inferred from loop counter updates.")
                    new_stack = loop_stack + [factor]

                combined = "1"
                for f in new_stack:
                    combined = _mul_term(combined, f)

                body_time, body_aux, body_early = self._analyze_block(stmt.body, new_stack, in_fn)
                loop_total = _mul_term(factor, body_time)
                max_time = _max_term(max_time, loop_total)
                max_aux = _max_term(max_aux, body_aux)

                start_ln = stmt.lineno
                end_ln = getattr(stmt, "end_lineno", start_ln)
                is_nested = len(new_stack) > 1
                self.operations.append({
                    "id": self._next_id("while"),
                    "kind": "nested_loop" if is_nested else "loop",
                    "label": "Nested while loop" if is_nested else "While loop",
                    "countOrCost": combined if combined != "unknown" else "unbounded",
                    "complexity": _format_big_o(combined),
                    "detail": desc,
                    "lines": list(range(start_ln, min(end_ln + 1, start_ln + 40))),
                    "nestingDepth": len(new_stack),
                })
                self.source_locations.append({
                    "label": f"While loop (L{start_ln})",
                    "startLine": start_ln,
                    "endLine": end_ln,
                    "complexity": _format_big_o(combined),
                })
                if (early or body_early) and combined not in ("1", "unknown"):
                    self.cases_differ = True
                    self.best_case = "1"
                    self.avg_case = combined

            elif isinstance(stmt, ast.If):
                # Check condition cost (e.g. `if x in list_var:`)
                cond_cost, cond_aux, cond_ops = self._inspect_expr_cost(stmt.test, current_loop_factor, stmt.lineno, loop_stack)
                max_time = _max_term(max_time, cond_cost)
                max_aux = _max_term(max_aux, cond_aux)

                # Record condition inside loop
                if loop_stack:
                    total_cond = _mul_term(current_loop_factor, cond_cost)
                    self.operations.append({
                        "id": self._next_id("cond"),
                        "kind": "condition",
                        "label": "Comparison",
                        "countOrCost": f"≤ {current_loop_factor} comparisons",
                        "complexity": _format_big_o(total_cond),
                        "detail": f"Evaluated per iteration at line {stmt.lineno}",
                        "lines": [stmt.lineno],
                        "nestingDepth": len(loop_stack),
                    })

                b_time, b_aux, b_early = self._analyze_block(stmt.body, loop_stack, in_fn, conditional_depth=conditional_depth + 1)
                e_time, e_aux, e_early = self._analyze_block(stmt.orelse, loop_stack, in_fn, conditional_depth=conditional_depth + 1)
                max_time = _max_term(max_time, _max_term(b_time, e_time))
                max_aux = _max_term(max_aux, _max_term(b_aux, e_aux))
                if b_early or e_early:
                    has_early_exit = True

            elif isinstance(stmt, (ast.Break, ast.Return)):
                has_early_exit = True
                if isinstance(stmt, ast.Return) and stmt.value:
                    rc, ra, _ = self._inspect_expr_cost(stmt.value, current_loop_factor, stmt.lineno, loop_stack, skip_fn=in_fn)
                    max_time = _max_term(max_time, rc)
                    max_aux = _max_term(max_aux, ra)

            elif isinstance(stmt, (ast.Assign, ast.AugAssign, ast.AnnAssign)):
                target_name = None
                if isinstance(stmt, ast.Assign) and len(stmt.targets) == 1 and isinstance(stmt.targets[0], ast.Name):
                    target_name = stmt.targets[0].id
                    if target_name not in self.collections:
                        self.scalars.add(target_name)
                elif isinstance(stmt, ast.AugAssign) and isinstance(stmt.target, ast.Name):
                    target_name = stmt.target.id
                    if target_name not in self.collections:
                        self.scalars.add(target_name)

                # Subscript assignment on dict/list (e.g. seen[num] = i)
                if isinstance(stmt, ast.Assign) and len(stmt.targets) == 1 and isinstance(stmt.targets[0], ast.Subscript):
                    sub = stmt.targets[0]
                    if isinstance(sub.value, ast.Name) and sub.value.id in self.collections:
                        cname = sub.value.id
                        if self.collections[cname].get("dynamic") and current_loop_factor != "1":
                            self.aux_collections[cname] = {"term": current_loop_factor, "line": stmt.lineno, "kind": self.collections[cname]["kind"]}
                            max_aux = _max_term(max_aux, current_loop_factor)
                            self.operations.append({
                                "id": self._next_id("store"),
                                "kind": "auxiliary_storage",
                                "label": f"Extra storage ({cname})",
                                "countOrCost": _format_big_o(current_loop_factor),
                                "complexity": _format_big_o(current_loop_factor),
                                "detail": f"Stores up to {current_loop_factor} entries in {cname}",
                                "lines": [self.collections[cname]["line"], stmt.lineno],
                                "nestingDepth": len(loop_stack),
                            })

                if loop_stack and target_name:
                    prefix = "≤ " if conditional_depth > 0 else ""
                    self.operations.append({
                        "id": self._next_id("assign"),
                        "kind": "assignment",
                        "label": "Assignment",
                        "countOrCost": f"{prefix}{current_loop_factor} updates",
                        "complexity": _format_big_o(current_loop_factor),
                        "detail": f"Updates {target_name} at line {stmt.lineno}",
                        "lines": [stmt.lineno],
                        "nestingDepth": len(loop_stack),
                    })

                val_node = stmt.value
                if val_node is not None:
                    ec, ea, _ = self._inspect_expr_cost(val_node, current_loop_factor, stmt.lineno, loop_stack, assign_target=target_name, skip_fn=in_fn)
                    max_time = _max_term(max_time, ec)
                    max_aux = _max_term(max_aux, ea)

            elif isinstance(stmt, ast.Expr):
                ec, ea, _ = self._inspect_expr_cost(stmt.value, current_loop_factor, stmt.lineno, loop_stack, skip_fn=in_fn)
                max_time = _max_term(max_time, ec)
                max_aux = _max_term(max_aux, ea)

        return max_time, max_aux, has_early_exit

    def _classify_for_loop(self, for_node):
        it = for_node.iter
        # enumerate(col) / reversed(col)
        if isinstance(it, ast.Call) and isinstance(it.func, ast.Name):
            if it.func.id in ("enumerate", "reversed") and len(it.args) >= 1:
                it = it.args[0]
            elif it.func.id == "range" and len(it.args) >= 1:
                arg = it.args[1] if len(it.args) >= 2 else it.args[0]
                return _classify_range_arg(arg, self.collections, self.scalars)
            elif it.func.id == "zip" and len(it.args) >= 1:
                it = it.args[0]

        # slice nums[1:]
        if isinstance(it, ast.Subscript) and isinstance(it.value, ast.Name):
            return ("n", it.value.id, f"iterates elements of {it.value.id}")

        if isinstance(it, ast.Name):
            return ("n", it.id, f"visits each element of {it.id}")

        if isinstance(it, (ast.List, ast.Tuple, ast.Set)):
            return ("1", None, f"iterates {len(it.elts)} constant elements")

        if isinstance(it, ast.Call) and isinstance(it.func, ast.Attribute) and it.func.attr in ("keys", "values", "items"):
            if isinstance(it.func.value, ast.Name):
                return ("n", it.func.value.id, f"visits each entry in {it.func.value.id}")

        return ("n", None, "iterates sequence elements")

    def _inspect_expr_cost(self, expr, loop_factor, lineno, loop_stack, assign_target=None, skip_fn=None):
        time_cost = "1"
        aux_cost = "1"

        for node in ast.walk(expr):
            # Comprehensions
            if isinstance(node, (ast.ListComp, ast.SetComp, ast.DictComp)):
                depth = len(node.generators)
                comp_term = "n^2" if depth >= 2 else "n"
                time_cost = _max_term(time_cost, comp_term)
                aux_cost = _max_term(aux_cost, comp_term)
                total_comp = _mul_term(loop_factor, comp_term)
                if assign_target:
                    self.aux_collections[assign_target] = {"term": total_comp, "line": lineno, "kind": "comprehension"}
                self.operations.append({
                    "id": self._next_id("comp"),
                    "kind": "auxiliary_storage",
                    "label": "Comprehension allocation",
                    "countOrCost": _format_big_o(total_comp),
                    "complexity": _format_big_o(total_comp),
                    "detail": f"Builds collection of size {_format_big_o(comp_term)} at line {lineno}",
                    "lines": [lineno],
                    "nestingDepth": len(loop_stack),
                })

            # Membership test `x in container`
            elif isinstance(node, ast.Compare):
                for idx, op in enumerate(node.ops):
                    if isinstance(op, (ast.In, ast.NotIn)) and idx < len(node.comparators):
                        comp_target = node.comparators[idx]
                        if isinstance(comp_target, ast.Name) and comp_target.id in self.collections:
                            ckind = self.collections[comp_target.id]["kind"]
                            if ckind in ("set", "dict"):
                                self.operations.append({
                                    "id": self._next_id("mem"),
                                    "kind": "collection_op",
                                    "label": f"{ckind} membership ({comp_target.id})",
                                    "countOrCost": "avg O(1)",
                                    "complexity": _format_big_o(loop_factor),
                                    "detail": f"Hash lookup in {comp_target.id} averages O(1)",
                                    "lines": [lineno],
                                    "nestingDepth": len(loop_stack),
                                })
                            else:
                                time_cost = _max_term(time_cost, "n")
                                total_mem = _mul_term(loop_factor, "n")
                                self.operations.append({
                                    "id": self._next_id("mem"),
                                    "kind": "collection_op",
                                    "label": f"List search ({comp_target.id})",
                                    "countOrCost": "O(n) per check",
                                    "complexity": _format_big_o(total_mem),
                                    "detail": f"Linear scan in {comp_target.id}",
                                    "lines": [lineno],
                                    "nestingDepth": len(loop_stack),
                                })

            # Function / Method calls
            elif isinstance(node, ast.Call):
                if isinstance(node.func, ast.Name):
                    fname = node.func.id
                    if fname == "sorted":
                        time_cost = _max_term(time_cost, "n log n")
                        aux_cost = _max_term(aux_cost, "n")
                        total_sort = _mul_term(loop_factor, "n log n")
                        if assign_target:
                            self.aux_collections[assign_target] = {"term": _mul_term(loop_factor, "n"), "line": lineno, "kind": "list"}
                        self.operations.append({
                            "id": self._next_id("sort"),
                            "kind": "sorting",
                            "label": "Sorting (sorted)",
                            "countOrCost": "O(n log n)",
                            "complexity": _format_big_o(total_sort),
                            "detail": "Timsort takes O(n log n) time and O(n) space",
                            "lines": [lineno],
                            "nestingDepth": len(loop_stack),
                        })
                    elif fname == "list" and node.args and isinstance(node.args[0], ast.Call):
                        if isinstance(node.args[0].func, ast.Name) and node.args[0].func.id == "range":
                            time_cost = _max_term(time_cost, "n")
                            aux_cost = _max_term(aux_cost, "n")
                            if assign_target:
                                self.aux_collections[assign_target] = {"term": "n", "line": lineno, "kind": "list"}
                    elif fname in ("sum", "min", "max"):
                        time_cost = _max_term(time_cost, "n")
                        total_scan = _mul_term(loop_factor, "n")
                        self.operations.append({
                            "id": self._next_id("scan"),
                            "kind": "collection_op",
                            "label": f"Built-in {fname}()",
                            "countOrCost": "O(n)",
                            "complexity": _format_big_o(total_scan),
                            "detail": f"{fname}() scans all elements linearly",
                            "lines": [lineno],
                            "nestingDepth": len(loop_stack),
                        })
                    elif fname in self.functions and fname != skip_fn:
                        fn_info = self.functions[fname]
                        time_cost = _max_term(time_cost, fn_info["time"])
                        aux_cost = _max_term(aux_cost, fn_info["space"])
                        total_call = _mul_term(loop_factor, fn_info["time"])
                        self.operations.append({
                            "id": self._next_id("call"),
                            "kind": "function_call",
                            "label": f"Call {fname}()",
                            "countOrCost": _format_big_o(fn_info["time"]),
                            "complexity": _format_big_o(total_call),
                            "detail": f"Invokes {fname}() at line {lineno}",
                            "lines": [lineno],
                            "nestingDepth": len(loop_stack),
                            "fnName": fname,
                        })

                elif isinstance(node.func, ast.Attribute):
                    attr = node.func.attr
                    target_obj = node.func.value.id if isinstance(node.func.value, ast.Name) else "collection"
                    if attr == "sort":
                        time_cost = _max_term(time_cost, "n log n")
                        total_sort = _mul_term(loop_factor, "n log n")
                        self.operations.append({
                            "id": self._next_id("sort"),
                            "kind": "sorting",
                            "label": f"In-place sort ({target_obj}.sort)",
                            "countOrCost": "O(n log n)",
                            "complexity": _format_big_o(total_sort),
                            "detail": "In-place Timsort runs in O(n log n) time",
                            "lines": [lineno],
                            "nestingDepth": len(loop_stack),
                        })
                    elif attr in ("append", "add"):
                        if target_obj in self.collections and self.collections[target_obj].get("dynamic") and loop_factor != "1":
                            self.aux_collections[target_obj] = {"term": loop_factor, "line": lineno, "kind": self.collections[target_obj]["kind"]}
                            aux_cost = _max_term(aux_cost, loop_factor)
                            self.operations.append({
                                "id": self._next_id("store"),
                                "kind": "auxiliary_storage",
                                "label": f"Extra storage ({target_obj})",
                                "countOrCost": _format_big_o(loop_factor),
                                "complexity": _format_big_o(loop_factor),
                                "detail": f"{target_obj}.{attr}() grows by {loop_factor}",
                                "lines": [self.collections[target_obj]["line"], lineno],
                                "nestingDepth": len(loop_stack),
                            })
                        else:
                            self.operations.append({
                                "id": self._next_id("op"),
                                "kind": "collection_op",
                                "label": f"{target_obj}.{attr}()",
                                "countOrCost": "amortized O(1)",
                                "complexity": _format_big_o(loop_factor),
                                "detail": f"{attr}() is amortized O(1) per call",
                                "lines": [lineno],
                                "nestingDepth": len(loop_stack),
                            })
                    elif attr in ("insert", "remove", "index", "count"):
                        time_cost = _max_term(time_cost, "n")
                        total_op = _mul_term(loop_factor, "n")
                        self.operations.append({
                            "id": self._next_id("op"),
                            "kind": "collection_op",
                            "label": f"{target_obj}.{attr}()",
                            "countOrCost": "O(n) per call",
                            "complexity": _format_big_o(total_op),
                            "detail": f"List {attr}() shifts or scans up to n elements",
                            "lines": [lineno],
                            "nestingDepth": len(loop_stack),
                        })
                    elif attr == "pop" and len(node.args) == 1 and isinstance(node.args[0], ast.Constant) and node.args[0].value == 0:
                        time_cost = _max_term(time_cost, "n")
                        total_op = _mul_term(loop_factor, "n")
                        self.operations.append({
                            "id": self._next_id("op"),
                            "kind": "collection_op",
                            "label": f"{target_obj}.pop(0)",
                            "countOrCost": "O(n) per call",
                            "complexity": _format_big_o(total_op),
                            "detail": "Removing from front shifts remaining elements",
                            "lines": [lineno],
                            "nestingDepth": len(loop_stack),
                        })

        return time_cost, aux_cost, []

    def _build_time_explanation(self, worst, determined):
        if not determined:
            return self.confidence_reason
        rec_ops = [op for op in self.operations if op["kind"] == "recursion"]
        if rec_ops:
            return rec_ops[0]["detail"] + "."
        sort_ops = [op for op in self.operations if op["kind"] == "sorting"]
        if sort_ops and worst == "n log n":
            return "Sorting dominates the runtime at O(n log n) comparisons."
        if worst == "1":
            return "Only a fixed number of operations execute, regardless of input size."
        if worst == "log n":
            return "The search space halves on each iteration, so steps grow logarithmically with input size."
        if worst == "n":
            if self.aux_collections:
                names = ", ".join(self.aux_collections.keys())
                return f"The algorithm processes n elements in a single pass and builds {names}."
            return "The loop visits each element once."
        if worst == "n log n":
            return "An O(log n) or sorting operation executes across n elements."
        if worst == "n^2":
            nested = [op for op in self.operations if op["kind"] == "nested_loop"]
            if nested:
                return "The inner loop runs up to n times for each of the n outer iterations."
            return "A linear-time operation runs inside a loop over n elements, producing quadratic work."
        if worst == "n^3":
            return "Three nested levels of linear iteration multiply to cubic time."
        if worst == "2^n":
            return "Each recursive call branches into multiple sub-calls, doubling work with each step."
        return "Operations scale according to the dominant control-flow structure."

    def _build_space_explanation(self, aux, input_space, aux_vars, determined):
        if not determined:
            return "Space growth cannot be determined reliably because control flow is dynamic."
        rec_ops = [op for op in self.operations if op["kind"] == "recursion"]
        if rec_ops and aux in ("n", "log n"):
            return f"The call stack grows up to {_format_big_o(aux)} depth during recursion."
        if aux == "1":
            if input_space == "O(n)":
                return "Only a constant number of additional variables are used alongside the O(n) input."
            return "Only a constant number of additional variables are used."
        if self.aux_collections:
            names = ", ".join(self.aux_collections.keys())
            return f"Auxiliary storage ({names}) grows to {_format_big_o(aux)} as input grows."
        return f"Additional memory allocation scales at {_format_big_o(aux)}."


def main():
    raw = sys.stdin.read()
    try:
        payload = json.loads(raw)
    except Exception as e:
        print(json.dumps({"error": str(e)}))
        return

    source = payload.get("source", "")
    if not source.strip():
        print(json.dumps({
            "language": "python",
            "determined": False,
            "time": {"bestCase": None, "averageCase": None, "worstCase": "Undetermined", "casesDiffer": False, "explanation": "Editor is empty."},
            "space": {"auxiliary": "Undetermined", "callStack": "Undetermined", "input": "O(1)", "inputVariables": [], "auxiliaryVariables": [], "explanation": "Write Python code to analyze complexity."},
            "inputs": [],
            "operations": [],
            "sourceLocations": [],
            "confidence": "needs_review",
            "confidenceReason": "No source code provided to analyze.",
            "limitations": ["Provide Python code to run static complexity analysis."],
        }))
        return

    try:
        analyzer = StaticAnalyzer(source)
        result = analyzer.analyze()
        print(json.dumps(result))
    except SyntaxError as e:
        print(json.dumps({
            "language": "python",
            "determined": False,
            "time": {"bestCase": None, "averageCase": None, "worstCase": "Undetermined", "casesDiffer": False, "explanation": f"SyntaxError on line {e.lineno or 1}: {e.msg}"},
            "space": {"auxiliary": "Undetermined", "callStack": "Undetermined", "input": "O(1)", "inputVariables": [], "auxiliaryVariables": [], "explanation": "Fix the syntax error so static analysis can parse the program."},
            "inputs": [],
            "operations": [],
            "sourceLocations": [],
            "confidence": "needs_review",
            "confidenceReason": f"SyntaxError on line {e.lineno or 1}: {e.msg}",
            "limitations": ["Valid Python syntax is required for static AST analysis."],
        }))


if __name__ == "__main__":
    main()
