import { formatRuntimeValue, getReferencingVariables } from '../diff/stateDiff';
import { buildWhyExplanation } from '../diff/whyExplainer';
import { HeapObject, RuntimeValue, StackFrame, TraceStep } from '../models/trace';

export interface NarrationRuntimeContext {
  stepIndex?: number;
  totalSteps?: number;
  prevStep?: TraceStep | null;
  nextStep?: TraceStep | null;
  allSteps?: TraceStep[];
}

function speakObjectName(label: string): string {
  return label
    .replace(/\bDict\s*#(\d+)/gi, 'Dictionary $1')
    .replace(/#(\d+)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function getKindNoun(obj?: HeapObject | null): string {
  if (!obj) return 'object';
  switch (obj.kind) {
    case 'list':
      return 'list';
    case 'dict':
      return 'dictionary';
    case 'set':
      return 'set';
    case 'tuple':
      return 'tuple';
    case 'function':
      return 'function';
    default:
      return 'object';
  }
}

function speakValue(val: RuntimeValue | null | undefined, objects: Record<string, HeapObject>): string {
  if (!val) return 'None';
  if (val.kind === 'ref') {
    return speakObjectName(formatRuntimeValue(val, objects));
  }
  if (val.type === 'str') {
    const raw = typeof val.value === 'string' ? val.value : val.repr;
    return raw === '' ? 'an empty string' : raw;
  }
  if (val.type === 'bool') {
    return val.value ? 'True' : 'False';
  }
  if (val.type === 'NoneType' || val.value === null) {
    return 'None';
  }
  return speakObjectName(formatRuntimeValue(val, objects));
}

function joinWithAnd(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

function speakQuestionOp(op: string): string {
  switch (op) {
    case '>':
      return 'is greater than';
    case '<':
      return 'is less than';
    case '>=':
      return 'is greater than or equal to';
    case '<=':
      return 'is less than or equal to';
    case '==':
      return 'equals';
    case '!=':
      return 'differs from';
    case 'in':
      return 'is in';
    case 'not in':
      return 'is not in';
    case 'is':
      return 'is the same object as';
    case 'is not':
      return 'is a different object from';
    default:
      return op;
  }
}

function getActiveFrame(step: TraceStep): StackFrame | undefined {
  return (
    step.frames.find((f) => f.frameId === step.activeFrameId) ??
    step.frames[step.frames.length - 1]
  );
}

function getTimeCue(ctx: NarrationRuntimeContext): string {
  if (ctx.stepIndex === 0) return 'First,';
  return 'Next,';
}

function areRuntimeValuesEqual(
  a: RuntimeValue,
  b: RuntimeValue,
  objects: Record<string, HeapObject>,
  visited = new Set<string>()
): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'primitive' && b.kind === 'primitive') {
    return a.type === b.type && a.value === b.value && a.repr === b.repr;
  }
  if (a.kind === 'ref' && b.kind === 'ref') {
    if (a.objectId === b.objectId) return true;
    const pairKey = `${a.objectId}:${b.objectId}`;
    if (visited.has(pairKey)) return true;
    visited.add(pairKey);
    const objA = objects[a.objectId];
    const objB = objects[b.objectId];
    if (!objA || !objB) return false;
    return areHeapObjectsStructurallyEqual(objA, objB, objects, visited);
  }
  return false;
}

function areHeapObjectsStructurallyEqual(
  a: HeapObject,
  b: HeapObject,
  objects: Record<string, HeapObject>,
  visited = new Set<string>()
): boolean {
  if (a.kind !== b.kind || a.truncated || b.truncated) return false;
  if (a.length !== b.length) return false;

  if (a.elements || b.elements) {
    const ea = a.elements ?? [];
    const eb = b.elements ?? [];
    if (ea.length !== eb.length) return false;
    for (let i = 0; i < ea.length; i++) {
      if (ea[i].index !== eb[i].index) return false;
      if (!areRuntimeValuesEqual(ea[i].value, eb[i].value, objects, visited)) return false;
    }
  }

  if (a.entries || b.entries) {
    const da = a.entries ?? [];
    const db = b.entries ?? [];
    if (da.length !== db.length) return false;
    const mapB = new Map(db.map((e) => [e.key, e.value]));
    for (const entry of da) {
      const otherVal = mapB.get(entry.key);
      if (!otherVal || !areRuntimeValuesEqual(entry.value, otherVal, objects, visited)) {
        return false;
      }
    }
  }

  if (a.attributes || b.attributes) {
    const aa = a.attributes ?? [];
    const ab = b.attributes ?? [];
    if (aa.length !== ab.length) return false;
    const mapB = new Map(ab.map((at) => [at.name, at.value]));
    for (const attr of aa) {
      const otherVal = mapB.get(attr.name);
      if (!otherVal || !areRuntimeValuesEqual(attr.value, otherVal, objects, visited)) {
        return false;
      }
    }
  }

  return Boolean(a.elements || a.entries || a.attributes);
}

function findIdenticalSeparateObject(
  targetOid: string,
  targetObj: HeapObject,
  step: TraceStep
): { obj: HeapObject; refs: string[] } | null {
  if (targetObj.truncated || targetObj.kind === 'function') return null;
  for (const [oid, candidate] of Object.entries(step.objects)) {
    if (oid === targetOid || candidate.unreferenced || candidate.truncated) continue;
    if (areHeapObjectsStructurallyEqual(targetObj, candidate, step.objects)) {
      const refs = getReferencingVariables(oid, step.frames, step.objects);
      if (refs.length > 0) {
        return { obj: candidate, refs };
      }
    }
  }
  return null;
}

function speakAugmentedOp(op: string): string {
  switch (op) {
    case '+=':
      return 'increases by';
    case '-=':
      return 'decreases by';
    case '*=':
      return 'is multiplied by';
    case '/=':
      return 'is divided by';
    case '//=':
      return 'is integer-divided by';
    case '%=':
      return 'is reduced modulo';
    default:
      return 'updates using';
  }
}

function explainAssignmentStep(step: TraceStep, ctx: NarrationRuntimeContext): string {
  const { diffs, objects, frames, sourceLine } = step;
  const activeFrame = getActiveFrame(step);
  const augMatch = sourceLine.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*(\+=|-=|\*=|\/=|\/\/=|%=)\s*(.+)$/);
  const rhsMatch = augMatch ? null : sourceLine.match(/^([^=]+?)\s*=\s*([^=].*)$/);
  const lhsExpr = rhsMatch?.[1]?.trim() ?? '';
  const rhsExpr = rhsMatch?.[2]?.trim() ?? '';
  const isSingleTargetAssign = Boolean(rhsMatch && /^[A-Za-z_][A-Za-z0-9_]*$/.test(lhsExpr));
  const rhsIsSimpleVar = isSingleTargetAssign && /^[A-Za-z_][A-Za-z0-9_]*$/.test(rhsExpr);
  const rhsIsSubscript =
    isSingleTargetAssign && /^[A-Za-z_][A-Za-z0-9_]*\[[^\]]+\]$/.test(rhsExpr);

  const varDiffs = diffs.filter(
    (d) =>
      (d.kind === 'VariableCreated' ||
        d.kind === 'VariableUpdated' ||
        d.kind === 'VariableDeleted') &&
      Boolean(d.variable)
  );

  // Tuple unpacking or multi-variable binding on a single line (e.g. a, b = 1, 2)
  if (varDiffs.length > 1 && varDiffs.every((d) => d.kind === 'VariableCreated' && d.after)) {
    const bindings = varDiffs.map((d) => `${d.variable} to ${speakValue(d.after, objects)}`);
    return `${getTimeCue(ctx)} we unpack and set ${joinWithAnd(bindings)}.`;
  }

  const statements: string[] = [];

  for (const d of diffs) {
    if (d.kind === 'VariableCreated' && d.variable) {
      const varName = d.variable;
      if (d.after?.kind === 'ref') {
        const oid = d.after.objectId;
        const obj = objects[oid];
        const kindNoun = getKindNoun(obj);
        const objLabel = speakObjectName(obj?.label ?? oid);
        const otherRefs = getReferencingVariables(oid, frames, objects).filter(
          (r) => r !== varName
        );

        if (otherRefs.length > 0) {
          statements.push(
            `Here, ${varName} isn't getting a copy. It's pointing to the same ${objLabel} object as ${joinWithAnd(
              otherRefs
            )}, so changes through one will show up in the other.`
          );
          continue;
        }

        const twin = obj ? findIdenticalSeparateObject(oid, obj, step) : null;
        if (twin) {
          const twinName = joinWithAnd(twin.refs);
          statements.push(
            `Here, ${varName} gets a new ${kindNoun} with the same values as ${twinName}, but they're two separate objects in memory. Changing ${varName} won't change ${twinName}.`
          );
          continue;
        }

        const cue = getTimeCue(ctx);
        if (kindNoun === 'function') {
          statements.push(`${cue} we define the function ${varName}.`);
          continue;
        }
        const previewNote = obj?.preview ? ` containing ${obj.preview}` : '';
        statements.push(`${cue} we create a ${kindNoun}${previewNote} and point ${varName} to it.`);
        continue;
      }

      const afterText = speakValue(d.after, objects);
      if (ctx.stepIndex === 0) {
        statements.push(`First, we create ${varName} and set it to ${afterText}.`);
      } else if (rhsIsSubscript) {
        statements.push(
          `Next, we look up ${rhsExpr} and initialize ${varName} to ${afterText}.`
        );
      } else if (rhsIsSimpleVar && activeFrame && rhsExpr in activeFrame.variables) {
        statements.push(
          `Here, we create ${varName} using ${rhsExpr}. Since ${rhsExpr} is ${afterText}, ${varName} starts at ${afterText}.`
        );
      } else if (isSingleTargetAssign && rhsExpr && rhsExpr !== afterText && /[+\-*/%(]/.test(rhsExpr)) {
        statements.push(
          `Next, we evaluate ${rhsExpr} and store the result, ${afterText}, in ${varName}.`
        );
      } else {
        statements.push(`Next, we create ${varName} with the value ${afterText}.`);
      }
    } else if (d.kind === 'VariableUpdated' && d.variable) {
      const varName = d.variable;
      const beforeText = speakValue(d.before, objects);
      const afterText = speakValue(d.after, objects);
      const fromTrueBranch =
        ctx.prevStep?.eventType === 'ConditionEvaluated' && Boolean(ctx.prevStep.detail.result);

      if (augMatch && augMatch[1] === varName) {
        statements.push(
          `${varName} ${speakAugmentedOp(augMatch[2])} ${augMatch[3].trim()}, changing from ${beforeText} to ${afterText}.`
        );
      } else if (rhsIsSimpleVar && activeFrame && rhsExpr in activeFrame.variables) {
        if (fromTrueBranch) {
          statements.push(
            `Because that condition was true, we update ${varName} to ${rhsExpr}. Since ${rhsExpr} is ${afterText}, ${varName} changes from ${beforeText} to ${afterText}.`
          );
        } else {
          statements.push(
            `Here, we're assigning the current value of ${rhsExpr} to ${varName}. Since ${rhsExpr} is ${afterText}, ${varName} changes from ${beforeText} to ${afterText}.`
          );
        }
      } else if (fromTrueBranch) {
        statements.push(
          `Since the condition was true, ${varName} updates from ${beforeText} to ${afterText}.`
        );
      } else {
        statements.push(`${varName} updates from ${beforeText} to ${afterText}.`);
      }
    } else if (d.kind === 'VariableDeleted' && d.variable) {
      statements.push(`${d.variable} is removed from the current scope.`);
    }
  }

  if (statements.length === 0) {
    return sourceLine ? `We execute ${sourceLine}.` : 'We complete this assignment.';
  }
  return statements.join(' ');
}

