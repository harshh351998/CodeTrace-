import express from "express";
import type { NextFunction, Request, Response } from "express";
import { spawn } from "child_process";
import crypto from "crypto";
import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { Worker } from "worker_threads";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Prefer explicit --port or APP_PORT, then PORT (required by Cloud Run), falling back
// to DEFAULT_APP_PORT/3000 if PORT is already bound by a reverse proxy like nginx.
function resolvePortConfig(): { primaryPort: number; fallbackPort: number } {
  const defaultPortRaw = Number(process.env.DEFAULT_APP_PORT);
  const fallbackPort =
    Number.isInteger(defaultPortRaw) && defaultPortRaw > 0 ? defaultPortRaw : 3000;

  const portFlagIndex = process.argv.indexOf("--port");
  if (portFlagIndex !== -1 && process.argv[portFlagIndex + 1]) {
    const cliPort = Number(process.argv[portFlagIndex + 1]);
    if (Number.isInteger(cliPort) && cliPort > 0) {
      return { primaryPort: cliPort, fallbackPort };
    }
  }
  if (process.env.APP_PORT) {
    const appPort = Number(process.env.APP_PORT);
    if (Number.isInteger(appPort) && appPort > 0) {
      return { primaryPort: appPort, fallbackPort };
    }
  }
  if (process.env.PORT) {
    const envPort = Number(process.env.PORT);
    if (Number.isInteger(envPort) && envPort > 0) {
      return { primaryPort: envPort, fallbackPort };
    }
  }
  return { primaryPort: fallbackPort, fallbackPort };
}

const { primaryPort: PRIMARY_PORT, fallbackPort: FALLBACK_PORT } = resolvePortConfig();
let PORT = PRIMARY_PORT;
const IS_PRODUCTION = process.env.NODE_ENV === "production";
const TRACER_SCRIPT = path.resolve(__dirname, "python_tracer", "tracer.py");
const COMPLEXITY_SCRIPT = path.resolve(__dirname, "python_tracer", "complexity_analyzer.py");
const PYODIDE_WORKER_SCRIPT = path.resolve(__dirname, "python_tracer", "pyodide_worker.mjs");
const EXEC_TIMEOUT_MS = Number(process.env.EXEC_TIMEOUT_MS) || 6000;
const PYODIDE_BOOT_TIMEOUT_MS = 20000;
const MAX_SOURCE_LENGTH = 50000;
const MAX_STDIN_LENGTH = 10000;
const MAX_BUFFER_BYTES = 16 * 1024 * 1024;
const SANDBOX_CWD = os.tmpdir();

function isExecutableFile(filePath: string): boolean {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function resolvePythonBin(): string | null {
  const configured = (process.env.PYTHON_BIN ?? "").trim();
  if (configured.toLowerCase() === "pyodide") {
    return null;
  }
  if (configured) {
    if (path.isAbsolute(configured)) {
      if (isExecutableFile(configured)) return configured;
    } else {
      for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
        if (!dir) continue;
        const candidate = path.join(dir, configured);
        if (isExecutableFile(candidate)) return candidate;
      }
    }
  }

  const commonPaths = [
    "/usr/bin/python3",
    "/usr/local/bin/python3",
    "/opt/homebrew/bin/python3",
    "/usr/bin/python",
    "/usr/local/bin/python",
  ];
  for (const candidate of commonPaths) {
    if (isExecutableFile(candidate)) return candidate;
  }

  const binNames = ["python3", "python3.13", "python3.12", "python3.11", "python3.10", "python"];
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!dir) continue;
    for (const name of binNames) {
      const candidate = path.join(dir, name);
      if (isExecutableFile(candidate)) return candidate;
    }
  }

  return null;
}

const PYTHON_BIN = resolvePythonBin();

interface TraceErrorPayload {
  type?: string;
  message?: string;
  lineno?: number;
  subscripts?: unknown[];
}

interface RawTracePayload {
  language: string;
  status: string;
  steps: unknown[];
  stdout: string;
  error: TraceErrorPayload | null;
}

