import ast
import io
import json
try:
    import resource
except ImportError:
    resource = None
import sys
import traceback
import builtins as _builtins_module

MAX_STEPS = 2500
MAX_STDOUT_CHARS = 65536
MAX_COLLECTION_SERIALIZE = 24

RESTRICTED_DUNDERS = frozenset({
    "__subclasses__",
    "__globals__",
    "__builtins__",
    "__import__",
    "__loader__",
    "__spec__",
    "__code__",
    "__closure__",
    "__bases__",
    "__mro__",
    "gi_frame",
    "gi_code",
    "cr_frame",
    "ag_frame",
    "f_globals",
    "f_locals",
    "f_builtins",
    "f_back",
})


class SafeTimeoutError(Exception):
    pass


class StepLimitExceeded(Exception):
    pass


class SandboxRestrictionError(PermissionError):
    def __init__(self, message, lineno=1):
        super().__init__(message)
        self.lineno = lineno


class _BoundedStdout:
    def __init__(self, limit=MAX_STDOUT_CHARS):
        self._limit = limit
        self._chunks = []
        self._length = 0
        self._truncated = False

    def write(self, text):
        if not isinstance(text, str):
            text = str(text)
        if not text:
            return 0
        if self._length >= self._limit:
            self._truncated = True
            return len(text)
        remaining = self._limit - self._length
        if len(text) > remaining:
            self._chunks.append(text[:remaining])
            self._length += remaining
            self._truncated = True
        else:
            self._chunks.append(text)
            self._length += len(text)
        return len(text)

    def flush(self):
        return None

    def getvalue(self):
        val = "".join(self._chunks)
        if self._truncated:
            return val + "\n... [output truncated]"
        return val


def _make_safe_builtins(stdin_lines):
    stdin_iter = iter(stdin_lines)

    def safe_input(prompt=""):
        if prompt:
            sys.stdout.write(str(prompt))
        try:
            return next(stdin_iter)
        except StopIteration:
            raise EOFError("EOF when reading a line (no more test input)")

    allowed_modules = {
        "math",
        "random",
        "collections",
        "itertools",
        "functools",
        "bisect",
        "heapq",
        "string",
        "re",
        "json",
        "datetime",
        "decimal",
        "fractions",
        "statistics",
        "copy",
        "typing",
        "dataclasses",
        "enum",
        "operator",
        "array",
    }

    real_import = _builtins_module.__import__

    def safe_import(name, globals=None, locals=None, fromlist=(), level=0):
        top = name.split(".")[0]
        if top not in allowed_modules:
            raise ImportError(f"Module '{name}' is not available in the CodeTrace sandbox")
        return real_import(name, globals, locals, fromlist, level)

    blocked = {
        "open",
        "eval",
        "exec",
        "compile",
        "__import__",
        "input",
        "breakpoint",
        "exit",
        "quit",
        "help",
        "license",
        "credits",
        "copyright",
    }

    real_getattr = _builtins_module.getattr

    def safe_getattr(obj, name, *default):
        if isinstance(name, str) and name in RESTRICTED_DUNDERS:
            raise PermissionError(f"Access to restricted attribute '{name}' is blocked in the CodeTrace sandbox")
        return real_getattr(obj, name, *default)

    safe_b = {}
    for k in dir(_builtins_module):
        if k not in blocked:
            safe_b[k] = getattr(_builtins_module, k)

    safe_b["__import__"] = safe_import
    safe_b["input"] = safe_input
    safe_b["getattr"] = safe_getattr
    return safe_b


def _is_heap_object(val):
    if isinstance(val, (list, dict, set, tuple)):
        return True
    if callable(val) and hasattr(val, "__code__") and getattr(val.__code__, "co_filename", "") == "<user_code>":
        return True
    if hasattr(val, "__dict__") and not isinstance(val, type):
        cls = type(val)
        if getattr(cls, "__module__", "") == "__main__" or getattr(cls, "__module__", "") == "builtins":
            # User-defined class instances
            if cls.__module__ != "builtins":
                return True
    return False