function explainReferenceAssignment(step: TraceStep): string {
  const { diffs, frames, objects, sourceLine } = step;
  const refDiff = diffs.find((d) => d.kind === 'ReferenceAssigned' && d.variable);
  if (!refDiff?.variable || refDiff.after?.kind !== 'ref') {
    return sourceLine ? `We update a reference at ${sourceLine}.` : 'A reference was updated.';
  }

  const varName = refDiff.variable;
  const afterObj = objects[refDiff.after.objectId];
  const afterKind = getKindNoun(afterObj);
  const afterLabel = speakObjectName(afterObj?.label ?? refDiff.after.objectId);
  const otherRefsAfter = getReferencingVariables(refDiff.after.objectId, frames, objects).filter(
    (r) => r !== varName
  );

  if (refDiff.before) {
    const prevObjId = refDiff.before.kind === 'ref' ? refDiff.before.objectId : null;
    const prevObj = prevObjId ? objects[prevObjId] : null;
    const prevLabel = speakObjectName(prevObj?.label ?? getKindNoun(prevObj));
    const prevStillRefs = prevObjId
      ? getReferencingVariables(prevObjId, frames, objects).filter((r) => r !== varName)
      : [];

    if (otherRefsAfter.length > 0) {
      if (prevStillRefs.length > 0) {
        return `Now ${varName} is rebound to ${afterLabel}, the same ${afterKind} referenced by ${joinWithAnd(
          otherRefsAfter
        )}, while ${joinWithAnd(prevStillRefs)} still points to ${prevLabel}.`;
      }
      const droppedNote = prevObj?.unreferenced
        ? ` The earlier ${prevLabel} now has no variables pointing to it.`
        : '';
      return `Now ${varName} is rebound to ${afterLabel}, so both ${joinWithAnd([
        varName,
        ...otherRefsAfter,
      ])} point to the same object.${droppedNote}`;
    }

    const previewClause = afterObj?.preview ? ` (${afterObj.preview})` : '';
    if (prevStillRefs.length > 0) {
      return `Notice this rebinding: ${varName} now points to a new ${afterKind}${previewClause}, while ${joinWithAnd(
        prevStillRefs
      )} still points to the original ${prevLabel}. Changing one won't affect the other.`;
    }
    if (prevObj?.unreferenced) {
      return `${varName} is rebound to a new ${afterKind}${previewClause}, leaving the earlier ${prevLabel} unreferenced.`;
    }
    return `${varName} now points to ${afterLabel}${previewClause}.`;
  }

  // Initial alias assignment: e.g. b = a or b = a[0]
  if (otherRefsAfter.length > 0) {
    const allSharing = joinWithAnd([varName, ...otherRefsAfter]);
    return `Here, ${varName} isn't getting a copy of the ${afterKind}. It's becoming another reference to the same ${afterLabel} object, so ${allSharing} now point to the same object.`;
  }

  return `${varName} now points to ${afterLabel}.`;
}