function logEvent(level: "info" | "warn" | "error", fields: Record<string, unknown>): void {
  const entry = {
    ts: new Date().toISOString(),
    level,
    ...fields,
  };
  const line = JSON.stringify(entry);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.info(line);
  }
}

function buildAllowedOrigins(): Set<string> {
  const allowed = new Set<string>();
  const rawList = process.env.CORS_ALLOWED_ORIGINS ?? "";
  for (const item of rawList.split(",")) {
    const trimmed = item.trim().replace(/\/+$/, "");
    if (trimmed) {
      allowed.add(trimmed);
    }
  }
  const appUrl = (process.env.APP_URL ?? "").trim().replace(/\/+$/, "");
  if (appUrl && appUrl !== "MY_APP_URL") {
    try {
      allowed.add(new URL(appUrl).origin);
    } catch {
      // ignore invalid APP_URL placeholder
    }
  }
  if (!IS_PRODUCTION) {
    allowed.add(`http://localhost:${PORT}`);
    allowed.add(`http://127.0.0.1:${PORT}`);
    allowed.add("http://localhost:5173");
    allowed.add("http://127.0.0.1:5173");
  }
  return allowed;
}

function isOriginAllowed(req: Request, origin: string, allowedOrigins: Set<string>): boolean {
  const normalized = origin.trim().replace(/\/+$/, "");
  if (allowedOrigins.has(normalized)) {
    return true;
  }
  const host = req.get("host");
  if (host) {
    const proto = req.protocol || "https";
    if (normalized === `${proto}://${host}` || normalized === `https://${host}` || normalized === `http://${host}`) {
      return true;
    }
  }
  return false;
}

interface PyodideWorkerResult {
  ok: true;
  output: string;
}

interface PyodideWorkerFailure {
  ok: false;
  timedOut: boolean;
  reason: string;
}

let pyodideWorker: Worker | null = null;
let pyodideQueue: Promise<void> = Promise.resolve();

function destroyPyodideWorker(): void {
  if (pyodideWorker) {
    const w = pyodideWorker;
    pyodideWorker = null;
    w.terminate().catch(() => {});
  }
}

function getOrCreatePyodideWorker(): Worker {
  if (!pyodideWorker) {
    pyodideWorker = new Worker(PYODIDE_WORKER_SCRIPT, {
      execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 512 },
    });
    pyodideWorker.on("exit", () => {
      pyodideWorker = null;
    });
    pyodideWorker.on("error", () => {
      pyodideWorker = null;
    });
  }
  return pyodideWorker;
}

function warmupPyodideWorker(): void {
  if (PYTHON_BIN) return;
  try {
    const w = getOrCreatePyodideWorker();
    w.postMessage({ type: "warmup" });
  } catch (err) {
    logEvent("warn", {
      event: "pyodide_warmup_error",
      errorType: err instanceof Error ? err.name : "WorkerError",
    });
  }
}