class ObjectRegistry:
    def __init__(self):
        self._pinned = []
        self._id_map = {}
        self._type_counts = {}
        self._meta = {}

    def register(self, obj):
        py_id = id(obj)
        if py_id in self._id_map:
            return self._id_map[py_id]

        self._pinned.append(obj)
        obj_id = f"obj_{len(self._pinned)}"
        self._id_map[py_id] = obj_id

        if isinstance(obj, list):
            kind = "list"
            base = "List"
        elif isinstance(obj, dict):
            kind = "dict"
            base = "Dict"
        elif isinstance(obj, set):
            kind = "set"
            base = "Set"
        elif isinstance(obj, tuple):
            kind = "tuple"
            base = "Tuple"
        elif callable(obj) and hasattr(obj, "__code__"):
            kind = "function"
            base = f"Function ({getattr(obj, '__name__', 'fn')})"
        else:
            kind = "instance"
            base = type(obj).__name__

        count = self._type_counts.get(base, 0) + 1
        self._type_counts[base] = count
        label = base if kind == "function" else f"{base} #{count}"
        self._meta[obj_id] = {
            "id": obj_id,
            "kind": kind,
            "typeName": type(obj).__name__,
            "label": label,
            "pyObj": obj,
        }
        return obj_id

    def encode_value(self, val, seen_ids=None):
        if seen_ids is None:
            seen_ids = set()

        if val is None:
            return {"kind": "primitive", "type": "NoneType", "repr": "None", "value": None}
        if isinstance(val, bool):
            return {"kind": "primitive", "type": "bool", "repr": repr(val), "value": val}
        if isinstance(val, int):
            return {"kind": "primitive", "type": "int", "repr": repr(val), "value": val if abs(val) < 10**15 else str(val)}
        if isinstance(val, float):
            return {"kind": "primitive", "type": "float", "repr": repr(val), "value": val if abs(val) < 1e300 else str(val)}
        if isinstance(val, str):
            r = repr(val)
            if len(r) > 60:
                r = r[:57] + "..." + r[-1]
            return {"kind": "primitive", "type": "str", "repr": r, "value": val[:200]}

        if _is_heap_object(val):
            obj_id = self.register(val)
            return {"kind": "ref", "objectId": obj_id}

        # Fallback primitive-like repr (range, slice, type, builtin fn, etc.)
        try:
            r = repr(val)
        except Exception:
            r = f"<{type(val).__name__}>"
        if len(r) > 64:
            r = r[:61] + "..."
        return {"kind": "primitive", "type": type(val).__name__, "repr": r, "value": r}

    def snapshot_reachable_objects(self, root_refs, include_unreferenced=True):
        objects = {}
        queue = list(root_refs)
        visited = set()

        def build_entry(obj_id, is_unreferenced=False):
            meta = self._meta[obj_id]
            obj = meta["pyObj"]
            kind = meta["kind"]

            entry = {
                "id": obj_id,
                "kind": kind,
                "typeName": meta["typeName"],
                "label": meta["label"],
                "length": None,
                "elements": None,
                "entries": None,
                "attributes": None,
                "truncated": False,
                "omittedCount": 0,
                "preview": "",
                "unreferenced": is_unreferenced,
            }

            if kind in ("list", "tuple"):
                n = len(obj)
                entry["length"] = n
                elems = []
                if n <= MAX_COLLECTION_SERIALIZE:
                    iterable = list(enumerate(obj))
                else:
                    head = [(i, obj[i]) for i in range(16)]
                    tail = [(i, obj[i]) for i in range(n - 8, n)]
                    iterable = head + tail
                    entry["truncated"] = True
                    entry["omittedCount"] = n - 24

                for idx, item in iterable:
                    enc = self.encode_value(item)
                    if not is_unreferenced and enc["kind"] == "ref":
                        queue.append(enc["objectId"])
                    elems.append({"index": idx, "value": enc})
                entry["elements"] = elems
                entry["preview"] = self._format_seq_preview(obj, kind)

            elif kind == "set":
                n = len(obj)
                entry["length"] = n
                elems = []
                items = list(obj)
                if n > MAX_COLLECTION_SERIALIZE:
                    items = items[:MAX_COLLECTION_SERIALIZE]
                    entry["truncated"] = True
                    entry["omittedCount"] = n - MAX_COLLECTION_SERIALIZE
                for idx, item in enumerate(items):
                    enc = self.encode_value(item)
                    if not is_unreferenced and enc["kind"] == "ref":
                        queue.append(enc["objectId"])
                    elems.append({"index": idx, "value": enc})
                entry["elements"] = elems
                entry["preview"] = self._format_seq_preview(items, "set", total=n)

            elif kind == "dict":
                n = len(obj)
                entry["length"] = n
                entries = []
                items = list(obj.items())
                if n > MAX_COLLECTION_SERIALIZE:
                    items = items[:MAX_COLLECTION_SERIALIZE]
                    entry["truncated"] = True
                    entry["omittedCount"] = n - MAX_COLLECTION_SERIALIZE
                for k, v in items:
                    enc_v = self.encode_value(v)
                    if not is_unreferenced and enc_v["kind"] == "ref":
                        queue.append(enc_v["objectId"])
                    try:
                        k_repr = repr(k)
                    except Exception:
                        k_repr = str(k)
                    entries.append({"key": k_repr, "value": enc_v})
                entry["entries"] = entries
                entry["preview"] = self._format_dict_preview(obj)

            elif kind == "function":
                entry["preview"] = f"def {getattr(obj, '__name__', 'fn')}(...)"

            elif kind == "instance":
                attrs = []
                try:
                    d = vars(obj)
                except Exception:
                    d = {}
                for k, v in d.items():
                    if str(k).startswith("__"):
                        continue
                    enc_v = self.encode_value(v)
                    if not is_unreferenced and enc_v["kind"] == "ref":
                        queue.append(enc_v["objectId"])
                    attrs.append({"name": str(k), "value": enc_v})
                entry["attributes"] = attrs
                entry["length"] = len(attrs)
                entry["preview"] = f"{meta['typeName']}({', '.join(a['name'] for a in attrs[:4])})"

            return entry

        while queue:
            obj_id = queue.pop(0)
            if obj_id in visited or obj_id not in self._meta:
                continue
            visited.add(obj_id)
            objects[obj_id] = build_entry(obj_id, is_unreferenced=False)

        if include_unreferenced:
            # Keep up to 6 most recently unreferenced data objects visible as unreferenced
            unref_ids = [
                oid
                for oid, meta in self._meta.items()
                if oid not in visited and meta["kind"] != "function"
            ]
            for oid in unref_ids[-6:]:
                objects[oid] = build_entry(oid, is_unreferenced=True)

        return objects

    def _format_seq_preview(self, seq, kind, total=None):
        lbr, rbr = ("[", "]") if kind == "list" else ("(", ")") if kind == "tuple" else ("{", "}")
        n = total if total is not None else len(seq)
        if n == 0:
            return "set()" if kind == "set" else f"{lbr}{rbr}"
        parts = []
        for item in list(seq)[:6]:
            if _is_heap_object(item):
                oid = self.register(item)
                parts.append(self._meta[oid]["label"])
            else:
                r = repr(item)
                parts.append(r if len(r) <= 16 else r[:13] + "...")
        if n > 6:
            parts.append(f"... +{n - 6}")
        return f"{lbr}{', '.join(parts)}{rbr}"

    def _format_dict_preview(self, d):
        if len(d) == 0:
            return "{}"
        parts = []
        for k, v in list(d.items())[:4]:
            kr = repr(k)
            if _is_heap_object(v):
                oid = self.register(v)
                vr = self._meta[oid]["label"]
            else:
                vr = repr(v)
                if len(vr) > 16:
                    vr = vr[:13] + "..."
            parts.append(f"{kr}: {vr}")
        if len(d) > 4:
            parts.append(f"... +{len(d) - 4}")
        return "{" + ", ".join(parts) + "}"


def _is_pure_expr(node):
    """Return True if AST node can be safely evaluated without calling user functions or mutating state."""
    safe_nodes = (
        ast.Name,
        ast.Constant,
        ast.Attribute,
        ast.Subscript,
        ast.Slice,
        ast.BinOp,
        ast.UnaryOp,
        ast.Compare,
        ast.BoolOp,
        ast.IfExp,
        ast.List,
        ast.Tuple,
        ast.Set,
        ast.Dict,
        ast.Load,
    )
    for child in ast.walk(node):
        if isinstance(child, ast.Call):
            if isinstance(child.func, ast.Name) and child.func.id in ("len", "abs", "min", "max", "sum", "bool", "int", "float", "str", "range"):
                continue
            return False
        if not isinstance(child, safe_nodes) and not isinstance(
            child,
            (
                ast.operator,
                ast.unaryop,
                ast.cmpop,
                ast.boolop,
            ),
        ):
            return False
    return True


