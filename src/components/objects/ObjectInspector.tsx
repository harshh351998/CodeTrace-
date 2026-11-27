import React, { useMemo, useState } from 'react';
import { Crosshair, Search, X } from 'lucide-react';
import { HeapObject, StackFrame } from '../../trace/models/trace';
import { formatRuntimeValue, getReferencingVariables } from '../../trace/diff/stateDiff';
import { DataStructurePreview } from './DataStructurePreview';

interface ObjectInspectorProps {
  object: HeapObject | null;
  allObjects: Record<string, HeapObject>;
  frames: StackFrame[];
  onSelectObject: (objectId: string) => void;
  onFocusObject?: (objectId: string) => void;
  onClose: () => void;
}

export const ObjectInspector: React.FC<ObjectInspectorProps> = ({
  object,
  allObjects,
  frames,
  onSelectObject,
  onFocusObject,
  onClose,
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  const referencedBy = useMemo(() => {
    if (!object) return [];
    return getReferencingVariables(object.id, frames, allObjects);
  }, [object, frames, allObjects]);

  const filteredElements = useMemo(() => {
    if (!object?.elements) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return object.elements;
    return object.elements.filter((el) => {
      const valText = formatRuntimeValue(el.value, allObjects).toLowerCase();
      return String(el.index).includes(q) || valText.includes(q);
    });
  }, [object, searchQuery, allObjects]);

  const filteredEntries = useMemo(() => {
    if (!object?.entries) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return object.entries;
    return object.entries.filter((entry) => {
      const valText = formatRuntimeValue(entry.value, allObjects).toLowerCase();
      return entry.key.toLowerCase().includes(q) || valText.includes(q);
    });
  }, [object, searchQuery, allObjects]);

  if (!object) return null;

  const isLarge =
    (object.length ?? 0) > 8 ||
    (object.elements?.length ?? 0) > 8 ||
    (object.entries?.length ?? 0) > 8;

  return (
    <aside
      aria-label="Object Inspector"
      className="absolute inset-y-0 right-0 z-20 sm:static w-64 max-w-full shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F141F] flex flex-col h-full overflow-hidden shadow-md sm:shadow-none"
    >
      <div className="h-9 px-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
            {object.label}
          </span>
          {object.unreferenced && (
            <span className="text-[10px] text-slate-400 dark:text-slate-500">· Unreferenced</span>
          )}
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          {onFocusObject && (
            <button
              type="button"
              onClick={() => onFocusObject(object.id)}
              title="Focus object in graph"
              aria-label="Focus object in graph"
              className="p-1 text-slate-400 dark:text-slate-500 hover:text-sky-700 dark:hover:text-sky-400 rounded transition-colors"
            >
              <Crosshair className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="p-1 text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 rounded transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="p-3.5 space-y-3.5 overflow-y-auto text-xs">
        <div className="grid grid-cols-2 gap-x-3 gap-y-2">
          <div>
            <div className="text-slate-400 dark:text-slate-500 mb-0.5">Type</div>
            <div className="font-mono-code font-medium text-slate-900 dark:text-slate-100">
              {object.typeName}
            </div>
          </div>
          {object.length !== null && (
            <div>
              <div className="text-slate-400 dark:text-slate-500 mb-0.5">Length</div>
              <div className="font-mono-code font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                {object.length.toLocaleString()}
              </div>
            </div>
          )}
          {object.createdAtStep !== undefined && (
            <div>
              <div className="text-slate-400 dark:text-slate-500 mb-0.5">Created at</div>
              <div className="font-mono-code text-slate-800 dark:text-slate-200 tabular-nums">
                Step {object.createdAtStep}
              </div>
            </div>
          )}
          {object.lastChangedStep !== undefined && (
            <div>
              <div className="text-slate-400 dark:text-slate-500 mb-0.5">Last changed</div>
              <div className="font-mono-code text-slate-800 dark:text-slate-200 tabular-nums">
                Step {object.lastChangedStep}
              </div>
            </div>
          )}
        </div>

        <DataStructurePreview object={object} allObjects={allObjects} />

        {isLarge && (
          <div className="relative">
            <Search className="w-3 h-3 text-slate-400 dark:text-slate-500 absolute left-2.5 top-2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search index or value..."
              className="w-full pl-7 pr-2.5 py-1 text-xs text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded bg-slate-50 dark:bg-[#131A26] focus:bg-white dark:focus:bg-[#0D1117] focus:outline-none focus:border-sky-500 placeholder:text-slate-400 dark:placeholder:text-slate-500"
            />
          </div>
        )}

        {/* Elements for list, tuple, set */}
        {object.elements && (
          <div>
            <div className="text-slate-400 dark:text-slate-500 mb-1.5">Values</div>
            {filteredElements.length === 0 ? (
              <div className="text-slate-400 dark:text-slate-500 italic">
                {searchQuery ? 'No matching items' : 'Empty'}
              </div>
            ) : (
              <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                {filteredElements.map((el) => (
                  <div
                    key={el.index}
                    className="flex items-center justify-between py-0.5 border-b border-slate-100 dark:border-slate-800 last:border-b-0"
                  >
                    <span className="font-mono-code text-slate-400 dark:text-slate-500">[{el.index}]</span>
                    {el.value.kind === 'ref'
                      ? (() => {
                          const targetId = el.value.objectId;
                          return (
                            <button
                              type="button"
                              onClick={() => onSelectObject(targetId)}
                              className="font-mono-code text-sky-700 dark:text-sky-400 hover:underline"
                            >
                              {formatRuntimeValue(el.value, allObjects)}
                            </button>
                          );
                        })()
                      : (
                        <span className="font-mono-code text-slate-900 dark:text-slate-100">
                          {el.value.repr}
                        </span>
                      )}
                  </div>
                ))}
                {object.truncated && !searchQuery && (
                  <div className="pt-1 text-[11px] text-slate-400 dark:text-slate-500">
                    {object.omittedCount} middle elements omitted
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Key/value entries for dict */}
        {object.entries && (
          <div>
            <div className="text-slate-400 dark:text-slate-500 mb-1.5">Entries</div>
            {filteredEntries.length === 0 ? (
              <div className="text-slate-400 dark:text-slate-500 italic">
                {searchQuery ? 'No matching entries' : 'Empty'}
              </div>
            ) : (
              <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                {filteredEntries.map((entry) => (
                  <div
                    key={entry.key}
                    className="flex items-center justify-between gap-2 py-0.5 border-b border-slate-100 dark:border-slate-800 last:border-b-0"
                  >
                    <span className="font-mono-code text-slate-600 dark:text-slate-300 truncate">
                      {entry.key}
                    </span>
                    {entry.value.kind === 'ref'
                      ? (() => {
                          const targetId = entry.value.objectId;
                          return (
                            <button
                              type="button"
                              onClick={() => onSelectObject(targetId)}
                              className="font-mono-code text-sky-700 dark:text-sky-400 hover:underline shrink-0"
                            >
                              {formatRuntimeValue(entry.value, allObjects)}
                            </button>
                          );
                        })()
                      : (
                        <span className="font-mono-code text-slate-900 dark:text-slate-100 shrink-0">
                          {entry.value.repr}
                        </span>
                      )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Attributes for custom class instances */}
        {object.attributes && (
          <div>
            <div className="text-slate-400 dark:text-slate-500 mb-1.5">Properties</div>
            {object.attributes.length === 0 ? (
              <div className="text-slate-400 dark:text-slate-500 italic">No attributes</div>
            ) : (
              <div className="space-y-1">
                {object.attributes.map((attr) => (
                  <div
                    key={attr.name}
                    className="flex items-center justify-between gap-2 py-0.5 border-b border-slate-100 dark:border-slate-800 last:border-b-0"
                  >
                    <span className="font-mono-code text-slate-600 dark:text-slate-300">
                      {attr.name}
                    </span>
                    {attr.value.kind === 'ref'
                      ? (() => {
                          const targetId = attr.value.objectId;
                          return (
                            <button
                              type="button"
                              onClick={() => onSelectObject(targetId)}
                              className="font-mono-code text-sky-700 dark:text-sky-400 hover:underline"
                            >
                              {formatRuntimeValue(attr.value, allObjects)}
                            </button>
                          );
                        })()
                      : (
                        <span className="font-mono-code text-slate-900 dark:text-slate-100">
                          {attr.value.repr}
                        </span>
                      )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div>
          <div className="text-slate-400 dark:text-slate-500 mb-1">Referenced by</div>
          {referencedBy.length === 0 ? (
            <div className="text-slate-400 dark:text-slate-500">Unreferenced</div>
          ) : (
            <div className="space-y-0.5">
              {referencedBy.map((refName) => (
                <div key={refName} className="font-mono-code text-slate-800 dark:text-slate-200">
                  {refName}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