function runInPyodideWorker(
  mode: "trace" | "complexity",
  payloadJson: string,
  executionId: string
): Promise<PyodideWorkerResult | PyodideWorkerFailure> {
  const task = pyodideQueue.then(
    () =>
      new Promise<PyodideWorkerResult | PyodideWorkerFailure>((resolve) => {
        let worker: Worker;
        try {
          worker = getOrCreatePyodideWorker();
        } catch (err) {
          logEvent("error", {
            event: "pyodide_spawn_error",
            executionId,
            errorType: err instanceof Error ? err.name : "WorkerError",
          });
          resolve({ ok: false, timedOut: false, reason: "Worker initialization failed" });
          return;
        }

        const reqId = crypto.randomUUID();
        let settled = false;
        let execTimer: NodeJS.Timeout | null = null;

        const cleanup = () => {
          clearTimeout(bootTimer);
          if (execTimer) clearTimeout(execTimer);
          worker.off("message", onMessage);
          worker.off("error", onError);
          worker.off("exit", onExit);
        };

        const finish = (res: PyodideWorkerResult | PyodideWorkerFailure) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(res);
        };

        const bootTimer = setTimeout(() => {
          destroyPyodideWorker();
          finish({ ok: false, timedOut: true, reason: "Pyodide boot timeout" });
        }, PYODIDE_BOOT_TIMEOUT_MS);

        const onMessage = (msg: { type?: string; id?: string; output?: string; error?: string }) => {
          if (!msg || typeof msg !== "object") return;
          if (msg.type === "boot_error") {
            destroyPyodideWorker();
            finish({ ok: false, timedOut: false, reason: msg.error || "Pyodide boot failure" });
            return;
          }
          if (msg.id !== reqId) return;
          if (msg.type === "started") {
            clearTimeout(bootTimer);
            execTimer = setTimeout(() => {
              destroyPyodideWorker();
              finish({ ok: false, timedOut: true, reason: "Execution timeout" });
            }, EXEC_TIMEOUT_MS);
            return;
          }
          if (msg.type === "result") {
            finish({ ok: true, output: typeof msg.output === "string" ? msg.output : "" });
            return;
          }
          if (msg.type === "error") {
            destroyPyodideWorker();
            finish({ ok: false, timedOut: false, reason: msg.error || "Pyodide execution failure" });
          }
        };

        const onError = (err: Error) => {
          destroyPyodideWorker();
          logEvent("error", {
            event: "pyodide_worker_error",
            executionId,
            errorType: err.name || "WorkerError",
          });
          finish({ ok: false, timedOut: false, reason: err.message });
        };

        const onExit = (code: number) => {
          if (!settled) {
            finish({ ok: false, timedOut: false, reason: `Worker exited (${code})` });
          }
        };

        worker.on("message", onMessage);
        worker.on("error", onError);
        worker.on("exit", onExit);
        worker.postMessage({ type: "run", id: reqId, mode, payloadJson });
      })
  );

  pyodideQueue = task.then(
    () => undefined,
    () => undefined
  );

  return task;
}

async function executePythonTraceWithPyodide(
  source: string,
  stdin: string,
  executionId: string
): Promise<RawTracePayload & { executionId: string }> {
  const outcome = await runInPyodideWorker(
    "trace",
    JSON.stringify({ source, stdin }),
    executionId
  );
  if (!outcome.ok) {
    if (outcome.timedOut) {
      return {
        executionId,
        language: "python",
        status: "Timeout",
        steps: [],
        stdout: "",
        error: {
          type: "TimeoutError",
          message: `The program exceeded the ${EXEC_TIMEOUT_MS / 1000}-second execution time limit.`,
          lineno: 1,
          subscripts: [],
        },
      };
    }
    return {
      executionId,
      language: "python",
      status: "Error",
      steps: [],
      stdout: "",
      error: {
        type: "RuntimeUnavailableError",
        message: "Python execution runtime is temporarily unavailable.",
        lineno: 1,
        subscripts: [],
      },
    };
  }

  try {
    const parsed = JSON.parse(outcome.output) as RawTracePayload;
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.steps)) {
      throw new Error("Malformed tracer JSON structure");
    }
    return { executionId, ...parsed };
  } catch {
    logEvent("error", {
      event: "pyodide_tracer_parse_failure",
      executionId,
    });
    return {
      executionId,
      language: "python",
      status: "Error",
      steps: [],
      stdout: "",
      error: {
        type: "ExecutionError",
        message: "Execution did not complete cleanly. Check syntax and sandbox limits.",
        lineno: 1,
        subscripts: [],
      },
    };
  }
}

function buildFallbackComplexity(reason: string, explanation: string): Record<string, unknown> {
  return {
    language: "python",
    determined: false,
    time: {
      bestCase: null,
      averageCase: null,
      worstCase: "Undetermined",
      casesDiffer: false,
      explanation,
    },
    space: {
      auxiliary: "Undetermined",
      callStack: "Undetermined",
      input: "O(1)",
      inputVariables: [],
      auxiliaryVariables: [],
      explanation,
    },
    inputs: [],
    operations: [],
    sourceLocations: [],
    confidence: "needs_review",
    confidenceReason: reason,
    limitations: [],
  };
}

