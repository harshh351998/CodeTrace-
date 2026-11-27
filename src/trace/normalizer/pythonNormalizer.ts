import { ExecutionTrace, RuntimeErrorInfo, TraceStep } from '../models/trace';

export interface RawPythonTraceResponse {
  executionId?: string;
  language?: string;
  status?: string;
  steps?: TraceStep[];
  stdout?: string;
  error?: RuntimeErrorInfo | null;
}

export function normalizePythonTrace(raw: RawPythonTraceResponse): ExecutionTrace {
  const status: ExecutionTrace['status'] =
    raw.status === 'Error' ? 'Error' : raw.status === 'Timeout' ? 'Timeout' : 'Executed';

  const rawSteps = Array.isArray(raw.steps) ? raw.steps : [];
  const filtered = rawSteps.filter(
    (s) => s.eventType !== 'ProgramStarted' && s.eventType !== 'ProgramFinished'
  );

  // Compute object lifecycle step numbers (createdAtStep, lastChangedStep) across trace
  const createdAtMap = new Map<string, number>();
  const lastChangedMap = new Map<string, number>();

  const steps: TraceStep[] = filtered.map((s, index) => {
    const stepNum = index + 1;

    for (const oid of Object.keys(s.objects)) {
      if (!createdAtMap.has(oid)) {
        createdAtMap.set(oid, stepNum);
        lastChangedMap.set(oid, stepNum);
      }
    }

    for (const d of s.diffs) {
      if (d.objectId) {
        if (!createdAtMap.has(d.objectId)) {
          createdAtMap.set(d.objectId, stepNum);
        }
        lastChangedMap.set(d.objectId, stepNum);
      }
    }

    const enrichedObjects: TraceStep['objects'] = {};
    for (const [oid, obj] of Object.entries(s.objects)) {
      enrichedObjects[oid] = {
        ...obj,
        createdAtStep: createdAtMap.get(oid) ?? stepNum,
        lastChangedStep: lastChangedMap.get(oid) ?? stepNum,
      };
    }

    return {
      ...s,
      step: stepNum,
      objects: enrichedObjects,
    };
  });

  return {
    executionId: raw.executionId ?? `exec-${Date.now()}`,
    language: 'python',
    status,
    steps,
    stdout: typeof raw.stdout === 'string' ? raw.stdout : '',
    error: raw.error ?? null,
  };
}