function explainMutation(step: TraceStep): string {
  const { diffs, objects, frames, sourceLine } = step;
  const receiverMatch = sourceLine.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*(\.|\[)/);
  const receiver = receiverMatch?.[1] ?? null;

  for (const d of diffs) {
    if (!d.objectId) continue;
    const obj = objects[d.objectId];
    const kindNoun = getKindNoun(obj);
    const objLabel = speakObjectName(d.label ?? obj?.label ?? d.objectId);
    const refs = getReferencingVariables(d.objectId, frames, objects);
    const otherRefs = receiver ? refs.filter((r) => r !== receiver) : refs;

    let actionPhrase = '';
    if (d.kind === 'CollectionElementAdded') {
      const valText = speakValue(d.after, objects);
      if (kindNoun === 'set') {
        actionPhrase = `adding ${valText} to that set`;
      } else if (d.index !== undefined) {
        actionPhrase = `adding ${valText} to that ${kindNoun}`;
      } else if (d.key !== undefined && kindNoun === 'list') {
        actionPhrase = `adding ${valText} to that list`;
      } else if (d.key !== undefined) {
        const cleanKey = d.key.replace(/^['"]|['"]$/g, '');
        actionPhrase = `adding the key ${cleanKey} with value ${valText}`;
      } else {
        actionPhrase = `adding ${valText} to that ${kindNoun}`;
      }
    } else if (d.kind === 'CollectionElementUpdated') {
      const beforeText = speakValue(d.before, objects);
      const afterText = speakValue(d.after, objects);
      if (d.index !== undefined) {
        actionPhrase = `updating index ${d.index} from ${beforeText} to ${afterText}`;
      } else if (d.key !== undefined && kindNoun === 'list') {
        const cleanIdx = d.key.replace(/^\[|\]$/g, '');
        actionPhrase = `updating index ${cleanIdx} from ${beforeText} to ${afterText}`;
      } else if (d.key !== undefined) {
        const cleanKey = d.key.replace(/^['"]|['"]$/g, '');
        actionPhrase = `changing the value for ${cleanKey} from ${beforeText} to ${afterText}`;
      }
    } else if (d.kind === 'CollectionElementRemoved') {
      const beforeText = speakValue(d.before, objects);
      if (kindNoun === 'set') {
        actionPhrase = `removing ${beforeText} from that set`;
      } else if (d.index !== undefined) {
        actionPhrase = `removing ${beforeText} from index ${d.index}`;
      } else if (d.key !== undefined && kindNoun === 'list') {
        const cleanIdx = d.key.replace(/^\[|\]$/g, '');
        actionPhrase = `removing ${beforeText} from index ${cleanIdx}`;
      } else {
        const cleanKey = (d.key ?? '').replace(/^['"]|['"]$/g, '');
        actionPhrase = `removing key ${cleanKey}`;
      }
    } else if (d.kind === 'ObjectMutated') {
      const afterText = speakValue(d.after, objects);
      actionPhrase = `setting ${d.key ?? 'an attribute'} to ${afterText}`;
    }

    if (!actionPhrase) continue;

    if (receiver && otherRefs.length > 0) {
      return `Here, ${receiver} is pointing to the same ${kindNoun} as ${joinWithAnd(
        otherRefs
      )}. We're ${actionPhrase}, so the object itself changes — that's why both ${joinWithAnd(
        refs
      )} will show the updated ${kindNoun}.`;
    }

    if (refs.length > 1) {
      return `We mutate ${objLabel} in place by ${actionPhrase}. Because ${joinWithAnd(
        refs
      )} all reference it, they all see this change.`;
    }

    const targetName = receiver ?? objLabel;
    return `Next, we update ${targetName} in place by ${actionPhrase}.`;
  }

  const fallback = buildWhyExplanation(step, null);
  return fallback ? speakObjectName(fallback) : `We modify the object at line ${step.lineno}.`;
}

function explainCondition(step: TraceStep): string {
  const { detail, sourceLine } = step;
  const passed = Boolean(detail.result);

  let checkSentence = '';
  if (detail.comparison) {
    const { leftExpr, leftVal, op, rightExpr, rightVal } = detail.comparison;
    const leftSpoken = speakObjectName(leftVal);
    const rightSpoken = speakObjectName(rightVal);
    const leftTag =
      leftExpr && leftExpr !== leftVal
        ? `${leftExpr}, which is ${leftSpoken},`
        : leftSpoken;
    const rightTag =
      rightExpr && rightExpr !== rightVal
        ? `${rightExpr}, which is ${rightSpoken}`
        : rightSpoken;
    checkSentence = `We're checking whether ${leftTag} ${speakQuestionOp(op)} ${rightTag}.`;
  } else {
    const expr = detail.expression || sourceLine;
    const bindingNotes =
      detail.bindings && detail.bindings.length > 0
        ? ` (with ${joinWithAnd(
            detail.bindings.map((b) => `${b.name} equal to ${speakObjectName(b.repr)}`)
          )})`
        : '';
    checkSentence = `We're evaluating ${expr}${bindingNotes}.`;
  }

  let outcomeSentence = '';
  if (detail.comparison) {
    if (passed) {
      if (detail.branch === 'loop') {
        outcomeSentence = 'It is, so the loop runs another iteration.';
      } else if (detail.branch === 'if') {
        outcomeSentence = 'It is, so the condition is true and the if branch runs.';
      } else {
        outcomeSentence = 'It is, so the condition is true.';
      }
    } else {
      if (detail.branch === 'else') {
        outcomeSentence = "It isn't, so the condition is false and we move to the else branch.";
      } else if (detail.kind === 'While') {
        outcomeSentence = "It isn't, so the loop condition is false and the loop finishes.";
      } else {
        outcomeSentence = "It isn't, so the condition is false and this branch is skipped.";
      }
    }
  } else {
    if (passed) {
      outcomeSentence =
        detail.branch === 'loop'
          ? 'It evaluates to true, so we continue into the loop body.'
          : 'It evaluates to true, so this branch runs.';
    } else {
      outcomeSentence =
        detail.branch === 'else'
          ? 'It evaluates to false, so we move to the else branch.'
          : 'It evaluates to false, so this branch is skipped.';
    }
  }

  return `${checkSentence} ${outcomeSentence}`;
}

function explainLoopIteration(step: TraceStep): string {
  const { detail, objects } = step;
  const iter = detail.iteration ?? 1;
  const valText = detail.targetValue ? speakValue(detail.targetValue, objects) : null;
  const target = detail.target;
  const bindings = detail.targetBindings ?? [];

  if (iter === 1) {
    const totalNote =
      detail.total !== null && detail.total !== undefined
        ? ` across ${detail.total} items`
        : '';
    if (bindings.length > 1) {
      const boundText = joinWithAnd(
        bindings.map((b) => `${b.name} set to ${speakValue(b.value, objects)}`)
      );
      return `We start iterating${totalNote}, with ${boundText} for the first pass.`;
    }
    if (target && valText) {
      return `We start iterating${totalNote}, with ${target} set to ${valText} for the first pass.`;
    }
    return `We begin the first iteration of the loop${totalNote}.`;
  }

  const progressNote =
    detail.total !== null && detail.total !== undefined ? ` (${iter} of ${detail.total})` : '';
  if (bindings.length > 1) {
    const boundText = joinWithAnd(
      bindings.map((b) => `${b.name} becomes ${speakValue(b.value, objects)}`)
    );
    return `Moving to the next loop iteration${progressNote}, ${boundText}.`;
  }
  if (target && valText) {
    return `Moving to the next loop iteration${progressNote}, ${target} becomes ${valText}.`;
  }
  return `Moving to iteration ${iter}${progressNote}.`;
}

function explainFunctionCall(step: TraceStep): string {
  const { detail, frames, objects } = step;
  const fnName = detail.functionName ?? 'the function';
  const matchingFrames = frames.filter((f) => !f.isGlobal && f.name === fnName);
  const isRecursive = matchingFrames.length > 1;
  const args = (detail.args ?? []).map(
    (a) => `${a.name} equal to ${speakValue(a.value, objects)}`
  );
  const argPhrase = args.length > 0 ? ` with ${joinWithAnd(args)}` : '';

  if (isRecursive) {
    return `We're calling ${fnName} again${argPhrase}. This pushes a new ${fnName} frame onto the call stack while the previous call waits for its result.`;
  }

  return `Now we call ${fnName}${argPhrase}, pushing a new frame onto the call stack.`;
}

function explainFunctionReturn(step: TraceStep, ctx: NarrationRuntimeContext): string {
  const { detail, frames, objects } = step;
  const fnName = detail.functionName ?? 'the function';
  const retVal = detail.returnValue ? speakValue(detail.returnValue, objects) : 'None';

  // At FunctionReturned, the returning frame is typically still at the top of `frames`
  // until the next step pops it; check whether an outer caller of the same function is waiting.
  const currSameFrames = frames.filter((f) => !f.isGlobal && f.name === fnName);
  const returningFrame =
    currSameFrames.find((f) => f.frameId === step.activeFrameId) ??
    currSameFrames[currSameFrames.length - 1];
  const waitingSameCallers = currSameFrames.filter((f) => f !== returningFrame);

  const prevSameFrames =
    ctx.prevStep?.frames.filter((f) => !f.isGlobal && f.name === fnName) ?? [];
  const callerFrame =
    waitingSameCallers[waitingSameCallers.length - 1] ??
    (currSameFrames.length === 0 && prevSameFrames.length >= 2
      ? prevSameFrames[prevSameFrames.length - 2]
      : undefined);

  const returningSummary = (() => {
    if (!returningFrame) return fnName;
    const entries = Object.entries(returningFrame.variables);
    if (entries.length === 1) {
      return `${fnName}(${speakValue(entries[0][1], objects)})`;
    }
    return fnName;
  })();

  if (callerFrame) {
    const callerEntries = Object.entries(callerFrame.variables);
    const argHint =
      callerEntries.length === 1
        ? ` (where ${callerEntries[0][0]} is ${speakValue(callerEntries[0][1], objects)})`
        : '';
    return `${returningSummary} returns ${retVal} and pops its frame. Now the previous ${fnName} call${argHint} can resume with that result.`;
  }

  const hadRecursionEarlier = (ctx.allSteps ?? []).some(
    (s) => s.frames.filter((f) => !f.isGlobal && f.name === fnName).length > 1
  );
  if (hadRecursionEarlier) {
    return `${returningSummary} returns the final result, ${retVal}, back to the caller and finishes unwinding the call stack.`;
  }

  return `${fnName} finishes and returns ${retVal} to its caller, removing its stack frame.`;
}

function explainError(step: TraceStep): string {
  const { detail } = step;
  const errType = detail.type ?? 'Error';
  const sub = detail.subscripts?.[0];

  if (errType === 'IndexError' && sub && sub.length !== null && sub.length !== undefined) {
    const maxValid = Math.max(0, sub.length - 1);
    const rangeNote =
      sub.length > 0
        ? ` Valid indices only run from 0 to ${maxValid}.`
        : ' Because the list is empty, it has no valid indices.';
    return `Here's what went wrong: the code tried to access index ${sub.index}, but the list only contains ${
      sub.length
    } ${sub.length === 1 ? 'item' : 'items'}.${rangeNote} That raises an IndexError.`;
  }

  if (errType === 'ZeroDivisionError') {
    return 'Execution stopped with a ZeroDivisionError because the program tried to divide by zero.';
  }

  if (errType === 'KeyError') {
    return `Execution stopped with a KeyError because that key was not found in the dictionary.`;
  }

  const msg = detail.message ? `: ${detail.message}` : '';
  return `Execution stopped at line ${step.lineno} due to a ${errType}${msg}.`;
}

/**
 * Generates a natural, conversational, deterministic programming-tutor explanation
 * strictly grounded in the normalized execution trace and runtime state.
 */
export function generateExplanation(
  step: TraceStep,
  ctx: NarrationRuntimeContext = {}
): string {
  const { eventType, detail, sourceLine, objects } = step;
  const isFinalStep =
    ctx.totalSteps !== undefined &&
    ctx.stepIndex !== undefined &&
    ctx.stepIndex === ctx.totalSteps - 1;

  let explanation = '';

  switch (eventType) {
    case 'ProgramStarted':
      explanation = `Execution starts at line ${step.lineno}.`;
      break;

    case 'ProgramFinished':
      explanation = 'The program has finished executing.';
      break;

    case 'VariableCreated':
    case 'VariableUpdated':
    case 'VariableDeleted':
      explanation = explainAssignmentStep(step, ctx);
      break;

    case 'ReferenceAssigned':
      explanation = explainReferenceAssignment(step);
      break;

    case 'ObjectCreated': {
      const createdObjDiff = step.diffs.find((d) => d.kind === 'ObjectCreated' && d.objectId);
      const createdVarDiff = step.diffs.find(
        (d) => (d.kind === 'VariableCreated' || d.kind === 'ReferenceAssigned') && d.variable
      );
      if (createdObjDiff?.objectId) {
        const obj = objects[createdObjDiff.objectId];
        const kindNoun = getKindNoun(obj);
        if (createdVarDiff?.variable) {
          explanation = `${getTimeCue(ctx)} we create a new ${kindNoun} and bind ${
            createdVarDiff.variable
          } to it.`;
        } else {
          explanation = `${getTimeCue(ctx)} a new ${speakObjectName(
            obj?.label ?? kindNoun
          )} is created in memory.`;
        }
      } else {
        explanation = sourceLine ? `We execute ${sourceLine}.` : 'A new object is created.';
      }
      break;
    }

    case 'CollectionElementAdded':
    case 'CollectionElementUpdated':
    case 'CollectionElementRemoved':
    case 'ObjectMutated':
      explanation = explainMutation(step);
      break;

    case 'ConditionEvaluated':
      explanation = explainCondition(step);
      break;

    case 'LoopIteration':
      explanation = explainLoopIteration(step);
      break;

    case 'FunctionCalled':
      explanation = explainFunctionCall(step);
      break;

    case 'FunctionReturned':
      explanation = explainFunctionReturn(step, ctx);
      break;

    case 'OutputWritten': {
      const outText = (detail.output ?? step.stdoutDelta ?? '').trimEnd();
      const lead = isFinalStep && (ctx.stepIndex ?? 0) > 0 ? 'Finally, ' : '';
      const bindings = detail.bindings ?? [];
      if (outText && bindings.length === 1) {
        const b = bindings[0];
        const spokenVal = speakObjectName(b.repr).replace(/^['"]|['"]$/g, '');
        if (isFinalStep && (ctx.stepIndex ?? 0) > 0) {
          explanation = `Here, we're printing the final value of ${b.name}. Its value is ${spokenVal}, so ${outText} is written to the output.`;
        } else {
          explanation = `Here, we print ${b.name}. Its value is ${spokenVal}, so ${outText} is written to the output.`;
        }
      } else {
        explanation = outText
          ? `${lead}print writes ${outText} to the output.`
          : `${lead}print writes a blank line to the output.`;
      }
      break;
    }

    case 'ExceptionThrown':
    case 'RuntimeError':
      explanation = explainError(step);
      break;

    case 'Timeout':
      explanation = `Execution timed out at line ${step.lineno} because the program ran longer than allowed.`;
      break;

    default: {
      const why = buildWhyExplanation(step, ctx.prevStep ?? null);
      if (why) {
        explanation = speakObjectName(why);
      } else if (sourceLine) {
        explanation = `We run ${sourceLine}.`;
      } else {
        explanation = 'This line finishes without changing any variables.';
      }
      break;
    }
  }

  return explanation.replace(/\s+/g, ' ').trim();
}
