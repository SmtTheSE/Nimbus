import React, { useEffect, useState } from 'react';
import type { NimbusSettings } from '../../types';
import { DEFAULT_SELECTION_SHORTCUT } from '../../../shared/desktop-context.ts';
import { SelectMenu, SettingRow, Switch, groupClass, type SelectMenuOption } from './ui';

const keyLabel = (accel: string, isMac: boolean) =>
  accel
    .replace('CommandOrControl', isMac ? '⌘' : 'Ctrl')
    .replace('Shift', isMac ? '⇧' : 'Shift')
    .replace('Alt', isMac ? '⌥' : 'Alt')
    .split('+')
    .join(isMac ? '' : '+');

const SHORTCUTS = [DEFAULT_SELECTION_SHORTCUT, 'CommandOrControl+Shift+Y', 'CommandOrControl+Shift+U'];

/** Settings for what Nimbus does on your desktop: the selection hotkey, ⌘I context and the away card. */
export function DesktopRows({ settings, isMac, save }: { settings: NimbusSettings; isMac: boolean; save: (patch: Partial<NimbusSettings>) => Promise<void> }) {
  const [hudContext, setHudContext] = useState(settings.hudContext !== false);
  const [awayRecap, setAwayRecap] = useState(settings.awayRecap !== false);
  const [shortcut, setShortcut] = useState<string>(settings.selectionShortcut ?? DEFAULT_SELECTION_SHORTCUT);
  const [taken, setTaken] = useState(false);

  useEffect(() => {
    setHudContext(settings.hudContext !== false);
    setAwayRecap(settings.awayRecap !== false);
    setShortcut(settings.selectionShortcut ?? DEFAULT_SELECTION_SHORTCUT);
  }, [settings.hudContext, settings.awayRecap, settings.selectionShortcut]);

  const options: SelectMenuOption[] = [
    ...SHORTCUTS.map((a) => ({ value: a, label: keyLabel(a, isMac) })),
    { value: 'off', label: 'Off' },
  ];
  const summon = isMac ? '⌘I' : 'Ctrl+I';

  return (
    <div className="space-y-2">
      <h3 className="px-1 pt-3 text-[11px] font-medium uppercase tracking-wider text-fg-faint">On your desktop</h3>
      <div className={groupClass}>
        <SettingRow
          label="Ask about highlighted text"
          hint={
            taken
              ? 'Another app already uses that shortcut. Pick a different one.'
              : `Highlight text in any app and press this. ${summon}'s bar opens with the text and quick actions, and the answer can be pasted back.`
          }
        >
          <SelectMenu
            label="Selection shortcut"
            value={shortcut || 'off'}
            options={options}
            onChange={(next) => {
              const value = next === 'off' ? '' : next;
              setShortcut(value);
              void window.nimbus?.updateHotkeys({ selectionShortcut: value }).then((st) => {
                setTaken(Boolean(value) && st?.selectionShortcut?.registered === false);
              });
            }}
          />
        </SettingRow>
        <SettingRow
          label={`${summon} sees what you see`}
          hint={`${summon} shows the app, window and page you were in as chips you can remove before sending.`}
        >
          <Switch
            checked={hudContext}
            label={`${summon} sees what you see`}
            onChange={(next) => {
              setHudContext(next);
              void save({ hudContext: next });
            }}
          />
        </SettingRow>
        <SettingRow
          label="While you were away"
          hint="When you come back after 30 minutes or more, one card shows what your bots did and what needs you. Made on this computer, no tokens."
        >
          <Switch
            checked={awayRecap}
            label="While you were away"
            onChange={(next) => {
              setAwayRecap(next);
              void save({ awayRecap: next });
            }}
          />
        </SettingRow>
      </div>
    </div>
  );
}
