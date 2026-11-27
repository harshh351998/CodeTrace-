import { TraceStep } from '../models/trace';
import { formatRuntimeValue, getReferencingVariables } from './stateDiff';

/**
 * Generates concise, deterministic explanations derived strictly from actual trace
 * events, runtime values, and object relationships — never fabricating state.
 */
export function buildWhyExplanation(
  step: TraceStep,
  prevStep: TraceStep | null
): string | null {
  const { eventType, detail, diffs, objects, frames, sourceLine } = step;

  if (eventType === 'ConditionEvaluated') {
    const evalText = detail.evaluated ?? detail.expression ?? '';
    if (detail.result) {
      return detail.kind === 'While'
        ? `${evalText} is True, so the loop executes another iteration.`
        : `${evalText} is True, so execution enters the if branch.`;
    }
    if (detail.kind === 'While') {
      return `${evalText} is False, so the while loop exits.`;
    }
    return detail.branch === 'else'
      ? `${evalText} is False, so execution takes the else branch.`
      : `${evalText} is False, so the branch is skipped.`;
  }

  if (eventType === 'LoopIteration') {
    const totalPart = detail.total != null ? ` of ${detail.total}` : '';
    const bindingPart =
      detail.targetBindings && detail.targetBindings.length > 0
        ? ` (${detail.targetBindings
            .map((b) => `${b.name} = ${formatRuntimeValue(b.value, objects)}`)
            .join(', ')})`
        : detail.targetValue
        ? ` (${detail.target} = ${formatRuntimeValue(detail.targetValue, objects)})`
        : '';
    return `Advances loop to iteration ${detail.iteration}${totalPart}${bindingPart}.`;
  }

  if (eventType === 'FunctionCalled') {
    const argsText = (detail.args ?? [])
      .map((a) => `${a.name}=${formatRuntimeValue(a.value, objects)}`)
      .join(', ');
    return `Pushes a new ${detail.functionName}(${argsText}) frame onto the call stack.`;
  }

  if (eventType === 'FunctionReturned') {
    const retText = detail.returnValue ? formatRuntimeValue(detail.returnValue, objects) : 'None';
    return `${detail.functionName}() returns ${retText} to its caller and removes its stack frame.`;
  }

  if (
    eventType === 'CollectionElementAdded' ||
    eventType === 'CollectionElementUpdated' ||
    eventType === 'CollectionElementRemoved' ||
    eventType === 'ObjectMutated'
  ) {
    const mut = diffs.find(
      (d) =>
        d.kind === 'CollectionElementAdded' ||
        d.kind === 'CollectionElementUpdated' ||
        d.kind === 'CollectionElementRemoved' ||
        d.kind === 'ObjectMutated'
    );
    if (mut?.objectId) {
      const label = mut.label ?? mut.objectId;
      const refs = getReferencingVariables(mut.objectId, frames, objects);
      const receiverMatch = sourceLine.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*(\.|\[)/);
      const receiver = receiverMatch?.[1];
      if (refs.length > 1 && receiver) {
        return `${receiver} references ${label} (shared with ${refs
          .filter((r) => r !== receiver)
          .join(', ')}), so modifying ${receiver} mutates ${label} in place.`;
      }
      if (receiver) {
        return `${receiver} points to ${label}, updating ${label} in place.`;
      }
      return `${label} is mutated in place.`;
    }
  }

  if (eventType === 'ReferenceAssigned') {
    const refDiff = diffs.find((d) => d.kind === 'ReferenceAssigned' && d.variable);
    if (refDiff?.variable && refDiff.after?.kind === 'ref') {
      const targetObj = objects[refDiff.after.objectId];
      const targetLabel = targetObj?.label ?? refDiff.after.objectId;
      const otherRefs = getReferencingVariables(refDiff.after.objectId, frames, objects).filter(
        (r) => r !== refDiff.variable
      );
      const prevObjId = refDiff.before?.kind === 'ref' ? refDiff.before.objectId : null;
      const prevObj = prevObjId ? objects[prevObjId] : null;
      const unrefNote =
        prevObj && prevObj.unreferenced ? ` ${prevObj.label} now has no references.` : '';

      const verb = refDiff.before ? 'rebound' : 'bound';
      if (otherRefs.length > 0) {
        return `${refDiff.variable} is ${verb} to ${targetLabel} (shared with ${otherRefs.join(
          ', '
        )}), not a copy.${unrefNote}`;
      }
      return `${refDiff.variable} now references ${targetLabel}.${unrefNote}`;
    }
  }

  if (eventType === 'VariableCreated') {
    const varDiff = diffs.find((d) => d.kind === 'VariableCreated' && d.variable);
    if (varDiff?.variable && varDiff.after?.kind === 'ref') {
      const oid = varDiff.after.objectId;
      const label = objects[oid]?.label ?? oid;
      const otherRefs = getReferencingVariables(oid, frames, objects).filter(
        (r) => r !== varDiff.variable
      );
      if (otherRefs.length > 0) {
        return `${varDiff.variable} is bound to the existing ${label} (shared with ${otherRefs.join(
          ', '
        )}), not a copy.`;
      }
      return `Creates ${label} in memory and binds ${varDiff.variable} to it.`;
    }
  }

  if (eventType === 'VariableUpdated') {
    const varDiff = diffs.find((d) => d.kind === 'VariableUpdated' && d.variable);
    if (varDiff?.variable) {
      if (prevStep?.eventType === 'ConditionEvaluated' && prevStep.detail.result) {
        return `Because ${prevStep.detail.evaluated ?? 'the condition'} was True, ${
          varDiff.variable
        } updates from ${formatRuntimeValue(varDiff.before, objects)} to ${formatRuntimeValue(
          varDiff.after,
          objects
        )}.`;
      }
      return `${varDiff.variable} is reassigned from ${formatRuntimeValue(
        varDiff.before,
        objects
      )} to ${formatRuntimeValue(varDiff.after, objects)}.`;
    }
  }

  if (eventType === 'OutputWritten') {
    return `print() writes ${(detail.output ?? step.stdoutDelta).trimEnd()} to standard output.`;
  }

  if (eventType === 'ExceptionThrown' || eventType === 'RuntimeError') {
    const sub = detail.subscripts?.[0];
    if (detail.type === 'IndexError' && sub && sub.length !== null) {
      return `Index ${sub.index} is outside the valid range ${sub.availableRange ?? '0'} for a list of length ${sub.length}.`;
    }
    return `Execution halted at line ${step.lineno} due to ${detail.type ?? 'an error'}.`;
  }

  if (eventType === 'ExpressionEvaluated') {
    const trimmed = sourceLine.trim();
    if (trimmed === 'break') {
      return 'Exits the nearest enclosing loop immediately.';
    }
    if (trimmed === 'continue') {
      return 'Skips the remaining loop body and moves to the next iteration.';
    }
  }

  return null;
}
