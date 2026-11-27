import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  Edge,
  Handle,
  MarkerType,
  Node,
  NodeProps,
  Position,
  ReactFlow,
  ReactFlowInstance,
} from '@xyflow/react';
import { motion } from 'motion/react';
import { ArrowRight, Maximize2, Pin } from 'lucide-react';
import { HeapObject, RuntimeValue, StackFrame, TraceStep } from '../../trace/models/trace';
import { formatRuntimeValue } from '../../trace/diff/stateDiff';
import { ActionTooltip } from '../../components/ui/ActionTooltip';
import type { ThemeMode } from '../../App';

interface FrameNodeData extends Record<string, unknown> {
  frame: StackFrame;
  isActive: boolean;
  isSelectedFrame: boolean;
  showVariables: boolean;
  showObjectLabels: boolean;
  changedVars: Set<string>;
  highlightedVar: string | null;
  hoveredObjectId: string | null;
  pinnedVars: string[];
  objects: Record<string, HeapObject>;
  onSelectFrame: (frameId: string) => void;
  onSelectVar: (frameId: string, varName: string, val: RuntimeValue) => void;
  onHoverVariable?: (varName: string | null) => void;
  onTogglePin?: (varName: string) => void;
}

const FrameNode: React.FC<NodeProps<Node<FrameNodeData>>> = ({ data }) => {
  const {
    frame,
    isActive,
    isSelectedFrame,
    showVariables,
    showObjectLabels,
    changedVars,
    highlightedVar,
    hoveredObjectId,
    pinnedVars,
    objects,
    onSelectFrame,
    onSelectVar,
    onHoverVariable,
    onTogglePin,
  } = data;

  const entries = Object.entries(frame.variables);

  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
      onClick={() => onSelectFrame(frame.frameId)}
      className={`min-w-[208px] max-w-[268px] rounded-lg bg-white dark:bg-[#111827] border transition-colors duration-150 ${
        isActive
          ? 'border-sky-500 shadow-xs'
          : isSelectedFrame
          ? 'border-slate-400 dark:border-slate-500'
          : 'border-slate-200 dark:border-slate-800'
      }`}
    >
      <div
        className={`px-3 py-1.5 border-b flex items-center justify-between text-xs rounded-t-lg ${
          isActive
            ? 'bg-sky-50/80 dark:bg-sky-950/50 border-sky-100 dark:border-sky-900/70 text-sky-900 dark:text-sky-200'
            : 'bg-slate-50 dark:bg-[#131A26] border-slate-100 dark:border-slate-800 text-slate-700 dark:text-slate-200'
        }`}
      >
        <span className="font-mono-code font-semibold truncate">
          {frame.isGlobal ? 'Global' : `${frame.name}()`}
        </span>
        <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums ml-2 shrink-0">
          L{frame.lineno}
        </span>
      </div>

      {showVariables && (
        <div className="p-2 space-y-1">
          {entries.length === 0 ? (
            <div className="px-1.5 py-1 text-[11px] text-slate-400 dark:text-slate-500">
              No variables
            </div>
          ) : (
            entries.map(([varName, val]) => {
              const isChanged = changedVars.has(varName);
              const isHighlighted =
                highlightedVar === `${frame.frameId}:${varName}` ||
                (hoveredObjectId !== null && val.kind === 'ref' && val.objectId === hoveredObjectId);
              const isPinned = pinnedVars.includes(varName);
              const refObj = val.kind === 'ref' ? objects[val.objectId] : null;
              const refLabel = refObj
                ? showObjectLabels
                  ? refObj.label
                  : refObj.typeName
                : '';

              return (
                <div
                  key={varName}
                  onMouseEnter={() => onHoverVariable?.(varName)}
                  onMouseLeave={() => onHoverVariable?.(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectVar(frame.frameId, varName, val);
                  }}
                  className={`group relative px-2 py-1 rounded flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors ${
                    isHighlighted
                      ? 'bg-sky-100/80 dark:bg-sky-950/60 text-sky-950 dark:text-sky-200'
                      : isChanged
                      ? 'bg-amber-50 dark:bg-amber-950/40 text-slate-900 dark:text-amber-100'
                      : 'hover:bg-slate-50 dark:hover:bg-[#1A2233] text-slate-800 dark:text-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-1 min-w-0">
                    {onTogglePin && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onTogglePin(varName);
                        }}
                        title={isPinned ? 'Unpin from Watch' : 'Pin to Watch'}
                        aria-label={isPinned ? `Unpin ${varName}` : `Pin ${varName} to watch`}
                        className={`shrink-0 p-0.5 rounded transition-opacity ${
                          isPinned
                            ? 'text-sky-600 dark:text-sky-400 opacity-100'
                            : 'text-slate-300 dark:text-slate-600 opacity-0 group-hover:opacity-100 hover:text-sky-600 dark:hover:text-sky-400'
                        }`}
                      >
                        <Pin className="w-2.5 h-2.5" />
                      </button>
                    )}
                    <span className="font-mono-code font-medium truncate">{varName}</span>
                  </div>

                  {val.kind === 'primitive' ? (
                    <span className="font-mono-code text-slate-700 dark:text-slate-300 truncate max-w-[115px]">
                      {val.repr}
                    </span>
                  ) : (
                    <span className="font-mono-code text-[11px] text-sky-700 dark:text-sky-400 shrink-0">
                      {refLabel}
                    </span>
                  )}
                  {val.kind === 'ref' && (
                    <Handle
                      type="source"
                      position={Position.Right}
                      id={`var-${varName}`}
                      className="!w-2 !h-2 !bg-sky-600 dark:!bg-sky-400 !border !border-white dark:!border-[#111827] !-right-1"
                    />
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </motion.div>
  );
};

interface ObjectMutationInfo {
  addedKeys: Set<string>;
  updatedKeys: Map<string, { before: string; after: string }>;
  removedItems: string[];
}

interface ObjectNodeData extends Record<string, unknown> {
  obj: HeapObject;
  allObjects: Record<string, HeapObject>;
  showObjectLabels: boolean;
  isMutated: boolean;
  isCreated: boolean;
  isSelected: boolean;
  isHovered: boolean;
  isExpanded: boolean;
  mutationInfo?: ObjectMutationInfo;
  onToggleExpand: (objectId: string) => void;
  onSelectObject: (objectId: string) => void;
  onHoverObject?: (objectId: string | null) => void;
}

const COLLAPSE_THRESHOLD = 8;

const ObjectNode: React.FC<NodeProps<Node<ObjectNodeData>>> = ({ data }) => {
  const {
    obj,
    allObjects,
    showObjectLabels,
    isMutated,
    isCreated,
    isSelected,
    isHovered,
    isExpanded,
    mutationInfo,
    onToggleExpand,
    onSelectObject,
    onHoverObject,
  } = data;

  const isUnreferenced = Boolean(obj.unreferenced);
  const totalItems = obj.elements?.length ?? obj.entries?.length ?? obj.attributes?.length ?? 0;
  const isLarge = totalItems > COLLAPSE_THRESHOLD || obj.truncated;
  const shouldCollapse = isLarge && !isExpanded;

  const displayElements = useMemo(() => {
    if (!obj.elements) return null;
    if (!shouldCollapse) return { head: obj.elements, tail: [] as typeof obj.elements };
    if (obj.elements.length <= 5) return { head: obj.elements, tail: [] as typeof obj.elements };
    return {
      head: obj.elements.slice(0, 3),
      tail: obj.elements.slice(-1),
    };
  }, [obj.elements, shouldCollapse]);

  const displayEntries = useMemo(() => {
    if (!obj.entries) return null;
    return shouldCollapse ? obj.entries.slice(0, 5) : obj.entries;
  }, [obj.entries, shouldCollapse]);

  const displayAttrs = useMemo(() => {
    if (!obj.attributes) return null;
    return shouldCollapse ? obj.attributes.slice(0, 5) : obj.attributes;
  }, [obj.attributes, shouldCollapse]);

  const borderClass = isSelected
    ? 'border-sky-600 dark:border-sky-500 ring-2 ring-sky-200/70 dark:ring-sky-500/30 shadow-xs'
    : isHovered
    ? 'border-sky-400 dark:border-sky-500 ring-1 ring-sky-200 dark:ring-sky-500/25'
    : isMutated
    ? 'border-amber-500 ring-2 ring-amber-200/70 dark:ring-amber-500/25'
    : isCreated
    ? 'border-sky-400 dark:border-sky-500/80 ring-2 ring-sky-100 dark:ring-sky-500/20'
    : isUnreferenced
    ? 'border-dashed border-slate-300 dark:border-slate-700 opacity-65'
    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700';

  const headerToneClass = isMutated
    ? 'bg-amber-50/70 dark:bg-amber-950/40 border-amber-100 dark:border-amber-900/60 text-amber-950 dark:text-amber-200'
    : isCreated
    ? 'bg-sky-50/70 dark:bg-sky-950/40 border-sky-100 dark:border-sky-900/60 text-sky-950 dark:text-sky-200'
    : isUnreferenced
    ? 'bg-slate-50/70 dark:bg-[#131A26] border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400'
    : obj.kind === 'instance'
    ? 'bg-indigo-50/60 dark:bg-indigo-950/40 border-indigo-100 dark:border-indigo-900/60 text-indigo-950 dark:text-indigo-200'
    : 'bg-slate-50 dark:bg-[#131A26] border-slate-100 dark:border-slate-800 text-slate-800 dark:text-slate-200';

  return (
    <motion.div
      initial={isCreated ? { opacity: 0, scale: 0.96 } : false}
      animate={{ opacity: isUnreferenced ? 0.68 : 1, scale: 1 }}
      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
      onClick={() => onSelectObject(obj.id)}
      onMouseEnter={() => onHoverObject?.(obj.id)}
      onMouseLeave={() => onHoverObject?.(null)}
      className={`min-w-[200px] max-w-[285px] rounded-lg bg-white dark:bg-[#111827] border cursor-pointer transition-all duration-150 ${borderClass}`}
    >
      <Handle
        type="target"
        position={Position.Left}
        id="target"
        className={`!w-2 !h-2 !border !border-white dark:!border-[#111827] !-left-1 ${
          isUnreferenced ? '!bg-slate-300 dark:!bg-slate-600' : '!bg-slate-400 dark:!bg-slate-500'
        }`}
      />

      <div
        className={`px-3 py-1.5 border-b flex items-center justify-between gap-2 text-xs rounded-t-lg ${headerToneClass}`}
      >
        <span className="font-mono-code font-semibold truncate">
          {showObjectLabels ? obj.label : obj.typeName}
        </span>
        <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
          {isUnreferenced ? 'Unreferenced' : obj.typeName}
        </span>
      </div>

      <div className={`p-2 text-xs space-y-1 ${isExpanded ? 'max-h-56 overflow-y-auto' : ''}`}>
        {isLarge && (
          <div className="px-1.5 pb-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {(obj.length ?? totalItems).toLocaleString()} elements
          </div>
        )}

        {obj.kind === 'function' && (
          <div className="px-1.5 py-0.5 font-mono-code text-slate-600 dark:text-slate-300 truncate">
            {obj.preview}
          </div>
        )}

        {/* Set: compact unique unordered elements */}
        {obj.kind === 'set' && displayElements && (
          <>
            {obj.elements && obj.elements.length === 0 ? (
              <div className="px-1.5 py-0.5 text-slate-400 dark:text-slate-500">set()</div>
            ) : (
              <div className="flex flex-wrap gap-1 px-0.5 py-0.5">
                {displayElements.head.map((el) => {
                  const key = `[${el.index}]`;
                  const isAdded = mutationInfo?.addedKeys.has(key);
                  const valText =
                    el.value.kind === 'ref' ? formatRuntimeValue(el.value, allObjects) : el.value.repr;
                  return (
                    <span
                      key={el.index}
                      className={`relative font-mono-code text-[11px] px-1.5 py-0.5 rounded border ${
                        isAdded
                          ? 'bg-emerald-50 dark:bg-emerald-950/45 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300 font-semibold'
                          : 'bg-slate-50 dark:bg-[#1A2233] border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {isAdded ? `+${valText}` : valText}
                    </span>
                  );
                })}
                {displayElements.tail.length > 0 && (
                  <span className="text-[11px] text-slate-400 dark:text-slate-500 px-1">…</span>
                )}
              </div>
            )}
          </>
        )}

        {/* List & Tuple: ordered indexed cells */}
        {(obj.kind === 'list' || obj.kind === 'tuple') && displayElements && (
          <>
            {obj.elements && obj.elements.length === 0 ? (
              <div className="px-1.5 py-0.5 text-slate-400 dark:text-slate-500">
                {obj.kind === 'list' ? '[]' : '()'}
              </div>
            ) : (
              <>
                {displayElements.head.map((el) => {
                  const key = `[${el.index}]`;
                  const isAdded = mutationInfo?.addedKeys.has(key);
                  const updated = mutationInfo?.updatedKeys.get(key);
                  const isTuple = obj.kind === 'tuple';
                  return (
                    <div
                      key={el.index}
                      className={`relative px-2 py-0.5 rounded flex items-center justify-between gap-3 ${
                        isAdded
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70'
                          : updated
                          ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70'
                          : isTuple
                          ? 'bg-slate-50/90 dark:bg-[#1A2233]/80 border border-slate-200/70 dark:border-slate-700/70'
                          : 'bg-slate-50/70 dark:bg-[#161E2E]'
                      }`}
                    >
                      <span className="font-mono-code text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                        {isTuple ? `(${el.index})` : `[${el.index}]`}
                      </span>
                      {el.value.kind === 'ref' ? (
                        <span className="font-mono-code text-[11px] text-sky-700 dark:text-sky-400">
                          {formatRuntimeValue(el.value, allObjects)}
                        </span>
                      ) : updated ? (
                        <span className="font-mono-code text-[11px] text-amber-900 dark:text-amber-300 flex items-center gap-1">
                          <span className="text-slate-400 dark:text-slate-500 line-through">
                            {updated.before}
                          </span>
                          <ArrowRight className="w-2.5 h-2.5 text-amber-600 dark:text-amber-400" />
                          <span className="font-semibold">{updated.after}</span>
                        </span>
                      ) : (
                        <span
                          className={`font-mono-code truncate max-w-[160px] ${
                            isAdded
                              ? 'font-semibold text-emerald-800 dark:text-emerald-300'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {isAdded ? `+${el.value.repr}` : el.value.repr}
                        </span>
                      )}
                      {el.value.kind === 'ref' && (
                        <Handle
                          type="source"
                          position={Position.Right}
                          id={`el-${el.index}`}
                          className="!w-2 !h-2 !bg-sky-600 dark:!bg-sky-400 !border !border-white dark:!border-[#111827] !-right-1"
                        />
                      )}
                    </div>
                  );
                })}
                {displayElements.tail.length > 0 && (
                  <div className="px-2 text-[11px] text-slate-400 dark:text-slate-500 font-mono-code">
                    ...
                  </div>
                )}
                {displayElements.tail.map((el) => (
                  <div
                    key={el.index}
                    className="relative px-2 py-0.5 rounded bg-slate-50/70 dark:bg-[#161E2E] flex items-center justify-between gap-3"
                  >
                    <span className="font-mono-code text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                      [{el.index}]
                    </span>
                    <span className="font-mono-code text-slate-800 dark:text-slate-200 truncate max-w-[160px]">
                      {el.value.kind === 'ref'
                        ? formatRuntimeValue(el.value, allObjects)
                        : el.value.repr}
                    </span>
                  </div>
                ))}
              </>
            )}
          </>
        )}

        {/* Dictionary: key -> value rows */}
        {displayEntries && (
          <>
            {obj.entries && obj.entries.length === 0 ? (
              <div className="px-1.5 py-0.5 text-slate-400 dark:text-slate-500">{'{}'}</div>
            ) : (
              displayEntries.map((entry) => {
                const isAdded = mutationInfo?.addedKeys.has(entry.key);
                const updated = mutationInfo?.updatedKeys.get(entry.key);
                return (
                  <div
                    key={entry.key}
                    className={`relative px-2 py-0.5 rounded flex items-center justify-between gap-2 ${
                      isAdded
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70'
                        : updated
                        ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70'
                        : 'bg-slate-50/70 dark:bg-[#161E2E]'
                    }`}
                  >
                    <span className="font-mono-code text-[11px] text-slate-600 dark:text-slate-300 truncate max-w-[90px] flex items-center gap-1">
                      <span className="truncate">{entry.key}</span>
                      <span className="text-slate-300 dark:text-slate-600 shrink-0">→</span>
                    </span>
                    {entry.value.kind === 'ref' ? (
                      <span className="font-mono-code text-[11px] text-sky-700 dark:text-sky-400 shrink-0">
                        {formatRuntimeValue(entry.value, allObjects)}
                      </span>
                    ) : updated ? (
                      <span className="font-mono-code text-[11px] text-amber-900 dark:text-amber-300 flex items-center gap-1 shrink-0">
                        <span className="text-slate-400 dark:text-slate-500 line-through">
                          {updated.before}
                        </span>
                        <ArrowRight className="w-2.5 h-2.5 text-amber-600 dark:text-amber-400" />
                        <span className="font-semibold">{updated.after}</span>
                      </span>
                    ) : (
                      <span
                        className={`font-mono-code truncate max-w-[120px] ${
                          isAdded
                            ? 'font-semibold text-emerald-800 dark:text-emerald-300'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {isAdded ? `+${entry.value.repr}` : entry.value.repr}
                      </span>
                    )}
                    {entry.value.kind === 'ref' && (
                      <Handle
                        type="source"
                        position={Position.Right}
                        id={`key-${entry.key}`}
                        className="!w-2 !h-2 !bg-sky-600 dark:!bg-sky-400 !border !border-white dark:!border-[#111827] !-right-1"
                      />
                    )}
                  </div>
                );
              })
            )}
          </>
        )}

        {/* Class Instance: tree-indented attribute rows */}
        {displayAttrs && (
          <>
            {obj.attributes && obj.attributes.length === 0 ? (
              <div className="px-1.5 py-0.5 text-slate-400 dark:text-slate-500">No properties</div>
            ) : (
              displayAttrs.map((attr, idx) => {
                const updated = mutationInfo?.updatedKeys.get(attr.name);
                const isAdded = mutationInfo?.addedKeys.has(attr.name);
                const branchChar = idx === displayAttrs.length - 1 ? '└─' : '├─';
                return (
                  <div
                    key={attr.name}
                    className={`relative px-2 py-0.5 rounded flex items-center justify-between gap-2 ${
                      isAdded
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70'
                        : updated
                        ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70'
                        : 'bg-slate-50/70 dark:bg-[#161E2E]'
                    }`}
                  >
                    <span className="font-mono-code text-[11px] text-slate-600 dark:text-slate-300 truncate">
                      <span className="text-slate-300 dark:text-slate-600 mr-1">{branchChar}</span>
                      {attr.name}
                    </span>
                    {attr.value.kind === 'ref' ? (
                      <span className="font-mono-code text-[11px] text-sky-700 dark:text-sky-400 shrink-0">
                        {formatRuntimeValue(attr.value, allObjects)}
                      </span>
                    ) : updated ? (
                      <span className="font-mono-code text-[11px] text-amber-900 dark:text-amber-300 flex items-center gap-1 shrink-0">
                        <span className="text-slate-400 dark:text-slate-500 line-through">
                          {updated.before}
                        </span>
                        <ArrowRight className="w-2.5 h-2.5 text-amber-600 dark:text-amber-400" />
                        <span className="font-semibold">{updated.after}</span>
                      </span>
                    ) : (
                      <span
                        className={`font-mono-code truncate max-w-[120px] ${
                          isAdded
                            ? 'font-semibold text-emerald-800 dark:text-emerald-300'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {isAdded ? `+${attr.value.repr}` : attr.value.repr}
                      </span>
                    )}
                    {attr.value.kind === 'ref' && (
                      <Handle
                        type="source"
                        position={Position.Right}
                        id={`attr-${attr.name}`}
                        className="!w-2 !h-2 !bg-sky-600 dark:!bg-sky-400 !border !border-white dark:!border-[#111827] !-right-1"
                      />
                    )}
                  </div>
                );
              })
            )}
          </>
        )}

        {/* Removed element / pop indicator */}
        {mutationInfo && mutationInfo.removedItems.length > 0 && (
          <div className="pt-0.5 space-y-0.5">
            {mutationInfo.removedItems.slice(0, 2).map((item, idx) => (
              <div
                key={`${item}-${idx}`}
                className="px-2 py-0.5 rounded bg-rose-50 dark:bg-rose-950/45 border border-rose-200 dark:border-rose-800/70 font-mono-code text-[11px] text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2"
              >
                <span className="truncate">-{item}</span>
                <span className="text-[10px] text-rose-500 dark:text-rose-400 shrink-0">
                  removed
                </span>
              </div>
            ))}
          </div>
        )}

        {isLarge && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleExpand(obj.id);
            }}
            className="w-full text-center py-1 text-[11px] font-medium text-sky-700 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/50 rounded transition-colors"
          >
            {shouldCollapse
              ? `Expand (${totalItems} shown)`
              : obj.truncated
              ? `Collapse (showing ${totalItems} of ${obj.length})`
              : 'Collapse'}
          </button>
        )}
      </div>
    </motion.div>
  );
};

const nodeTypes = {
  frameNode: FrameNode,
  objectNode: ObjectNode,
};

interface ObjectGraphProps {
  executionId: string | null;
  step: TraceStep | null;
  theme?: ThemeMode;
  selectedObjectId: string | null;
  selectedFrameId: string | null;
  showVariables?: boolean;
  showObjectLabels?: boolean;
  pinnedVars?: string[];
  fitTrigger?: number;
  resetGraphTrigger?: number;
  focusObjectTrigger?: { objectId: string; seq: number } | null;
  onSelectObject: (objectId: string | null) => void;
  onSelectFrame: (frameId: string) => void;
  onTogglePin?: (varName: string) => void;
  onHoverVariable?: (varName: string | null) => void;
  onHoverObject?: (objectId: string | null) => void;
}

export const ObjectGraph: React.FC<ObjectGraphProps> = ({
  executionId,
  step,
  theme = 'light',
  selectedObjectId,
  selectedFrameId,
  showVariables = true,
  showObjectLabels = true,
  pinnedVars = [],
  fitTrigger = 0,
  resetGraphTrigger = 0,
  focusObjectTrigger = null,
  onSelectObject,
  onSelectFrame,
  onTogglePin,
  onHoverVariable,
  onHoverObject,
}) => {
  const [expandedObjects, setExpandedObjects] = useState<Set<string>>(new Set());
  const [highlightedVar, setHighlightedVar] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [localHoveredObjectId, setLocalHoveredObjectId] = useState<string | null>(null);
  const rfInstanceRef = useRef<ReactFlowInstance | null>(null);

  const posCacheRef = useRef<{
    execId: string | null;
    resetToken: number;
    positions: Map<string, { x: number; y: number }>;
    nextYByCol: Map<number, number>;
  }>({
    execId: null,
    resetToken: 0,
    positions: new Map(),
    nextYByCol: new Map(),
  });

  if (
    posCacheRef.current.execId !== executionId ||
    posCacheRef.current.resetToken !== resetGraphTrigger
  ) {
    posCacheRef.current = {
      execId: executionId,
      resetToken: resetGraphTrigger,
      positions: new Map(),
      nextYByCol: new Map(),
    };
  }

  useEffect(() => {
    setExpandedObjects(new Set());
    setHighlightedVar(null);
    setSelectedEdgeId(null);
    setLocalHoveredObjectId(null);
  }, [executionId]);

  const handleToggleExpand = (objectId: string) => {
    setExpandedObjects((prev) => {
      const next = new Set(prev);
      if (next.has(objectId)) next.delete(objectId);
      else next.add(objectId);
      return next;
    });
  };

  const handleSelectVar = (frameId: string, varName: string, val: RuntimeValue) => {
    const key = `${frameId}:${varName}`;
    setHighlightedVar((prev) => (prev === key ? null : key));
    setSelectedEdgeId(null);
    if (val.kind === 'ref') {
      onSelectObject(val.objectId);
    }
  };

  const handleHoverObj = (oid: string | null) => {
    setLocalHoveredObjectId(oid);
    onHoverObject?.(oid);
  };

  const { nodes, edges } = useMemo(() => {
    if (!step) return { nodes: [] as Node[], edges: [] as Edge[] };

    const isDark = theme === 'dark';
    const activeEdgeColor = isDark ? '#38BDF8' : '#0284c7';
    const mutatedEdgeColor = isDark ? '#F59E0B' : '#d97706';
    const defaultMarkerColor = isDark ? '#94A3B8' : '#64748b';
    const defaultStrokeColor = isDark ? '#64748B' : '#94a3b8';

    const cache = posCacheRef.current;
    const resultNodes: Node[] = [];
    const resultEdges: Edge[] = [];

    const changedVarsByFrame = new Map<string, Set<string>>();
    const mutatedObjects = new Set<string>();
    const createdObjects = new Set<string>();
    const mutationsByObject = new Map<string, ObjectMutationInfo>();
    const assignedRefKeys = new Set<string>();

    for (const d of step.diffs) {
      if (
        (d.kind === 'VariableCreated' ||
          d.kind === 'VariableUpdated' ||
          d.kind === 'ReferenceAssigned') &&
        d.frameId &&
        d.variable
      ) {
        if (!changedVarsByFrame.has(d.frameId)) changedVarsByFrame.set(d.frameId, new Set());
        changedVarsByFrame.get(d.frameId)!.add(d.variable);
        if (d.after?.kind === 'ref') {
          assignedRefKeys.add(`${d.frameId}:${d.variable}`);
        }
      }
      if (
        (d.kind === 'CollectionElementAdded' ||
          d.kind === 'CollectionElementRemoved' ||
          d.kind === 'CollectionElementUpdated' ||
          d.kind === 'ObjectMutated') &&
        d.objectId
      ) {
        mutatedObjects.add(d.objectId);
        if (!mutationsByObject.has(d.objectId)) {
          mutationsByObject.set(d.objectId, {
            addedKeys: new Set(),
            updatedKeys: new Map(),
            removedItems: [],
          });
        }
        const info = mutationsByObject.get(d.objectId)!;
        const key = d.index !== undefined ? `[${d.index}]` : d.key ?? '';
        if (d.kind === 'CollectionElementAdded' && key) {
          info.addedKeys.add(key);
        } else if (d.kind === 'CollectionElementRemoved') {
          const beforeStr = d.before ? formatRuntimeValue(d.before, step.objects) : 'item';
          if (d.index !== undefined) {
            info.removedItems.push(`[${d.index}] ${beforeStr}`);
          } else if (d.key) {
            info.removedItems.push(`${d.key}: ${beforeStr}`);
          } else {
            info.removedItems.push(beforeStr);
          }
        } else if (
          (d.kind === 'CollectionElementUpdated' || d.kind === 'ObjectMutated') &&
          key &&
          d.after
        ) {
          info.updatedKeys.set(key, {
            before: d.before ? formatRuntimeValue(d.before, step.objects) : 'unset',
            after: formatRuntimeValue(d.after, step.objects),
          });
        }
      }
      if (d.kind === 'ObjectCreated' && d.objectId) {
        createdObjects.add(d.objectId);
      }
    }

    let frameY = 24;
    const frameX = 28;
    for (const frame of step.frames) {
      const varCount = showVariables ? Math.max(1, Object.keys(frame.variables).length) : 0;
      const estHeight = 46 + varCount * 28;
      const nodeId = `frame:${frame.frameId}`;

      resultNodes.push({
        id: nodeId,
        type: 'frameNode',
        position: { x: frameX, y: frameY },
        draggable: true,
        data: {
          frame,
          isActive: frame.frameId === step.activeFrameId,
          isSelectedFrame: frame.frameId === selectedFrameId,
          showVariables,
          showObjectLabels,
          changedVars: changedVarsByFrame.get(frame.frameId) ?? new Set<string>(),
          highlightedVar,
          hoveredObjectId: localHoveredObjectId,
          pinnedVars,
          objects: step.objects,
          onSelectFrame,
          onSelectVar: handleSelectVar,
          onHoverVariable,
          onTogglePin,
        } satisfies FrameNodeData,
      });

      frameY += estHeight + 22;

      if (showVariables) {
        for (const [varName, val] of Object.entries(frame.variables)) {
          if (val.kind !== 'ref') continue;
          const targetObj = step.objects[val.objectId];
          if (!targetObj) continue;

          const edgeId = `e:${frame.frameId}:${varName}->${val.objectId}`;
          const isVarHighlighted = highlightedVar === `${frame.frameId}:${varName}`;
          const isObjHighlighted =
            selectedObjectId === val.objectId || localHoveredObjectId === val.objectId;
          const isEdgeSelected = selectedEdgeId === edgeId;
          const isNewRef = assignedRefKeys.has(`${frame.frameId}:${varName}`);
          const isTargetMutated = mutatedObjects.has(val.objectId);
          const activeEdge = isVarHighlighted || isObjHighlighted || isEdgeSelected || isNewRef;

          resultEdges.push({
            id: edgeId,
            source: nodeId,
            sourceHandle: `var-${varName}`,
            target: `obj:${val.objectId}`,
            targetHandle: 'target',
            type: 'smoothstep',
            animated: isTargetMutated || isNewRef,
            label: isEdgeSelected ? `${varName} → ${targetObj.label}` : undefined,
            labelStyle: {
              fontSize: 11,
              fill: theme === 'dark' ? '#38BDF8' : '#0369A1',
              fontFamily: 'JetBrains Mono, monospace',
            },
            markerEnd: {
              type: MarkerType.ArrowClosed,
              width: 14,
              height: 14,
              color: activeEdge
                ? activeEdgeColor
                : isTargetMutated
                ? mutatedEdgeColor
                : defaultMarkerColor,
            },
            style: {
              stroke: activeEdge
                ? activeEdgeColor
                : isTargetMutated
                ? mutatedEdgeColor
                : defaultStrokeColor,
              strokeWidth: activeEdge ? 2.2 : isTargetMutated ? 2 : 1.5,
            },
          });
        }
      }
    }

    // BFS depth for object columns
    const depthMap = new Map<string, number>();
    const queue: Array<{ oid: string; depth: number }> = [];
    for (const frame of step.frames) {
      for (const val of Object.values(frame.variables)) {
        if (val.kind === 'ref' && step.objects[val.objectId]) {
          if (!depthMap.has(val.objectId)) {
            depthMap.set(val.objectId, 1);
            queue.push({ oid: val.objectId, depth: 1 });
          }
        }
      }
    }

    while (queue.length > 0) {
      const { oid, depth } = queue.shift()!;
      const obj = step.objects[oid];
      if (!obj) continue;
      const children: RuntimeValue[] = [];
      if (obj.elements) children.push(...obj.elements.map((e) => e.value));
      if (obj.entries) children.push(...obj.entries.map((e) => e.value));
      if (obj.attributes) children.push(...obj.attributes.map((a) => a.value));

      for (const cv of children) {
        if (cv.kind === 'ref' && step.objects[cv.objectId] && !depthMap.has(cv.objectId)) {
          depthMap.set(cv.objectId, depth + 1);
          queue.push({ oid: cv.objectId, depth: depth + 1 });
        }
      }
    }

    const visibleObjectIds = Object.keys(step.objects).filter((oid) => {
      const obj = step.objects[oid];
      if (obj.kind !== 'function') return true;
      const fnName = obj.label.replace(/^Function \((.+)\)$/, '$1');
      let refCount = 0;
      let nonMatchingRef = false;
      for (const frame of step.frames) {
        for (const [vn, v] of Object.entries(frame.variables)) {
          if (v.kind === 'ref' && v.objectId === oid) {
            refCount++;
            if (vn !== fnName) nonMatchingRef = true;
          }
        }
      }
      return nonMatchingRef || refCount > 1;
    });

    for (const oid of visibleObjectIds) {
      const obj = step.objects[oid];
      const col = depthMap.get(oid) ?? 1;
      const nodeId = `obj:${oid}`;

      let pos = cache.positions.get(oid);
      if (!pos) {
        const colX = 28 + col * 290;
        const nextY = cache.nextYByCol.get(col) ?? 24;
        pos = { x: colX, y: nextY };
        cache.positions.set(oid, pos);
        const itemCount = Math.min(
          6,
          obj.elements?.length ?? obj.entries?.length ?? obj.attributes?.length ?? 1
        );
        const estH = 60 + Math.max(1, itemCount) * 24;
        cache.nextYByCol.set(col, nextY + estH + 24);
      }

      resultNodes.push({
        id: nodeId,
        type: 'objectNode',
        position: pos,
        draggable: true,
        data: {
          obj,
          allObjects: step.objects,
          showObjectLabels,
          isMutated: mutatedObjects.has(oid),
          isCreated: createdObjects.has(oid),
          isSelected: selectedObjectId === oid,
          isHovered: localHoveredObjectId === oid,
          isExpanded: expandedObjects.has(oid),
          mutationInfo: mutationsByObject.get(oid),
          onToggleExpand: handleToggleExpand,
          onSelectObject: (id) => {
            setSelectedEdgeId(null);
            onSelectObject(selectedObjectId === id ? null : id);
          },
          onHoverObject: handleHoverObj,
        } satisfies ObjectNodeData,
      });

      const addChildEdge = (handleId: string, childVal: RuntimeValue) => {
        if (childVal.kind !== 'ref' || !visibleObjectIds.includes(childVal.objectId)) return;
        const edgeId = `e:${oid}:${handleId}->${childVal.objectId}`;
        const isHighlighted =
          selectedObjectId === oid ||
          selectedObjectId === childVal.objectId ||
          localHoveredObjectId === oid ||
          localHoveredObjectId === childVal.objectId ||
          selectedEdgeId === edgeId;
        const isChildMutated = mutatedObjects.has(childVal.objectId);
        resultEdges.push({
          id: edgeId,
          source: nodeId,
          sourceHandle: handleId,
          target: `obj:${childVal.objectId}`,
          targetHandle: 'target',
          type: 'smoothstep',
          animated: isChildMutated,
          markerEnd: {
            type: MarkerType.ArrowClosed,
            width: 14,
            height: 14,
            color: isHighlighted
              ? activeEdgeColor
              : isChildMutated
              ? mutatedEdgeColor
              : defaultMarkerColor,
          },
          style: {
            stroke: isHighlighted
              ? activeEdgeColor
              : isChildMutated
              ? mutatedEdgeColor
              : defaultStrokeColor,
            strokeWidth: isHighlighted ? 2.2 : isChildMutated ? 2 : 1.5,
          },
        });
      };

      if (obj.elements) {
        for (const el of obj.elements) addChildEdge(`el-${el.index}`, el.value);
      }
      if (obj.entries) {
        for (const entry of obj.entries) addChildEdge(`key-${entry.key}`, entry.value);
      }
      if (obj.attributes) {
        for (const attr of obj.attributes) addChildEdge(`attr-${attr.name}`, attr.value);
      }
    }

    const visibleNodeIds = new Set(resultNodes.map((n) => n.id));
    const filteredEdges = resultEdges.filter(
      (e) => visibleNodeIds.has(e.source) && visibleNodeIds.has(e.target)
    );

    return { nodes: resultNodes, edges: filteredEdges };
  }, [
    step,
    theme,
    selectedObjectId,
    selectedFrameId,
    expandedObjects,
    highlightedVar,
    localHoveredObjectId,
    selectedEdgeId,
    showVariables,
    showObjectLabels,
    pinnedVars,
    resetGraphTrigger,
  ]);

  useEffect(() => {
    if (rfInstanceRef.current && (executionId || fitTrigger > 0 || resetGraphTrigger > 0)) {
      const t = setTimeout(() => {
        rfInstanceRef.current?.fitView({ padding: 0.18, maxZoom: 1.05, duration: 180 });
      }, 50);
      return () => clearTimeout(t);
    }
  }, [executionId, fitTrigger, resetGraphTrigger]);

  useEffect(() => {
    if (!focusObjectTrigger || !rfInstanceRef.current) return;
    const nodeId = `obj:${focusObjectTrigger.objectId}`;
    rfInstanceRef.current.fitView({
      nodes: [{ id: nodeId }],
      duration: 220,
      padding: 0.45,
      maxZoom: 1.15,
    });
  }, [focusObjectTrigger]);

  if (!step) {
    return (
      <div className="h-full flex items-center justify-center bg-[#F8FAFC] dark:bg-[#090D16] text-center px-6">
        <div className="max-w-sm space-y-1">
          <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
            No runtime objects yet
          </div>
          <p className="text-xs text-slate-400 dark:text-slate-500">
            Run your code to inspect objects and references.
          </p>
        </div>
      </div>
    );
  }

  const objectNodeCount = nodes.filter((n) => n.type === 'objectNode').length;
  if (objectNodeCount === 0 && !showVariables) {
    return (
      <div className="h-full flex items-center justify-center bg-[#F8FAFC] dark:bg-[#090D16] text-center px-6">
        <div className="text-xs text-slate-500 dark:text-slate-400">
          No runtime objects to visualize
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full bg-[#F8FAFC] dark:bg-[#090D16]">
      <ReactFlow
        className={theme === 'dark' ? 'dark' : 'light'}
        style={{ backgroundColor: theme === 'dark' ? '#090D16' : '#F8FAFC' }}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onInit={(inst) => {
          rfInstanceRef.current = inst;
        }}
        onEdgeClick={(_ev, edge) => {
          setSelectedEdgeId((prev) => (prev === edge.id ? null : edge.id));
          if (edge.target.startsWith('obj:')) {
            onSelectObject(edge.target.slice(4));
          }
        }}
        onEdgeMouseEnter={(_ev, edge) => {
          if (edge.target.startsWith('obj:')) {
            handleHoverObj(edge.target.slice(4));
          }
          if (edge.sourceHandle?.startsWith('var-')) {
            onHoverVariable?.(edge.sourceHandle.slice(4));
          }
        }}
        onEdgeMouseLeave={() => {
          handleHoverObj(null);
          onHoverVariable?.(null);
        }}
        fitView
        fitViewOptions={{ padding: 0.18, maxZoom: 1.05 }}
        minZoom={0.35}
        maxZoom={1.75}
        proOptions={{ hideAttribution: true }}
        onPaneClick={() => {
          setHighlightedVar(null);
          setSelectedEdgeId(null);
          onSelectObject(null);
        }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          bgColor={theme === 'dark' ? '#090D16' : '#F8FAFC'}
          gap={20}
          size={1}
          color={theme === 'dark' ? '#1E293B' : '#CBD5E1'}
        />
        <Controls
          showInteractive={false}
          className="!bg-white dark:!bg-[#131A26] !border !border-slate-200 dark:!border-slate-700 !shadow-none !rounded-lg"
        />
      </ReactFlow>

      <ActionTooltip label="Fit graph to view">
        <button
          type="button"
          onClick={() =>
            rfInstanceRef.current?.fitView({ padding: 0.18, maxZoom: 1.05, duration: 180 })
          }
          aria-label="Fit graph to view"
          className="absolute top-3 right-3 z-10 inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-[#1A2233] transition-colors"
        >
          <Maximize2 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
          <span>Fit View</span>
        </button>
      </ActionTooltip>
    </div>
  );
};