def _safe_eval_expr(node, f_globals, f_locals, source_lines):
    if not _is_pure_expr(node):
        return None
    try:
        code = compile(ast.Expression(body=node), "<expr_eval>", "eval")
        return eval(code, f_globals, f_locals)
    except Exception:
        return None


def _get_source_segment(source, node):
    try:
        seg = ast.get_source_segment(source, node)
        if seg:
            return seg.strip()
    except Exception:
        pass
    return ""


def _format_val_inline(val):
    if isinstance(val, str):
        r = repr(val)
        return r if len(r) <= 24 else r[:21] + "..." + r[-1]
    if isinstance(val, (list, tuple, dict, set)):
        r = repr(val)
        return r if len(r) <= 32 else r[:29] + "..."
    return repr(val)


def _build_expr_steps(node, f_globals, f_locals, source):
    """Build real post-order sub-expression evaluation steps for pure BinOp expressions."""
    if not isinstance(node, ast.BinOp) or not _is_pure_expr(node):
        return []

    op_map = {
        ast.Add: "+",
        ast.Sub: "-",
        ast.Mult: "*",
        ast.Div: "/",
        ast.FloorDiv: "//",
        ast.Mod: "%",
        ast.Pow: "**",
    }
    steps = []

    def walk_binop(n):
        if not isinstance(n, ast.BinOp):
            val = _safe_eval_expr(n, f_globals, f_locals, [])
            return _format_val_inline(val), val
        l_str, l_val = walk_binop(n.left)
        r_str, r_val = walk_binop(n.right)
        op_sym = op_map.get(type(n.op), "?")
        res_val = _safe_eval_expr(n, f_globals, f_locals, [])
        expr_src = _get_source_segment(source, n)
        steps.append(
            {
                "expr": expr_src,
                "substituted": f"{l_str} {op_sym} {r_str}",
                "result": _format_val_inline(res_val),
            }
        )
        return _format_val_inline(res_val), res_val

    try:
        walk_binop(node)
    except Exception:
        return []
    return steps[:5]


def _analyze_ast(source):
    tree = ast.parse(source)
    for node in ast.walk(tree):
        if isinstance(node, ast.Attribute) and node.attr in RESTRICTED_DUNDERS:
            raise SandboxRestrictionError(
                f"Access to restricted attribute '{node.attr}' is blocked in the CodeTrace sandbox",
                lineno=getattr(node, "lineno", 1),
            )
    line_info = {}
    stmt_start_lines = set()
    multiline_stmt_text = {}
    source_lines = source.splitlines()

    def collect_lines(stmts):
        lines = set()
        for s in stmts:
            for n in ast.walk(s):
                if hasattr(n, "lineno"):
                    lines.add(n.lineno)
        return lines

    simple_multiline_types = (ast.Assign, ast.AugAssign, ast.AnnAssign, ast.Return, ast.Expr)

    for node in ast.walk(tree):
        if not hasattr(node, "lineno"):
            continue
        ln = node.lineno
        if isinstance(node, ast.stmt):
            stmt_start_lines.add(ln)
            end_ln = getattr(node, "end_lineno", None)
            if isinstance(node, simple_multiline_types) and end_ln and end_ln > ln:
                joined = " ".join(
                    line.strip()
                    for line in source_lines[ln - 1 : end_ln]
                    if line.strip()
                )
                if len(joined) > 96:
                    joined = joined[:93] + "..."
                multiline_stmt_text.setdefault(ln, joined)
        if isinstance(node, ast.If):
            line_info[ln] = {
                "stmtType": "If",
                "testNode": node.test,
                "testSrc": _get_source_segment(source, node.test),
                "bodyLines": collect_lines(node.body),
                "elseLines": collect_lines(node.orelse),
            }
        elif isinstance(node, ast.While):
            line_info[ln] = {
                "stmtType": "While",
                "testNode": node.test,
                "testSrc": _get_source_segment(source, node.test),
                "bodyLines": collect_lines(node.body),
                "elseLines": collect_lines(node.orelse),
            }
        elif isinstance(node, ast.For):
            target_vars = []
            for tchild in ast.walk(node.target):
                if isinstance(tchild, ast.Name) and tchild.id not in target_vars:
                    target_vars.append(tchild.id)
            line_info[ln] = {
                "stmtType": "For",
                "targetSrc": _get_source_segment(source, node.target),
                "targetVars": target_vars,
                "iterNode": node.iter,
                "iterSrc": _get_source_segment(source, node.iter),
                "bodyLines": collect_lines(node.body),
            }
        elif isinstance(node, ast.Assign):
            line_info.setdefault(
                ln,
                {
                    "stmtType": "Assign",
                    "targets": [_get_source_segment(source, t) for t in node.targets],
                    "valueNode": node.value,
                    "valueSrc": _get_source_segment(source, node.value),
                    "hasSubscriptTarget": any(isinstance(t, ast.Subscript) for t in node.targets),
                    "hasAttrTarget": any(isinstance(t, ast.Attribute) for t in node.targets),
                },
            )
        elif isinstance(node, ast.AugAssign):
            line_info.setdefault(
                ln,
                {
                    "stmtType": "AugAssign",
                    "targetSrc": _get_source_segment(source, node.target),
                    "valueSrc": _get_source_segment(source, node.value),
                    "node": node,
                },
            )
        elif isinstance(node, ast.Return):
            line_info.setdefault(
                ln,
                {
                    "stmtType": "Return",
                    "valueSrc": _get_source_segment(source, node.value) if node.value else "None",
                },
            )
        elif isinstance(node, ast.FunctionDef):
            line_info.setdefault(
                ln,
                {
                    "stmtType": "FunctionDef",
                    "name": node.name,
                },
            )
        elif isinstance(node, ast.ClassDef):
            line_info.setdefault(
                ln,
                {
                    "stmtType": "ClassDef",
                    "name": node.name,
                },
            )
        elif isinstance(node, ast.Expr):
            if isinstance(node.value, ast.Call):
                call = node.value
                func_name = _get_source_segment(source, call.func)
                attr_name = call.func.attr if isinstance(call.func, ast.Attribute) else None
                recv_src = _get_source_segment(source, call.func.value) if isinstance(call.func, ast.Attribute) else None
                line_info.setdefault(
                    ln,
                    {
                        "stmtType": "ExprCall",
                        "funcName": func_name,
                        "attrName": attr_name,
                        "recvSrc": recv_src,
                        "argNodes": list(call.args),
                        "argSrcs": [_get_source_segment(source, a) for a in call.args],
                    },
                )
            else:
                line_info.setdefault(ln, {"stmtType": "Expr"})

        # Also index any Subscript nodes on each line for rich IndexError/KeyError diagnostics
        subscripts = []
        for child in ast.walk(node):
            if isinstance(child, ast.Subscript) and getattr(child, "lineno", None) == ln:
                subscripts.append(child)
        if subscripts and ln in line_info:
            line_info[ln]["subscripts"] = subscripts
        elif subscripts:
            line_info[ln] = {"stmtType": "Other", "subscripts": subscripts}

    return tree, line_info, stmt_start_lines, multiline_stmt_text