async function analyzePythonComplexityWithPyodide(
  source: string,
  executionId: string
): Promise<Record<string, unknown>> {
  const outcome = await runInPyodideWorker(
    "complexity",
    JSON.stringify({ source }),
    executionId
  );
  if (!outcome.ok) {
    return buildFallbackComplexity(
      outcome.timedOut
        ? "Static analyzer timed out on this input."
        : "Python static analyzer is temporarily unavailable.",
      outcome.timedOut
        ? "Static analysis timed out."
        : "Static analyzer is temporarily unavailable."
    );
  }
  try {
    const parsed = JSON.parse(outcome.output) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") {
      throw new Error("Malformed complexity JSON");
    }
    return parsed;
  } catch {
    logEvent("error", {
      event: "pyodide_complexity_parse_failure",
      executionId,
    });
    return buildFallbackComplexity(
      "Static analysis could not parse this input.",
      "Unable to complete static complexity analysis for this code."
    );
  }
}

function executePythonTrace(
  source: string,
  stdin: string,
  executionId: string
): Promise<RawTracePayload & { executionId: string }> {
  if (!PYTHON_BIN) {
    return executePythonTraceWithPyodide(source, stdin, executionId);
  }

  return new Promise((resolve) => {
    const child = spawn(PYTHON_BIN, ["-I", TRACER_SCRIPT], {
      cwd: SANDBOX_CWD,
      env: {
        PATH: `${path.dirname(PYTHON_BIN)}:/usr/local/bin:/usr/bin:/bin`,
        PYTHONDONTWRITEBYTECODE: "1",
      },
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdoutData = "";
    let stderrData = "";
    let settled = false;

    const finish = (payload: RawTracePayload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        executionId,
        ...payload,
      });
    };

    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // ignore
      }
      finish({
        language: "python",
        status: "Timeout",
        steps: [],
        stdout: "",
        error: {
          type: "TimeoutError",
          message: `The program exceeded the ${EXEC_TIMEOUT_MS / 1000}-second execution time limit.`,
          lineno: 1,
          subscripts: [],
        },
      });
    }, EXEC_TIMEOUT_MS);

    child.stdout.on("data", (chunk: Buffer) => {
      if (stdoutData.length + chunk.length <= MAX_BUFFER_BYTES) {
        stdoutData += chunk.toString("utf8");
      }
    });

    child.stderr.on("data", (chunk: Buffer) => {
      if (stderrData.length < 16384) {
        stderrData += chunk.toString("utf8");
      }
    });

    child.stdin.on("error", () => {
      // ignore EPIPE if child terminates before consuming stdin
    });

    child.on("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") {
        settled = true;
        clearTimeout(timer);
        void executePythonTraceWithPyodide(source, stdin, executionId).then(resolve);
        return;
      }
      logEvent("error", {
        event: "python_spawn_error",
        executionId,
        errorType: err.name || "SpawnError",
      });
      finish({
        language: "python",
        status: "Error",
        steps: [],
        stdout: "",
        error: {
          type: "RuntimeUnavailableError",
          message: "Python execution runtime is temporarily unavailable.",
          lineno: 1,
          subscripts: [],
        },
      });
    });

    child.on("close", (code, signal) => {
      if (settled) return;
      try {
        const parsed = JSON.parse(stdoutData) as RawTracePayload;
        if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.steps)) {
          throw new Error("Malformed tracer JSON structure");
        }
        finish(parsed);
      } catch {
        logEvent("error", {
          event: "python_tracer_failure",
          executionId,
          exitCode: code,
          signal: signal ?? undefined,
          stderrBytes: stderrData.length,
        });
        const isResourceKill = signal === "SIGKILL" || signal === "SIGXCPU";
        finish({
          language: "python",
          status: isResourceKill ? "Timeout" : "Error",
          steps: [],
          stdout: "",
          error: {
            type: isResourceKill ? "TimeoutError" : "ExecutionError",
            message: isResourceKill
              ? "The program exceeded the sandbox CPU or memory resource limit."
              : "Execution did not complete cleanly. Check syntax and sandbox limits.",
            lineno: 1,
            subscripts: [],
          },
        });
      }
    });

    child.stdin.write(JSON.stringify({ source, stdin }));
    child.stdin.end();
  });
}

