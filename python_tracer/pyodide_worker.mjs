import { parentPort } from "worker_threads";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { loadPyodide } from "pyodide";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TRACER_SOURCE = fs.readFileSync(path.join(__dirname, "tracer.py"), "utf8");
const COMPLEXITY_SOURCE = fs.readFileSync(path.join(__dirname, "complexity_analyzer.py"), "utf8");

let readyPromise = null;

function ensureReady() {
  if (!readyPromise) {
    readyPromise = (async () => {
      const py = await loadPyodide();
      py.globals.set("_ct_tracer_src", TRACER_SOURCE);
      py.globals.set("_ct_complexity_src", COMPLEXITY_SOURCE);
      await py.runPythonAsync(`
import ast
import io
import json
import sys
import traceback
import builtins

_CT_TRACER_CODE = compile(_ct_tracer_src, "<codetrace_tracer>", "exec")
_CT_COMPLEXITY_CODE = compile(_ct_complexity_src, "<codetrace_complexity>", "exec")
_CT_BASELINE_MODULES = set(sys.modules.keys())

def _ct_run_script(mode, payload_json):
    code_obj = _CT_TRACER_CODE if mode == "trace" else _CT_COMPLEXITY_CODE
    old_stdin = sys.stdin
    old_stdout = sys.stdout
    buf = io.StringIO()
    sys.stdin = io.StringIO(payload_json)
    sys.stdout = buf
    try:
        exec(code_obj, {"__name__": "__main__"})
    finally:
        try:
            sys.settrace(None)
        except Exception:
            pass
        sys.stdin = old_stdin
        sys.stdout = old_stdout
        for mod_name in list(sys.modules.keys()):
            if mod_name not in _CT_BASELINE_MODULES:
                sys.modules.pop(mod_name, None)
    return buf.getvalue()
`);
      parentPort?.postMessage({ type: "ready" });
      return py;
    })().catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

parentPort?.on("message", async (msg) => {
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "warmup") {
    try {
      await ensureReady();
    } catch (err) {
      parentPort?.postMessage({
        type: "boot_error",
        error: err instanceof Error ? err.message : "Failed to load Pyodide",
      });
    }
    return;
  }

  if (msg.type === "run") {
    const { id, mode, payloadJson } = msg;
    try {
      const py = await ensureReady();
      parentPort?.postMessage({ type: "started", id });
      const runFn = py.globals.get("_ct_run_script");
      const output = runFn(mode, payloadJson);
      runFn.destroy?.();
      parentPort?.postMessage({ type: "result", id, output: String(output ?? "") });
    } catch (err) {
      parentPort?.postMessage({
        type: "error",
        id,
        error: err instanceof Error ? err.message : "Pyodide execution error",
      });
    }
  }
});