class PythonTracer:
    def __init__(self, source, stdin_lines):
        self.source = source
        self.source_lines = source.splitlines()
        self.stdin_lines = stdin_lines
        self.registry = ObjectRegistry()
        self.steps = []
        self.frames = []
        self.frame_seq = 0
        self.stdout_buf = _BoundedStdout(MAX_STDOUT_CHARS)
        self._emitted_stdout_len = 0
        self.tree, self.line_info, self.stmt_start_lines, self.multiline_stmt_text = _analyze_ast(source)
        self.loop_counters = {}  # (frame_id, for_lineno) -> iteration count
        self.finished = False
        self.error_info = None

    def _capture_frame_vars(self, py_frame):
        # For module frame, f_locals == f_globals
        raw = py_frame.f_locals
        vars_dict = {}
        root_refs = []
        is_module = py_frame.f_code.co_name == "<module>"
        for k, v in raw.items():
            if k.startswith("__"):
                continue
            if is_module and isinstance(v, type(_builtins_module)):
                continue
            # Skip imported builtins or typing artifacts if any
            enc = self.registry.encode_value(v)
            vars_dict[k] = enc
            if enc["kind"] == "ref":
                root_refs.append(enc["objectId"])
        return vars_dict, root_refs

    def _snapshot_state(self):
        frames_snap = []
        all_root_refs = []
        for fmeta in self.frames:
            py_f = fmeta["pyFrame"]
            vars_dict, root_refs = self._capture_frame_vars(py_f)
            all_root_refs.extend(root_refs)
            frames_snap.append(
                {
                    "frameId": fmeta["frameId"],
                    "name": fmeta["name"],
                    "lineno": py_f.f_lineno,
                    "isGlobal": fmeta["isGlobal"],
                    "variables": vars_dict,
                }
            )
        objects = self.registry.snapshot_reachable_objects(all_root_refs)
        return {"frames": frames_snap, "objects": objects}

    def _compute_diff(self, prev_snap, curr_snap, active_frame_id):
        diffs = []
        prev_frames = {f["frameId"]: f for f in prev_snap["frames"]}
        curr_frames = {f["frameId"]: f for f in curr_snap["frames"]}

        # Compare variables in active frame (or all matching frames)
        for fid, cf in curr_frames.items():
            pf = prev_frames.get(fid)
            if not pf:
                continue
            pvars = pf["variables"]
            cvars = cf["variables"]
            for var_name, cval in cvars.items():
                if var_name not in pvars:
                    is_existing_ref = (
                        cval.get("kind") == "ref"
                        and cval.get("objectId") in prev_snap["objects"]
                    )
                    diffs.append(
                        {
                            "kind": "ReferenceAssigned" if is_existing_ref else "VariableCreated",
                            "frameId": fid,
                            "frameName": cf["name"],
                            "variable": var_name,
                            "before": None,
                            "after": cval,
                        }
                    )
                else:
                    pval = pvars[var_name]
                    if pval != cval:
                        is_ref = pval.get("kind") == "ref" or cval.get("kind") == "ref"
                        diffs.append(
                            {
                                "kind": "ReferenceAssigned" if is_ref else "VariableUpdated",
                                "frameId": fid,
                                "frameName": cf["name"],
                                "variable": var_name,
                                "before": pval,
                                "after": cval,
                            }
                        )
            for var_name, pval in pvars.items():
                if var_name not in cvars:
                    diffs.append(
                        {
                            "kind": "VariableDeleted",
                            "frameId": fid,
                            "frameName": cf["name"],
                            "variable": var_name,
                            "before": pval,
                            "after": None,
                        }
                    )

        # Compare objects for mutations
        pobjs = prev_snap["objects"]
        cobjs = curr_snap["objects"]
        for oid, cobj in cobjs.items():
            if oid not in pobjs:
                diffs.append(
                    {
                        "kind": "ObjectCreated",
                        "objectId": oid,
                        "label": cobj["label"],
                        "objectKind": cobj["kind"],
                    }
                )
                continue
            pobj = pobjs[oid]
            if cobj["kind"] == "set":
                def _val_key(v):
                    if v.get("kind") == "ref":
                        return ("ref", v.get("objectId"))
                    return ("prim", v.get("type"), v.get("repr"))

                pelems = {_val_key(e["value"]): e for e in (pobj["elements"] or [])}
                celems = {_val_key(e["value"]): e for e in (cobj["elements"] or [])}
                for vk, celem in celems.items():
                    if vk not in pelems:
                        diffs.append(
                            {
                                "kind": "CollectionElementAdded",
                                "objectId": oid,
                                "label": cobj["label"],
                                "index": celem["index"],
                                "before": None,
                                "after": celem["value"],
                            }
                        )
                for vk, pelem in pelems.items():
                    if vk not in celems:
                        diffs.append(
                            {
                                "kind": "CollectionElementRemoved",
                                "objectId": oid,
                                "label": cobj["label"],
                                "before": pelem["value"],
                                "after": None,
                            }
                        )
            elif cobj["kind"] in ("list", "tuple"):
                pelems = {e["index"]: e["value"] for e in (pobj["elements"] or [])}
                celems = {e["index"]: e["value"] for e in (cobj["elements"] or [])}
                for idx, cval in celems.items():
                    if idx not in pelems:
                        diffs.append(
                            {
                                "kind": "CollectionElementAdded",
                                "objectId": oid,
                                "label": cobj["label"],
                                "key": f"[{idx}]",
                                "index": idx,
                                "before": None,
                                "after": cval,
                            }
                        )
                    elif pelems[idx] != cval:
                        diffs.append(
                            {
                                "kind": "CollectionElementUpdated",
                                "objectId": oid,
                                "label": cobj["label"],
                                "key": f"[{idx}]",
                                "index": idx,
                                "before": pelems[idx],
                                "after": cval,
                            }
                        )
                for idx, pval in pelems.items():
                    if idx not in celems:
                        diffs.append(
                            {
                                "kind": "CollectionElementRemoved",
                                "objectId": oid,
                                "label": cobj["label"],
                                "key": f"[{idx}]",
                                "index": idx,
                                "before": pval,
                                "after": None,
                            }
                        )
            elif cobj["kind"] == "dict":
                pentries = {e["key"]: e["value"] for e in (pobj["entries"] or [])}
                centries = {e["key"]: e["value"] for e in (cobj["entries"] or [])}
                for k, cval in centries.items():
                    if k not in pentries:
                        diffs.append(
                            {
                                "kind": "CollectionElementAdded",
                                "objectId": oid,
                                "label": cobj["label"],
                                "key": k,
                                "before": None,
                                "after": cval,
                            }
                        )
                    elif pentries[k] != cval:
                        diffs.append(
                            {
                                "kind": "CollectionElementUpdated",
                                "objectId": oid,
                                "label": cobj["label"],
                                "key": k,
                                "before": pentries[k],
                                "after": cval,
                            }
                        )
                for k, pval in pentries.items():
                    if k not in centries:
                        diffs.append(
                            {
                                "kind": "CollectionElementRemoved",
                                "objectId": oid,
                                "label": cobj["label"],
                                "key": k,
                                "before": pval,
                                "after": None,
                            }
                        )
            elif cobj["kind"] == "instance":
                pattrs = {a["name"]: a["value"] for a in (pobj["attributes"] or [])}
                cattrs = {a["name"]: a["value"] for a in (cobj["attributes"] or [])}
                for k, cval in cattrs.items():
                    if k not in pattrs or pattrs[k] != cval:
                        diffs.append(
                            {
                                "kind": "ObjectMutated",
                                "objectId": oid,
                                "label": cobj["label"],
                                "key": k,
                                "before": pattrs.get(k),
                                "after": cval,
                            }
                        )

        return diffs

    def _prepare_line_meta(self, py_frame, lineno):
        info = self.line_info.get(lineno, {})
        meta = {"stmtType": info.get("stmtType", "Other")}

        if info.get("stmtType") in ("If", "While"):
            test_node = info["testNode"]
            meta["testSrc"] = info["testSrc"]
            meta["bindings"] = []
            seen_names = set()
            for child in ast.walk(test_node):
                if isinstance(child, ast.Name) and child.id not in seen_names:
                    seen_names.add(child.id)
                    if child.id in py_frame.f_locals:
                        meta["bindings"].append({"name": child.id, "repr": _format_val_inline(py_frame.f_locals[child.id])})
                    elif child.id in py_frame.f_globals:
                        meta["bindings"].append({"name": child.id, "repr": _format_val_inline(py_frame.f_globals[child.id])})

            # Evaluate pure comparison or test expression
            if isinstance(test_node, ast.Compare) and len(test_node.ops) == 1 and len(test_node.comparators) == 1:
                left_val = _safe_eval_expr(test_node.left, py_frame.f_globals, py_frame.f_locals, self.source_lines)
                right_val = _safe_eval_expr(test_node.comparators[0], py_frame.f_globals, py_frame.f_locals, self.source_lines)
                op_str = _get_source_segment(self.source, test_node)
                if left_val is not None or _is_pure_expr(test_node.left):
                    op_map = {
                        ast.Eq: "==",
                        ast.NotEq: "!=",
                        ast.Lt: "<",
                        ast.LtE: "<=",
                        ast.Gt: ">",
                        ast.GtE: ">=",
                        ast.Is: "is",
                        ast.IsNot: "is not",
                        ast.In: "in",
                        ast.NotIn: "not in",
                    }
                    op_sym = op_map.get(type(test_node.ops[0]), "?")
                    if _is_pure_expr(test_node.left) and _is_pure_expr(test_node.comparators[0]):
                        left_repr = _format_val_inline(left_val)
                        right_repr = _format_val_inline(right_val)
                        meta["evaluated"] = f"{left_repr} {op_sym} {right_repr}"
                        meta["comparison"] = {
                            "leftExpr": _get_source_segment(self.source, test_node.left),
                            "leftVal": left_repr,
                            "op": op_sym,
                            "rightExpr": _get_source_segment(self.source, test_node.comparators[0]),
                            "rightVal": right_repr,
                        }
            val = _safe_eval_expr(test_node, py_frame.f_globals, py_frame.f_locals, self.source_lines)
            if _is_pure_expr(test_node):
                meta["evaluatedBool"] = bool(val)

        elif info.get("stmtType") == "Assign":
            val_node = info.get("valueNode")
            if isinstance(val_node, ast.BinOp):
                expr_steps = _build_expr_steps(val_node, py_frame.f_globals, py_frame.f_locals, self.source)
                if expr_steps:
                    meta["exprSteps"] = expr_steps

        elif info.get("stmtType") == "For":
            iter_node = info["iterNode"]
            iter_val = _safe_eval_expr(iter_node, py_frame.f_globals, py_frame.f_locals, self.source_lines)
            total_len = None
            if iter_val is not None:
                try:
                    total_len = len(iter_val)
                except Exception:
                    total_len = None
            elif (
                isinstance(iter_node, ast.Call)
                and isinstance(iter_node.func, ast.Name)
                and iter_node.func.id in ("enumerate", "reversed")
                and len(iter_node.args) >= 1
            ):
                base_val = _safe_eval_expr(iter_node.args[0], py_frame.f_globals, py_frame.f_locals, self.source_lines)
                if base_val is not None:
                    try:
                        total_len = len(base_val)
                    except Exception:
                        total_len = None
            meta["targetSrc"] = info["targetSrc"]
            meta["iterSrc"] = info["iterSrc"]
            meta["totalLen"] = total_len

        elif info.get("stmtType") == "ExprCall" and info.get("funcName") == "print":
            bindings = []
            seen_names = set()
            for arg_node in info.get("argNodes", []):
                if isinstance(arg_node, ast.Name) and arg_node.id not in seen_names:
                    seen_names.add(arg_node.id)
                    if arg_node.id in py_frame.f_locals:
                        bindings.append({"name": arg_node.id, "repr": _format_val_inline(py_frame.f_locals[arg_node.id])})
                    elif arg_node.id in py_frame.f_globals:
                        bindings.append({"name": arg_node.id, "repr": _format_val_inline(py_frame.f_globals[arg_node.id])})
            if bindings:
                meta["bindings"] = bindings

        if "subscripts" in info:
            sub_details = []
            for sub in info["subscripts"]:
                seq_val = _safe_eval_expr(sub.value, py_frame.f_globals, py_frame.f_locals, self.source_lines)
                idx_val = _safe_eval_expr(sub.slice, py_frame.f_globals, py_frame.f_locals, self.source_lines)
                if _is_pure_expr(sub.value) and _is_pure_expr(sub.slice):
                    seq_len = None
                    try:
                        seq_len = len(seq_val)
                    except Exception:
                        pass
                    sub_details.append(
                        {
                            "target": _get_source_segment(self.source, sub.value),
                            "index": idx_val if isinstance(idx_val, (int, str)) else repr(idx_val),
                            "length": seq_len,
                            "availableRange": f"0–{seq_len - 1}" if isinstance(seq_len, int) and seq_len > 0 else None,
                        }
                    )
            if sub_details:
                meta["subscripts"] = sub_details

        return meta

    def _get_display_line(self, lineno):
        if lineno in self.multiline_stmt_text:
            return self.multiline_stmt_text[lineno]
        if 1 <= lineno <= len(self.source_lines):
            return self.source_lines[lineno - 1].strip()
        return ""

    def _emit_step(self, event_type, lineno, active_frame_id, state, diffs, stdout_delta="", detail=None):
        if len(self.steps) >= MAX_STEPS:
            raise StepLimitExceeded(f"Execution exceeded maximum of {MAX_STEPS} steps")
        code_line = self._get_display_line(lineno)
        raw_stdout = self.stdout_buf.getvalue()
        self._emitted_stdout_len = len(raw_stdout)
        full_stdout = raw_stdout
        if len(full_stdout) > MAX_STDOUT_CHARS:
            full_stdout = full_stdout[:MAX_STDOUT_CHARS] + "\n... [output truncated]"

        self.steps.append(
            {
                "step": len(self.steps) + 1,
                "eventType": event_type,
                "lineno": lineno,
                "sourceLine": code_line,
                "activeFrameId": active_frame_id,
                "frames": state["frames"],
                "objects": state["objects"],
                "diffs": diffs,
                "stdout": full_stdout,
                "stdoutDelta": stdout_delta,
                "detail": detail or {},
            }
        )

    def _finalize_pending_line(self, fmeta, next_lineno=None, return_val=None, is_return_event=False):
        lineno = fmeta["pendingLine"]
        if lineno is None:
            return
        prev_snap = fmeta["pendingSnap"]
        prev_stdout_len = fmeta["pendingStdoutLen"]
        meta = fmeta["pendingMeta"] or {}
        fmeta["pendingLine"] = None
        fmeta["pendingSnap"] = None
        fmeta["pendingMeta"] = None

        info = self.line_info.get(lineno, {})
        stmt_type = info.get("stmtType", "Other")

        # Handle For header
        if stmt_type == "For":
            body_lines = info.get("bodyLines", set())
            if next_lineno is not None and next_lineno in body_lines:
                key = (fmeta["frameId"], lineno)
                it_num = self.loop_counters.get(key, 0) + 1
                self.loop_counters[key] = it_num
                curr_snap = self._snapshot_state()
                diffs = self._compute_diff(prev_snap, curr_snap, fmeta["frameId"])
                target_name = info.get("targetSrc", "")
                target_vars = info.get("targetVars") or ([target_name] if target_name else [])
                target_val = None
                target_bindings = []
                for fr in curr_snap["frames"]:
                    if fr["frameId"] == fmeta["frameId"]:
                        if len(target_vars) == 1 and target_vars[0] in fr["variables"]:
                            target_val = fr["variables"][target_vars[0]]
                        for tv in target_vars:
                            if tv in fr["variables"]:
                                target_bindings.append({"name": tv, "value": fr["variables"][tv]})
                        break
                self._emit_step(
                    "LoopIteration",
                    lineno,
                    fmeta["frameId"],
                    curr_snap,
                    diffs,
                    detail={
                        "iteration": it_num,
                        "total": meta.get("totalLen"),
                        "target": target_name,
                        "iterSrc": info.get("iterSrc", ""),
                        "targetValue": target_val,
                        "targetBindings": target_bindings,
                    },
                )
            else:
                # Loop finished; reset counter for potential outer loop reuse
                self.loop_counters.pop((fmeta["frameId"], lineno), None)
            return

        curr_snap = self._snapshot_state()
        diffs = self._compute_diff(prev_snap, curr_snap, fmeta["frameId"])
        full_stdout = self.stdout_buf.getvalue()
        stdout_delta = full_stdout[max(prev_stdout_len, self._emitted_stdout_len):]

        # Skip pure multi-line literal/expression continuation lines that have no state/output effect
        if (
            lineno not in self.stmt_start_lines
            and not diffs
            and not stdout_delta
            and stmt_type not in ("If", "While", "For", "Return", "ExprCall")
        ):
            return

        # Handle Return
        if is_return_event and stmt_type == "Return":
            ret_enc = self.registry.encode_value(return_val)
            # Ensure returned heap object is in curr_snap objects
            if ret_enc["kind"] == "ref" and ret_enc["objectId"] not in curr_snap["objects"]:
                extra_objs = self.registry.snapshot_reachable_objects([ret_enc["objectId"]])
                curr_snap["objects"].update(extra_objs)
            self._emit_step(
                "FunctionReturned",
                lineno,
                fmeta["frameId"],
                curr_snap,
                diffs,
                stdout_delta=stdout_delta,
                detail={
                    "functionName": fmeta["name"],
                    "returnValue": ret_enc,
                    "expression": info.get("valueSrc", "None"),
                },
            )
            return

        # Handle Condition (If / While)
        if stmt_type in ("If", "While"):
            body_lines = info.get("bodyLines", set())
            if "evaluatedBool" in meta:
                cond_result = meta["evaluatedBool"]
            else:
                cond_result = next_lineno in body_lines if next_lineno is not None else False
            branch = "if" if (stmt_type == "If" and cond_result) else ("loop" if (stmt_type == "While" and cond_result) else ("else" if info.get("elseLines") else "skipped"))
            self._emit_step(
                "ConditionEvaluated",
                lineno,
                fmeta["frameId"],
                curr_snap,
                diffs,
                stdout_delta=stdout_delta,
                detail={
                    "kind": stmt_type,
                    "expression": meta.get("testSrc", ""),
                    "bindings": meta.get("bindings", []),
                    "evaluated": meta.get("evaluated"),
                    "comparison": meta.get("comparison"),
                    "result": cond_result,
                    "branch": branch,
                },
            )
            return

        # Determine primary event type from stdout / diffs / AST
        event_type = "ExpressionEvaluated"
        detail = {}
        display_line = self._get_display_line(lineno)

        if stdout_delta:
            event_type = "OutputWritten"
            detail = {"output": stdout_delta, "bindings": meta.get("bindings", [])}
        elif any(d["kind"] in ("CollectionElementAdded", "CollectionElementRemoved", "CollectionElementUpdated") for d in diffs):
            mut = next(d for d in diffs if d["kind"] in ("CollectionElementAdded", "CollectionElementRemoved", "CollectionElementUpdated"))
            event_type = mut["kind"]
            detail = {"expression": display_line}
        elif any(d["kind"] == "ObjectMutated" for d in diffs):
            event_type = "ObjectMutated"
            detail = {"expression": display_line}
        elif any(d["kind"] == "ReferenceAssigned" for d in diffs):
            event_type = "ReferenceAssigned"
            detail = {"expression": display_line, "exprSteps": meta.get("exprSteps")}
        elif any(d["kind"] == "VariableCreated" for d in diffs):
            event_type = "VariableCreated"
            detail = {"expression": display_line, "exprSteps": meta.get("exprSteps")}
        elif any(d["kind"] == "VariableUpdated" for d in diffs):
            event_type = "VariableUpdated"
            detail = {"expression": display_line, "exprSteps": meta.get("exprSteps")}
        elif any(d["kind"] == "ObjectCreated" for d in diffs):
            event_type = "ObjectCreated"
            detail = {"expression": display_line}
        elif stmt_type == "ExprCall" and info.get("attrName") in ("append", "extend", "insert", "pop", "remove", "clear", "sort", "reverse", "update", "add", "discard"):
            event_type = "ObjectMutated"
            detail = {"expression": display_line}

        self._emit_step(
            event_type,
            lineno,
            fmeta["frameId"],
            curr_snap,
            diffs,
            stdout_delta=stdout_delta,
            detail=detail,
        )

    def trace_dispatch(self, py_frame, event, arg):
        if py_frame.f_code.co_filename != "<user_code>":
            return None

        code_name = py_frame.f_code.co_name
        # Skip internal comprehension frames so list comprehensions execute cleanly as single steps
        if code_name in ("<listcomp>", "<dictcomp>", "<setcomp>", "<genexpr>"):
            return None

        if event == "call":
            self.frame_seq += 1
            fid = f"frame_{self.frame_seq}"
            is_global = code_name == "<module>"
            fmeta = {
                "frameId": fid,
                "name": "Global" if is_global else code_name,
                "isGlobal": is_global,
                "pyFrame": py_frame,
                "pendingLine": None,
                "pendingSnap": None,
                "pendingStdoutLen": len(self.stdout_buf.getvalue()),
                "pendingMeta": None,
                "lastException": None,
            }
            self.frames.append(fmeta)
            if not is_global:
                snap = self._snapshot_state()
                args_list = []
                argcount = py_frame.f_code.co_argcount
                varnames = py_frame.f_code.co_varnames[:argcount]
                for aname in varnames:
                    if aname in py_frame.f_locals:
                        args_list.append({"name": aname, "value": self.registry.encode_value(py_frame.f_locals[aname])})
                self._emit_step(
                    "FunctionCalled",
                    py_frame.f_lineno,
                    fid,
                    snap,
                    [],
                    detail={"functionName": code_name, "args": args_list},
                )
            return self.trace_dispatch

        # Find current frame metadata
        fmeta = None
        for f in reversed(self.frames):
            if f["pyFrame"] is py_frame:
                fmeta = f
                break
        if fmeta is None:
            return self.trace_dispatch

        if event == "line":
            lineno = py_frame.f_lineno
            fmeta["lastException"] = None
            if fmeta["pendingLine"] is not None:
                self._finalize_pending_line(fmeta, next_lineno=lineno)
            fmeta["pendingLine"] = lineno
            fmeta["pendingSnap"] = self._snapshot_state()
            fmeta["pendingStdoutLen"] = len(self.stdout_buf.getvalue())
            fmeta["pendingMeta"] = self._prepare_line_meta(py_frame, lineno)
            return self.trace_dispatch

        if event == "exception":
            exc_type, exc_val, _ = arg
            fmeta["lastException"] = {
                "type": exc_type.__name__,
                "message": str(exc_val),
                "lineno": py_frame.f_lineno,
                "meta": fmeta["pendingMeta"] or {},
                "snap": fmeta["pendingSnap"] or self._snapshot_state(),
            }
            return self.trace_dispatch

        if event == "return":
            if fmeta["lastException"] is not None and arg is None:
                # Frame exited due to exception; preserve originating frame error without duplicating on outer unwind
                exc = fmeta["lastException"]
                if self.error_info is None:
                    self.error_info = {
                        "type": exc["type"],
                        "message": exc["message"],
                        "lineno": exc["lineno"],
                        "subscripts": exc["meta"].get("subscripts", []),
                    }
                    self._emit_step(
                        "ExceptionThrown",
                        exc["lineno"],
                        fmeta["frameId"],
                        exc["snap"],
                        [],
                        detail=self.error_info,
                    )
                self.frames.pop()
                return None

            pending_stmt_type = (
                self.line_info.get(fmeta["pendingLine"], {}).get("stmtType")
                if fmeta["pendingLine"] is not None
                else None
            )
            if fmeta["pendingLine"] is not None:
                self._finalize_pending_line(fmeta, return_val=arg, is_return_event=True)
            if not fmeta["isGlobal"] and pending_stmt_type != "Return":
                snap = self._snapshot_state()
                ret_enc = self.registry.encode_value(arg)
                self._emit_step(
                    "FunctionReturned",
                    py_frame.f_lineno,
                    fmeta["frameId"],
                    snap,
                    [],
                    detail={"functionName": fmeta["name"], "returnValue": ret_enc, "expression": "None"},
                )

            if fmeta["isGlobal"]:
                self.finished = True

            if self.frames and self.frames[-1] is fmeta:
                self.frames.pop()
            return None

        return self.trace_dispatch

    def run(self):
        code_obj = compile(self.source, "<user_code>", "exec")
        safe_builtins = _make_safe_builtins(self.stdin_lines)
        user_globals = {"__builtins__": safe_builtins, "__name__": "__main__"}

        old_stdout = sys.stdout
        sys.stdout = self.stdout_buf
        status = "Executed"
        try:
            sys.settrace(self.trace_dispatch)
            exec(code_obj, user_globals, user_globals)
        except StepLimitExceeded as e:
            status = "Timeout"
            snap = self._snapshot_state() if self.frames else {"frames": [], "objects": {}}
            fid = self.frames[-1]["frameId"] if self.frames else "frame_1"
            ln = self.frames[-1]["pyFrame"].f_lineno if self.frames else 1
            self.error_info = {"type": "StepLimitExceeded", "message": str(e), "lineno": ln, "subscripts": []}
            self.steps.append(
                {
                    "step": len(self.steps) + 1,
                    "eventType": "Timeout",
                    "lineno": ln,
                    "sourceLine": self.source_lines[ln - 1].strip() if 1 <= ln <= len(self.source_lines) else "",
                    "activeFrameId": fid,
                    "frames": snap["frames"],
                    "objects": snap["objects"],
                    "diffs": [],
                    "stdout": self.stdout_buf.getvalue()[:MAX_STDOUT_CHARS],
                    "stdoutDelta": "",
                    "detail": self.error_info,
                }
            )
        except Exception as e:
            status = "Error"
            if self.error_info is None:
                tb = traceback.extract_tb(e.__traceback__)
                ln = 1
                for frame_summary in reversed(tb):
                    if frame_summary.filename == "<user_code>":
                        ln = frame_summary.lineno
                        break
                self.error_info = {"type": type(e).__name__, "message": str(e), "lineno": ln, "subscripts": []}
                snap = self.steps[-1] if self.steps else {"frames": [], "objects": {}}
                self.steps.append(
                    {
                        "step": len(self.steps) + 1,
                        "eventType": "RuntimeError",
                        "lineno": ln,
                        "sourceLine": self.source_lines[ln - 1].strip() if 1 <= ln <= len(self.source_lines) else "",
                        "activeFrameId": snap.get("activeFrameId", "frame_1"),
                        "frames": snap.get("frames", []),
                        "objects": snap.get("objects", {}),
                        "diffs": [],
                        "stdout": self.stdout_buf.getvalue()[:MAX_STDOUT_CHARS],
                        "stdoutDelta": "",
                        "detail": self.error_info,
                    }
                )
        finally:
            sys.settrace(None)
            sys.stdout = old_stdout

        return {
            "language": "python",
            "status": status,
            "steps": self.steps,
            "stdout": self.stdout_buf.getvalue()[:MAX_STDOUT_CHARS],
            "error": self.error_info,
        }


