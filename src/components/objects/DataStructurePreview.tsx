import React, { useState } from 'react';
import { ArrowDown, ArrowRight } from 'lucide-react';
import { HeapObject } from '../../trace/models/trace';
import { formatRuntimeValue } from '../../trace/diff/stateDiff';

interface DataStructurePreviewProps {
  object: HeapObject;
  allObjects: Record<string, HeapObject>;
}

type ListViewMode = 'list' | 'stack' | 'queue';

function getAttr(obj: HeapObject, names: string[]) {
  if (!obj.attributes) return undefined;
  return obj.attributes.find((a) => names.includes(a.name));
}

function isLinkedListNode(obj: HeapObject): boolean {
  if (obj.kind !== 'instance' || !obj.attributes) return false;
  return Boolean(getAttr(obj, ['next']));
}

function isTreeNode(obj: HeapObject): boolean {
  if (obj.kind !== 'instance' || !obj.attributes) return false;
  return Boolean(getAttr(obj, ['left']) || getAttr(obj, ['right']));
}

function isAdjacencyDict(obj: HeapObject, allObjects: Record<string, HeapObject>): boolean {
  if (obj.kind !== 'dict' || !obj.entries || obj.entries.length === 0) return false;
  return obj.entries.every((e) => {
    if (e.value.kind !== 'ref') return false;
    const target = allObjects[e.value.objectId];
    return target && (target.kind === 'list' || target.kind === 'set');
  });
}

