import React, { useEffect, useState } from 'react';
import type { NimbusSettings } from '../../types';
import { DEFAULT_SELECTION_SHORTCUT } from '../../../shared/desktop-context.ts';
import { DEFAULT_SHOW_ME_SHORTCUT, SHOW_ME_SHORTCUTS } from '../../../shared/show-me.ts';
import { DEFAULT_POINT_SHORTCUT, POINT_SHORTCUTS } from '../../../shared/point.ts';
import { GroupTitle, SelectMenu, SettingRow, Switch, groupClass, type SelectMenuOption } from './ui';

const keyLabel = (accel: string, isMac: boolean) =>
  accel
    .replace('CommandOrControl', isMac ? '⌘' : 'Ctrl')
    .replace('Control', isMac ? '⌃' : 'Ctrl')
    .replace('Shift', isMac ? '⇧' : 'Shift')
    .replace('Alt', isMac ? '⌥' : 'Alt')
    .split('+')
    .join(isMac ? '' : '+');

const SHORTCUTS = [DEFAULT_SELECTION_SHORTCUT, 'CommandOrControl+Shift+Y', 'CommandOrControl+Shift+U'];

/** Settings for what Nimbus does on your desktop: the selection hotkey, ⌘I context and the away card. */
export function DesktopRows({ settings, isMac, save }: { settings: NimbusSettings; isMac: boolean; save: (patch: Partial<NimbusSettings>) => Promise<void> }) {
  const [hudContext, setHudContext] = useState(settings.hudContext !== false);
  const [atLogin, setAtLogin] = useState(Boolean(settings.launchAtLogin));
  const [awayRecap, setAwayRecap] = useState(settings.awayRecap !== false);
  const [shortcut, setShortcut] = useState<string>(settings.selectionShortcut ?? DEFAULT_SELECTION_SHORTCUT);
  const [taken, setTaken] = useState(false);
  const [showMeKey, setShowMeKey] = useState<string>(settings.showMeShortcut ?? DEFAULT_SHOW_ME_SHORTCUT);
  const [showMeTaken, setShowMeTaken] = useState(false);
  const [pointKey, setPointKey] = useState<string>(settings.pointShortcut ?? DEFAULT_POINT_SHORTCUT);
  const [pointTaken, setPointTaken] = useState(false);

  useEffect(() => {
    setAtLogin(Boolean(settings.launchAtLogin));
    setHudContext(settings.hudContext !== false);
    setAwayRecap(settings.awayRecap !== false);
    setShortcut(settings.selectionShortcut ?? DEFAULT_SELECTION_SHORTCUT);
    setShowMeKey(settings.showMeShortcut ?? DEFAULT_SHOW_ME_SHORTCUT);
    setPointKey(settings.pointShortcut ?? DEFAULT_POINT_SHORTCUT);
  }, [settings.pointShortcut, settings.launchAtLogin, settings.hudContext, settings.awayRecap, settings.selectionShortcut, settings.showMeShortcut]);

  const options: SelectMenuOption[] = [
    ...SHORTCUTS.map((a) => ({ value: a, label: keyLabel(a, isMac) })),
    { value: 'off', label: 'Off' },
  ];
  const summon = isMac ? '⌘I' : 'Ctrl+I';
  const showMeOptions: SelectMenuOption[] = [...SHOW_ME_SHORTCUTS.map((a) => ({ value: a, label: keyLabel(a, isMac) })), { value: 'off', label: 'Off' }];

  const pointOptions: SelectMenuOption[] = [...POINT_SHORTCUTS.map((a) => ({ value: a, label: keyLabel(a, isMac) })), { value: 'off', label: 'Off' }];

  return (
    <div className="space-y-2">
      <GroupTitle>On your desktop</GroupTitle>
      <div className={groupClass}>
        <SettingRow label="Open when I sign in" hint="So your bots and the floating cloud are ready after a restart.">
          <Switch
            checked={atLogin}
            label="Open when I sign in"
            onChange={(next) => {
              setAtLogin(next);
              void window.nimbus?.setLaunchAtLogin(next).catch(() => setAtLogin(!next));
            }}
          />
        </SettingRow>
        <SettingRow
          label="Ask about highlighted text"
          hint={
            taken
              ? 'Another app already uses that shortcut. Pick a different one.'
              : 'Highlight text in any app, then press this.'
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
          label="Point at the screen"
          hint={pointTaken ? 'Another app already uses that shortcut. Pick a different one.' : 'Click anything, or drag round it, to ask about it.'}
        >
          <SelectMenu
            label="Point at the screen shortcut"
            value={pointKey || 'off'}
            options={pointOptions}
            onChange={(next) => {
              const value = next === 'off' ? '' : next;
              setPointKey(value);
              void window.nimbus?.updateHotkeys({ pointShortcut: value }).then((st) => {
                setPointTaken(Boolean(value) && st?.pointShortcut?.registered === false);
              });
            }}
          />
        </SettingRow>
        <SettingRow
          label="Show me where to click"
          hint={
            showMeTaken
              ? 'Another app already uses that shortcut. Pick a different one.'
              : 'Your bot points at the screen; you click.'
          }
        >
          <SelectMenu
            label="Show me shortcut"
            value={showMeKey || 'off'}
            options={showMeOptions}
            onChange={(next) => {
              const value = next === 'off' ? '' : next;
              setShowMeKey(value);
              void window.nimbus?.updateHotkeys({ showMeShortcut: value }).then((st) => {
                setShowMeTaken(Boolean(value) && st?.showMeShortcut?.registered === false);
              });
            }}
          />
        </SettingRow>
        <SettingRow
          label={`${summon} sees what you see`}
          hint="Shares the app and page you were in. You can remove them before sending."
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
          hint="A short summary of what your bots did."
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