def main():
    if resource is not None:
        try:
            resource.setrlimit(resource.RLIMIT_CPU, (3, 3))
            resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
            resource.setrlimit(resource.RLIMIT_AS, (512 * 1024 * 1024, 512 * 1024 * 1024))
        except Exception:
            pass

    raw = sys.stdin.read()
    try:
        payload = json.loads(raw)
    except Exception as e:
        print(json.dumps({"language": "python", "status": "Error", "steps": [], "stdout": "", "error": {"type": "InvalidInput", "message": "Invalid input payload.", "lineno": 1}}))
        return

    source = payload.get("source", "")
    stdin_text = payload.get("stdin", "")
    stdin_lines = stdin_text.splitlines() if stdin_text else []

    if not source.strip():
        print(json.dumps({"language": "python", "status": "Executed", "steps": [], "stdout": "", "error": None}))
        return

    try:
        tracer = PythonTracer(source, stdin_lines)
    except SandboxRestrictionError as e:
        err = {
            "type": "SandboxError",
            "message": str(e),
            "lineno": e.lineno or 1,
            "subscripts": [],
        }
        print(
            json.dumps(
                {
                    "language": "python",
                    "status": "Error",
                    "steps": [
                        {
                            "step": 1,
                            "eventType": "RuntimeError",
                            "lineno": e.lineno or 1,
                            "sourceLine": source.splitlines()[(e.lineno or 1) - 1].strip() if source.splitlines() and 1 <= (e.lineno or 1) <= len(source.splitlines()) else "",
                            "activeFrameId": "frame_1",
                            "frames": [],
                            "objects": {},
                            "diffs": [],
                            "stdout": "",
                            "stdoutDelta": "",
                            "detail": err,
                        }
                    ],
                    "stdout": "",
                    "error": err,
                }
            )
        )
        return
    except SyntaxError as e:
        err = {
            "type": "SyntaxError",
            "message": e.msg or str(e),
            "lineno": e.lineno or 1,
            "offset": e.offset or 1,
            "subscripts": [],
        }
        print(
            json.dumps(
                {
                    "language": "python",
                    "status": "Error",
                    "steps": [
                        {
                            "step": 1,
                            "eventType": "RuntimeError",
                            "lineno": e.lineno or 1,
                            "sourceLine": source.splitlines()[(e.lineno or 1) - 1].strip() if source.splitlines() and 1 <= (e.lineno or 1) <= len(source.splitlines()) else "",
                            "activeFrameId": "frame_1",
                            "frames": [],
                            "objects": {},
                            "diffs": [],
                            "stdout": "",
                            "stdoutDelta": "",
                            "detail": err,
                        }
                    ],
                    "stdout": "",
                    "error": err,
                }
            )
        )
        return

    result = tracer.run()
    print(json.dumps(result))


if __name__ == "__main__":
    main()
