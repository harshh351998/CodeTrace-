import { HeapObject, RuntimeValue, StackFrame, StateDiffEntry, TraceStep } from '../models/trace';

export function formatRuntimeValue(
  val: RuntimeValue | null | undefined,
  objects: Record<string, HeapObject>
): string {
  if (!val) return 'None';
  if (val.kind === 'primitive') {
    return val.repr;
  }
  const obj = objects[val.objectId];
  return obj ? obj.label : val.objectId;
}

export interface FormattedDiffItem {
  id: string;
  category: 'binding' | 'mutation' | 'created';
  title: string;
  beforeText?: string;
  afterText: string;
  note?: string;
  referencedBy?: string[];
  objectId?: string;
  variable?: string;
}

/**
 * Normalizes step diffs into crisp beginner-friendly items, explicitly distinguishing:
 * - variable binding changed (e.g. `b: unset -> List #1`)
 * - referenced object changed (e.g. `List #1: + index 3 -> 4`, referenced by `a, b`)
 */
export function buildReadableDiffs(step: TraceStep): FormattedDiffItem[] {
  const items: FormattedDiffItem[] = [];
  const { diffs, objects, frames } = step;

  for (let i = 0; i < diffs.length; i++) {
    const d: StateDiffEntry = diffs[i];

    if (d.kind === 'VariableCreated' && d.variable) {
      const afterVal = d.after;
      items.push({
        id: `diff-${i}`,
        category: 'binding',
        title: d.variable,
        beforeText: 'unset',
        afterText: formatRuntimeValue(afterVal, objects),
        note: afterVal?.kind === 'ref' ? 'new reference binding' : 'variable created',
        variable: d.variable,
        objectId: afterVal?.kind === 'ref' ? afterVal.objectId : undefined,
      });
    } else if ((d.kind === 'VariableUpdated' || d.kind === 'ReferenceAssigned') && d.variable) {
      const isRefChange = d.kind === 'ReferenceAssigned';
      items.push({
        id: `diff-${i}`,
        category: 'binding',
        title: d.variable,
        beforeText: d.before ? formatRuntimeValue(d.before, objects) : 'unset',
        afterText: formatRuntimeValue(d.after, objects),
        note: isRefChange
          ? d.before
            ? 'variable binding changed'
            : 'bound to existing object'
          : 'value updated',
        variable: d.variable,
        objectId: d.after?.kind === 'ref' ? d.after.objectId : undefined,
      });
    } else if (d.kind === 'VariableDeleted' && d.variable) {
      items.push({
        id: `diff-${i}`,
        category: 'binding',
        title: d.variable,
        beforeText: formatRuntimeValue(d.before, objects),
        afterText: 'deleted',
        variable: d.variable,
      });
    } else if (d.kind === 'CollectionElementAdded' && d.objectId) {
      const refs = getReferencingVariables(d.objectId, frames, objects);
      const isSet = objects[d.objectId]?.kind === 'set';
      const targetPos = isSet ? '' : d.index !== undefined ? `index ${d.index} → ` : `key ${d.key} → `;
      items.push({
        id: `diff-${i}`,
        category: 'mutation',
        title: `${d.label ?? d.objectId}`,
        afterText: `+ ${targetPos}${formatRuntimeValue(d.after, objects)}`,
        referencedBy: refs,
        note: refs.length > 0 ? undefined : 'object mutated',
        objectId: d.objectId,
      });
    } else if (d.kind === 'CollectionElementUpdated' && d.objectId) {
      const refs = getReferencingVariables(d.objectId, frames, objects);
      items.push({
        id: `diff-${i}`,
        category: 'mutation',
        title: `${d.label ?? d.objectId} · ${d.index !== undefined ? `index ${d.index}` : `key ${d.key}`}`,
        beforeText: formatRuntimeValue(d.before, objects),
        afterText: formatRuntimeValue(d.after, objects),
        referencedBy: refs,
        note: refs.length > 0 ? undefined : 'object mutated',
        objectId: d.objectId,
      });
    } else if (d.kind === 'CollectionElementRemoved' && d.objectId) {
      const refs = getReferencingVariables(d.objectId, frames, objects);
      const isSet = objects[d.objectId]?.kind === 'set';
      items.push({
        id: `diff-${i}`,
        category: 'mutation',
        title: `${d.label ?? d.objectId}`,
        beforeText: formatRuntimeValue(d.before, objects),
        afterText: isSet
          ? `− ${formatRuntimeValue(d.before, objects)} removed`
          : `− ${d.index !== undefined ? `index ${d.index}` : `key ${d.key}`} removed`,
        referencedBy: refs,
        note: refs.length > 0 ? undefined : 'object mutated',
        objectId: d.objectId,
      });
    } else if (d.kind === 'ObjectMutated' && d.objectId) {
      const refs = getReferencingVariables(d.objectId, frames, objects);
      items.push({
        id: `diff-${i}`,
        category: 'mutation',
        title: `${d.label ?? d.objectId} · ${d.key ?? 'attribute'}`,
        beforeText: d.before ? formatRuntimeValue(d.before, objects) : 'unset',
        afterText: formatRuntimeValue(d.after, objects),
        referencedBy: refs,
        note: refs.length > 0 ? undefined : 'attribute updated',
        objectId: d.objectId,
      });
    } else if (d.kind === 'ObjectCreated' && d.objectId) {
      // Only show ObjectCreated explicitly if no VariableCreated already references it in the same step
      const coveredByVar = diffs.some(
        (other) =>
          (other.kind === 'VariableCreated' || other.kind === 'ReferenceAssigned') &&
          other.after?.kind === 'ref' &&
          other.after.objectId === d.objectId
      );
      if (!coveredByVar) {
        items.push({
          id: `diff-${i}`,
          category: 'created',
          title: d.label ?? d.objectId,
          afterText: 'created in memory',
          objectId: d.objectId,
        });
      }
    }
  }

  return items;
}

