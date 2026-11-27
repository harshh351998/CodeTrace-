import React from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';

interface ActionTooltipProps {
  label: string;
  shortcut?: string;
  children: React.ReactElement;
  side?: 'top' | 'bottom' | 'left' | 'right';
}

export const ActionTooltip: React.FC<ActionTooltipProps> = ({
  label,
  shortcut,
  children,
  side = 'bottom',
}) => {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          side={side}
          sideOffset={6}
          className="z-50 px-2.5 py-1.5 text-xs font-medium text-white bg-slate-900 dark:bg-slate-800 dark:border dark:border-slate-700 rounded shadow-sm flex items-center gap-2 select-none"
        >
          <span>{label}</span>
          {shortcut && (
            <kbd className="font-mono-code text-[10px] text-slate-300 border border-slate-700 dark:border-slate-600 px-1 py-0.2 rounded">
              {shortcut}
            </kbd>
          )}
          <Tooltip.Arrow className="fill-slate-900 dark:fill-slate-800" />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
};