function analyzePythonComplexity(
  source: string,
  executionId: string
): Promise<Record<string, unknown>> {
  if (!PYTHON_BIN) {
    return analyzePythonComplexityWithPyodide(source, executionId);
  }

  return new Promise((resolve) => {
    const child = spawn(PYTHON_BIN, ["-I", COMPLEXITY_SCRIPT], {
      cwd: SANDBOX_CWD,
      env: {
        PATH: `${path.dirname(PYTHON_BIN)}:/usr/local/bin:/usr/bin:/bin`,
        PYTHONDONTWRITEBYTECODE: "1",
      },
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdoutData = "";
    let stderrData = "";
    let settled = false;

    const finish = (payload: Record<string, unknown>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(payload);
    };

    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // ignore
      }
      finish(
        buildFallbackComplexity(
          "Static analyzer timed out on this input.",
          "Static analysis timed out."
        )
      );
    }, EXEC_TIMEOUT_MS);

    child.stdout.on("data", (chunk: Buffer) => {
      if (stdoutData.length + chunk.length <= MAX_BUFFER_BYTES) {
        stdoutData += chunk.toString("utf8");
      }
    });

    child.stderr.on("data", (chunk: Buffer) => {
      if (stderrData.length < 16384) {
        stderrData += chunk.toString("utf8");
      }
    });

    child.stdin.on("error", () => {
      // ignore EPIPE
    });

    child.on("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") {
        settled = true;
        clearTimeout(timer);
        void analyzePythonComplexityWithPyodide(source, executionId).then(resolve);
        return;
      }
      logEvent("error", {
        event: "complexity_spawn_error",
        executionId,
        errorType: err.name || "SpawnError",
      });
      finish(
        buildFallbackComplexity(
          "Python static analyzer is temporarily unavailable.",
          "Static analyzer is temporarily unavailable."
        )
      );
    });

    child.on("close", (code) => {
      if (settled) return;
      try {
        const parsed = JSON.parse(stdoutData) as Record<string, unknown>;
        if (!parsed || typeof parsed !== "object") {
          throw new Error("Malformed complexity JSON");
        }
        finish(parsed);
      } catch {
        logEvent("error", {
          event: "complexity_failure",
          executionId,
          exitCode: code,
          stderrBytes: stderrData.length,
        });
        finish(
          buildFallbackComplexity(
            "Static analysis could not parse this input.",
            "Unable to complete static complexity analysis for this code."
          )
        );
      }
    });

    child.stdin.write(JSON.stringify({ source }));
    child.stdin.end();
  });
}

