import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatColorVars, chatColors, contrast } from '../src/lib/chatColor.ts';
import { MASCOT_SHAPES } from '../src/mascot/shapes.ts';

const ANY = [...MASCOT_SHAPES.map((s) => s.color), '#1E1D1D', '#FFE432', '#FFFFFF', '#000000', '#8E8E8C', '#8B5A3C', '#0000FF', '#00FF00'];

test('whatever colour a bot has, its chat can be read in light and dark', () => {
  for (const color of ANY) for (const [theme, canvas, bot] of [['light', '#ffffff', '#efefed'], ['dark', '#1e1d1d', '#2a2928']] as const) {
    const c = chatColors(color, theme);
    assert.ok(contrast(c.bubble, c.ink) >= 4.5, `${color} words on the bubble, ${theme}`);
    assert.ok(contrast(c.link, bot) >= 4.5, `${color} links, ${theme}`);
    assert.ok(contrast(c.bubble, canvas) >= 1.29, `${color} bubble on the page, ${theme}`);
  }
});

test('bright colours stay themselves; anything unreadable falls back to blue', () => {
  assert.equal(chatColors('#FFB100', 'light').bubble, '#FFB100');
  assert.equal(chatColors('#4457E8', 'dark').bubble, '#4457E8');
  assert.deepEqual(chatColors('nonsense', 'light'), chatColors('#3186FF', 'light'));
  assert.match(chatColorVars('#FFB100')['--bubble-user-bg'], /^light-dark\(#FFB100, #FFB100\)$/);
});