export const DataStructurePreview: React.FC<DataStructurePreviewProps> = ({
  object,
  allObjects,
}) => {
  const [listMode, setListMode] = useState<ListViewMode>('list');

  // 1. Linked List traversal from real runtime object references
  if (isLinkedListNode(object)) {
    const chain: Array<{ id: string; val: string }> = [];
    const seen = new Set<string>();
    let curr: HeapObject | undefined = object;
    let hasCycle = false;

    while (curr && chain.length < 10) {
      if (seen.has(curr.id)) {
        hasCycle = true;
        break;
      }
      seen.add(curr.id);
      const valAttr = getAttr(curr, ['val', 'value', 'data', 'item']) ?? curr.attributes?.[0];
      const valText = valAttr ? formatRuntimeValue(valAttr.value, allObjects) : curr.label;
      chain.push({ id: curr.id, val: valText });

      const nextAttr = getAttr(curr, ['next']);
      if (nextAttr && nextAttr.value.kind === 'ref') {
        curr = allObjects[nextAttr.value.objectId];
      } else {
        curr = undefined;
      }
    }

    return (
      <div className="space-y-1.5">
        <div className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
          Linked List Structure
        </div>
        <div className="p-2 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#131A26] flex flex-wrap items-center gap-1.5">
          {chain.map((node, idx) => (
            <React.Fragment key={node.id}>
              {idx > 0 && <ArrowRight className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" />}
              <span className="px-2 py-0.5 rounded bg-white dark:bg-[#1A2233] border border-slate-200 dark:border-slate-700 font-mono-code text-xs text-slate-900 dark:text-slate-100">
                {node.val}
              </span>
            </React.Fragment>
          ))}
          <ArrowRight className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" />
          <span className="font-mono-code text-[11px] text-slate-400 dark:text-slate-500">
            {hasCycle ? 'cycle' : 'None'}
          </span>
        </div>
      </div>
    );
  }

  // 2. Binary Tree structure from real left/right attributes
  if (isTreeNode(object)) {
    type TreeLevelNode = { id: string; val: string; left?: string; right?: string };
    const levels: TreeLevelNode[][] = [];
    const seen = new Set<string>();
    let queue: HeapObject[] = [object];

    while (queue.length > 0 && levels.length < 4) {
      const nextQ: HeapObject[] = [];
      const row: TreeLevelNode[] = [];
      for (const node of queue) {
        if (seen.has(node.id)) continue;
        seen.add(node.id);
        const valAttr = getAttr(node, ['val', 'value', 'data', 'key']) ?? node.attributes?.[0];
        const leftAttr = getAttr(node, ['left']);
        const rightAttr = getAttr(node, ['right']);
        const leftObj =
          leftAttr?.value.kind === 'ref' ? allObjects[leftAttr.value.objectId] : undefined;
        const rightObj =
          rightAttr?.value.kind === 'ref' ? allObjects[rightAttr.value.objectId] : undefined;
        row.push({
          id: node.id,
          val: valAttr ? formatRuntimeValue(valAttr.value, allObjects) : node.label,
          left: leftObj?.id,
          right: rightObj?.id,
        });
        if (leftObj) nextQ.push(leftObj);
        if (rightObj) nextQ.push(rightObj);
      }
      if (row.length > 0) levels.push(row);
      queue = nextQ;
    }

    return (
      <div className="space-y-1.5">
        <div className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
          Tree Hierarchy
        </div>
        <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#131A26] space-y-2">
          {levels.map((row, rIdx) => (
            <div key={rIdx} className="flex items-center justify-center gap-2 flex-wrap">
              {row.map((n) => (
                <span
                  key={n.id}
                  className="px-2 py-0.5 rounded-full bg-white dark:bg-[#1A2233] border border-slate-300 dark:border-slate-600 font-mono-code text-xs font-medium text-slate-900 dark:text-slate-100"
                >
                  {n.val}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
    );
  }

  // 3. Adjacency Graph from real dict[node -> neighbors]
  if (isAdjacencyDict(object, allObjects) && object.entries) {
    const nodeNames = object.entries.map((e) => e.key.replace(/^['"]|['"]$/g, '')).slice(0, 8);
    const radius = 44;
    const cx = 64;
    const cy = 58;
    const coords = new Map<string, { x: number; y: number }>();
    nodeNames.forEach((name, idx) => {
      const angle = (idx / Math.max(1, nodeNames.length)) * Math.PI * 2 - Math.PI / 2;
      coords.set(name, {
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * radius,
      });
    });

    const edges: Array<{ from: string; to: string }> = [];
    for (const entry of object.entries.slice(0, 8)) {
      const from = entry.key.replace(/^['"]|['"]$/g, '');
      const target = entry.value.kind === 'ref' ? allObjects[entry.value.objectId] : undefined;
      for (const el of target?.elements ?? []) {
        const to =
          el.value.kind === 'primitive'
            ? String(el.value.value ?? el.value.repr).replace(/^['"]|['"]$/g, '')
            : formatRuntimeValue(el.value, allObjects);
        if (coords.has(from) && coords.has(to)) {
          edges.push({ from, to });
        }
      }
    }

    return (
      <div className="space-y-1.5">
        <div className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
          Adjacency Graph
        </div>
        <div className="p-2 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#131A26] flex justify-center">
          <svg width="128" height="116" className="overflow-visible">
            {edges.map((e, i) => {
              const p1 = coords.get(e.from)!;
              const p2 = coords.get(e.to)!;
              return (
                <line
                  key={`${e.from}-${e.to}-${i}`}
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  className="stroke-slate-400 dark:stroke-slate-600"
                  strokeWidth={1.5}
                />
              );
            })}
            {nodeNames.map((name) => {
              const p = coords.get(name)!;
              return (
                <g key={name}>
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={12}
                    className="fill-white dark:fill-[#1A2233] stroke-sky-600 dark:stroke-sky-400"
                    strokeWidth={1.5}
                  />
                  <text
                    x={p.x}
                    y={p.y + 3.5}
                    textAnchor="middle"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                    className="fill-slate-900 dark:fill-slate-100"
                  >
                    {name.slice(0, 3)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    );
  }

  // 4. List view modes: List / Stack / Queue
  if (object.kind === 'list' && object.elements && object.elements.length > 0 && !object.truncated) {
    const previewItems = object.elements.slice(0, 8);
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
            View as
          </span>
          <div className="inline-flex bg-slate-100 dark:bg-[#131A26] rounded p-0.5 text-[10px]">
            {(['list', 'stack', 'queue'] as ListViewMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setListMode(m)}
                className={`px-1.5 py-0.5 rounded capitalize ${
                  listMode === m
                    ? 'bg-white dark:bg-[#1A2233] text-slate-900 dark:text-slate-100 font-medium shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        {listMode === 'stack' && (
          <div className="p-2 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#131A26] flex flex-col items-center gap-1">
            <div className="text-[10px] font-mono-code text-sky-700 dark:text-sky-400 flex items-center gap-1">
              <span>TOP</span>
              <ArrowDown className="w-3 h-3" />
            </div>
            {[...previewItems].reverse().map((el) => (
              <div
                key={el.index}
                className="w-24 text-center py-0.5 rounded bg-white dark:bg-[#1A2233] border border-slate-200 dark:border-slate-700 font-mono-code text-xs text-slate-900 dark:text-slate-100"
              >
                {formatRuntimeValue(el.value, allObjects)}
              </div>
            ))}
          </div>
        )}

        {listMode === 'queue' && (
          <div className="p-2 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#131A26] flex flex-wrap items-center gap-1 text-[10px] font-mono-code">
            <span className="text-sky-700 dark:text-sky-400">FRONT →</span>
            {previewItems.map((el) => (
              <span
                key={el.index}
                className="px-1.5 py-0.5 rounded bg-white dark:bg-[#1A2233] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
              >
                {formatRuntimeValue(el.value, allObjects)}
              </span>
            ))}
            <span className="text-slate-500 dark:text-slate-400">← BACK</span>
          </div>
        )}
      </div>
    );
  }

  return null;
};