export function getReferencingVariables(
  objectId: string,
  frames: StackFrame[],
  objects?: Record<string, HeapObject>
): string[] {
  const refs: string[] = [];
  const varPathsByObj: Record<string, string[]> = {};

  for (const frame of frames) {
    for (const [varName, val] of Object.entries(frame.variables)) {
      if (val.kind === 'ref') {
        const qualified = frame.isGlobal ? varName : `${frame.name}.${varName}`;
        if (!varPathsByObj[val.objectId]) varPathsByObj[val.objectId] = [];
        varPathsByObj[val.objectId].push(qualified);
        if (val.objectId === objectId) {
          refs.push(qualified);
        }
      }
    }
  }

  if (objects) {
    for (const [parentId, parentObj] of Object.entries(objects)) {
      if (parentObj.unreferenced) continue;
      const parentNames = varPathsByObj[parentId] ?? [];
      const prefix = parentNames[0] ?? parentObj.label;

      if (parentObj.elements) {
        for (const el of parentObj.elements) {
          if (el.value.kind === 'ref' && el.value.objectId === objectId) {
            refs.push(`${prefix}[${el.index}]`);
          }
        }
      }
      if (parentObj.entries) {
        for (const entry of parentObj.entries) {
          if (entry.value.kind === 'ref' && entry.value.objectId === objectId) {
            refs.push(`${prefix}[${entry.key}]`);
          }
        }
      }
      if (parentObj.attributes) {
        for (const attr of parentObj.attributes) {
          if (attr.value.kind === 'ref' && attr.value.objectId === objectId) {
            refs.push(`${prefix}.${attr.name}`);
          }
        }
      }
    }
  }

  return Array.from(new Set(refs));
}

export function getEventDisplayLabel(eventType: TraceStep['eventType']): string {
  switch (eventType) {
    case 'ProgramStarted':
      return 'Program Started';
    case 'ProgramFinished':
      return 'Program Finished';
    case 'VariableCreated':
      return 'Variable Created';
    case 'VariableUpdated':
      return 'Assignment';
    case 'VariableDeleted':
      return 'Variable Deleted';
    case 'ReferenceAssigned':
      return 'Reference Assigned';
    case 'ExpressionEvaluated':
      return 'Expression';
    case 'ConditionEvaluated':
      return 'Condition';
    case 'FunctionCalled':
      return 'Function Call';
    case 'FunctionReturned':
      return 'Return';
    case 'LoopIteration':
      return 'Loop Iteration';
    case 'ObjectCreated':
      return 'Object Created';
    case 'ObjectMutated':
      return 'Object Mutated';
    case 'CollectionElementAdded':
      return 'Element Added';
    case 'CollectionElementRemoved':
      return 'Element Removed';
    case 'CollectionElementUpdated':
      return 'Element Updated';
    case 'OutputWritten':
      return 'Output';
    case 'RuntimeError':
    case 'ExceptionThrown':
      return 'Runtime Error';
    case 'Timeout':
      return 'Timeout';
  }
}