async function startServer() {
  const app = express();
  const allowedOrigins = buildAllowedOrigins();

  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  // Security headers (preserve iframe embedding compatibility)
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });

  // Strict origin-checked CORS for /api/* routes (no wildcard *)
  app.use("/api", (req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader("Vary", "Origin");
      if (isOriginAllowed(req, origin, allowedOrigins)) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      } else if (req.method === "OPTIONS") {
        res.status(403).json({
          error: "Origin is not allowed to access this API.",
          errorType: "CorsDeniedError",
        });
        return;
      }
    }
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: "256kb" }));

  // Lightweight health endpoint (never executes user Python)
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.post("/api/execute", async (req, res, next) => {
    const executionId = crypto.randomUUID();
    const startedAt = Date.now();
    try {
      const body = req.body as { source?: unknown; stdin?: unknown; language?: unknown } | undefined;
      if (!body || typeof body.source !== "string") {
        res.status(400).json({
          error: "Invalid request: 'source' must be a string.",
          errorType: "MalformedRequestError",
        });
        return;
      }
      if (!body.source.trim()) {
        res.status(400).json({
          error: "Please enter Python code before running.",
          errorType: "EmptySourceError",
        });
        return;
      }
      if (body.source.length > MAX_SOURCE_LENGTH) {
        res.status(400).json({
          error: `Source code exceeds ${MAX_SOURCE_LENGTH} character limit.`,
          errorType: "SourceTooLargeError",
        });
        return;
      }
      const stdin = typeof body.stdin === "string" ? body.stdin : "";
      if (stdin.length > MAX_STDIN_LENGTH) {
        res.status(400).json({
          error: `Standard input exceeds ${MAX_STDIN_LENGTH} character limit.`,
          errorType: "InputTooLargeError",
        });
        return;
      }
      if (body.language !== undefined && body.language !== "python") {
        res.status(400).json({
          error: "Only Python is supported in this release.",
          errorType: "UnsupportedLanguageError",
        });
        return;
      }

      logEvent("info", { event: "execute_start", executionId });
      const result = await executePythonTrace(body.source, stdin, executionId);
      const durationMs = Date.now() - startedAt;
      const errorType = result.error?.type ?? null;
      const logLevel =
        result.status === "Timeout" || errorType === "StepLimitExceeded" ? "warn" : "info";
      logEvent(logLevel, {
        event: "execute_end",
        executionId,
        durationMs,
        status: result.status,
        stepCount: result.steps.length,
        errorType,
      });
      res.json(result);
    } catch (err) {
      logEvent("error", {
        event: "server_error",
        executionId,
        route: "/api/execute",
        durationMs: Date.now() - startedAt,
        errorType: err instanceof Error ? err.name : "UnknownError",
      });
      next(err);
    }
  });

  app.post("/api/complexity", async (req, res, next) => {
    const executionId = crypto.randomUUID();
    const startedAt = Date.now();
    try {
      const body = req.body as { source?: unknown; language?: unknown } | undefined;
      if (!body || typeof body.source !== "string") {
        res.status(400).json({
          error: "Invalid request: 'source' must be a string.",
          errorType: "MalformedRequestError",
        });
        return;
      }
      if (!body.source.trim()) {
        res.status(400).json({
          error: "Please enter Python code to analyze.",
          errorType: "EmptySourceError",
        });
        return;
      }
      if (body.source.length > MAX_SOURCE_LENGTH) {
        res.status(400).json({
          error: `Source code exceeds ${MAX_SOURCE_LENGTH} character limit.`,
          errorType: "SourceTooLargeError",
        });
        return;
      }
      if (body.language !== undefined && body.language !== "python") {
        res.status(400).json({
          error: "Only Python complexity analysis is supported in this release.",
          errorType: "UnsupportedLanguageError",
        });
        return;
      }

      logEvent("info", { event: "complexity_start", executionId });
      const result = await analyzePythonComplexity(body.source, executionId);
      logEvent("info", {
        event: "complexity_end",
        executionId,
        durationMs: Date.now() - startedAt,
        determined: Boolean(result.determined),
      });
      res.json(result);
    } catch (err) {
      logEvent("error", {
        event: "server_error",
        executionId,
        route: "/api/complexity",
        durationMs: Date.now() - startedAt,
        errorType: err instanceof Error ? err.name : "UnknownError",
      });
      next(err);
    }
  });

  app.post("/api/tests", async (req, res, next) => {
    const batchId = crypto.randomUUID();
    const startedAt = Date.now();
    try {
      const body = req.body as
        | {
            source?: unknown;
            tests?: Array<{ id?: unknown; name?: unknown; stdin?: unknown; expectedOutput?: unknown }>;
          }
        | undefined;

      if (!body || typeof body.source !== "string" || !Array.isArray(body.tests)) {
        res.status(400).json({
          error: "Invalid request: 'source' and 'tests' array are required.",
          errorType: "MalformedRequestError",
        });
        return;
      }
      if (!body.source.trim()) {
        res.status(400).json({
          error: "Please enter Python code before running tests.",
          errorType: "EmptySourceError",
        });
        return;
      }
      if (body.source.length > MAX_SOURCE_LENGTH) {
        res.status(400).json({
          error: `Source code exceeds ${MAX_SOURCE_LENGTH} character limit.`,
          errorType: "SourceTooLargeError",
        });
        return;
      }
      if (body.tests.length > 20) {
        res.status(400).json({
          error: "At most 20 tests may be executed in a single run.",
          errorType: "TooManyTestsError",
        });
        return;
      }

      logEvent("info", {
        event: "tests_start",
        executionId: batchId,
        testCount: body.tests.length,
      });

      const results = [];
      for (const t of body.tests) {
        const id = typeof t.id === "string" ? t.id : crypto.randomUUID();
        const name = typeof t.name === "string" ? t.name.slice(0, 80) : "Test";
        const stdin = typeof t.stdin === "string" ? t.stdin.slice(0, MAX_STDIN_LENGTH) : "";
        const expectedOutput = typeof t.expectedOutput === "string" ? t.expectedOutput : "";

        const trace = await executePythonTrace(body.source, stdin, crypto.randomUUID());
        const actualNormalized = trace.stdout.replace(/\r\n/g, "\n").trimEnd();
        const expectedNormalized = expectedOutput.replace(/\r\n/g, "\n").trimEnd();
        const passed = trace.status === "Executed" && actualNormalized === expectedNormalized;

        results.push({
          id,
          name,
          stdin,
          expectedOutput,
          actualOutput: trace.stdout,
          status: trace.status,
          passed,
          trace,
        });
      }

      const passedCount = results.filter((r) => r.passed).length;
      logEvent("info", {
        event: "tests_end",
        executionId: batchId,
        durationMs: Date.now() - startedAt,
        testCount: results.length,
        passedCount,
      });

      res.json({ results });
    } catch (err) {
      logEvent("error", {
        event: "server_error",
        executionId: batchId,
        route: "/api/tests",
        durationMs: Date.now() - startedAt,
        errorType: err instanceof Error ? err.name : "UnknownError",
      });
      next(err);
    }
  });

  // Return structured JSON for unknown /api/* routes instead of falling through to index.html
  app.use("/api", (_req, res) => {
    res.status(404).json({
      error: "API endpoint not found.",
      errorType: "NotFoundError",
    });
  });

  // Global error handler for malformed JSON, payload limits, and unexpected server errors
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const errObj = err as { type?: string; status?: number; message?: string };
    if (errObj?.type === "entity.parse.failed") {
      res.status(400).json({
        error: "Malformed JSON request body.",
        errorType: "MalformedRequestError",
      });
      return;
    }
    if (errObj?.type === "entity.too.large" || errObj?.status === 413) {
      res.status(413).json({
        error: "Request body exceeds the maximum allowed size.",
        errorType: "PayloadTooLargeError",
      });
      return;
    }
    logEvent("error", {
      event: "unhandled_express_error",
      errorType: err instanceof Error ? err.name : "ServerError",
    });
    res.status(500).json({
      error: "An unexpected server error occurred. Please try again.",
      errorType: "ServerError",
    });
  });

  const distDir = path.resolve(__dirname, "dist");
  if (!IS_PRODUCTION) {
    try {
      const { createServer: createViteServer } = await import("vite");
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: "spa",
      });
      app.use(vite.middlewares);
    } catch {
      app.use(express.static(distDir, { maxAge: "1h" }));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  } else {
    app.use(express.static(distDir, { maxAge: "1h" }));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  const httpServer = http.createServer(app);
  let activePort = PRIMARY_PORT;
  let usedFallback = false;

  httpServer.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE" && !usedFallback && activePort !== FALLBACK_PORT) {
      usedFallback = true;
      logEvent("warn", {
        event: "port_in_use_fallback",
        attemptedPort: activePort,
        fallbackPort: FALLBACK_PORT,
      });
      activePort = FALLBACK_PORT;
      PORT = FALLBACK_PORT;
      httpServer.listen(FALLBACK_PORT, "0.0.0.0");
      return;
    }
    logEvent("error", {
      event: "server_listen_error",
      port: activePort,
      code: err.code ?? "UNKNOWN",
      message: err.message,
    });
    process.exit(1);
  });

  httpServer.on("listening", () => {
    if (!IS_PRODUCTION) {
      allowedOrigins.add(`http://localhost:${activePort}`);
      allowedOrigins.add(`http://127.0.0.1:${activePort}`);
    }
    logEvent("info", {
      event: "server_started",
      port: activePort,
      mode: IS_PRODUCTION ? "production" : "development",
      pythonRuntime: PYTHON_BIN ? "native" : "pyodide",
    });
    if (!PYTHON_BIN) {
      const warmupTimer = setTimeout(() => warmupPyodideWorker(), 250);
      warmupTimer.unref();
    }
  });

  httpServer.listen(activePort, "0.0.0.0");
}

startServer();
