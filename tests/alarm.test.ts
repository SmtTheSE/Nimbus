import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alarmKindOf, alarmVolume, macAlertArgs, phoneRepeatText, windowsAlarmToastXml } from '../shared/alarm.ts';

test('alarms, timers and wake-ups ring; plain reminders do not', () => {
  assert.equal(alarmKindOf('Alarm'), 'alarm');
  assert.equal(alarmKindOf('Alarm: business meeting'), 'alarm');
  assert.equal(alarmKindOf('Timer: the pasta'), 'timer');
  assert.equal(alarmKindOf('Wake up'), 'wake');
  assert.equal(alarmKindOf('Remind: call your mom'), null);
  assert.equal(alarmKindOf('Alarming news digest'), null);
});

test('a muted or quiet Mac is brought up for the alarm and put back after; a loud one is left alone', () => {
  assert.deepEqual(alarmVolume('output volume:20, input volume:50, alert volume:100, output muted:false'), { set: 70, restore: { volume: 20, muted: false } });
  assert.deepEqual(alarmVolume('output volume:90, input volume:50, alert volume:100, output muted:true'), { set: 70, restore: { volume: 90, muted: true } });
  assert.equal(alarmVolume('output volume:80, input volume:50, alert volume:100, output muted:false'), null);
  assert.equal(alarmVolume('missing value'), null);
});

test('the Mac alert takes its words as arguments, so quotes cannot break out of the script', () => {
  const args = macAlertArgs('Alarm', 'Say "hi" \\ to Zoë');
  assert.deepEqual(args.slice(-2), ['Alarm', 'Say "hi" \\ to Zoë']);
  assert.ok(args.slice(0, -2).every((a) => !a.includes('Zoë')));
  assert.match(args.join(' '), /buttons \{"Snooze 5 min", "Stop"\} default button "Stop" giving up after 60/);
});

test('the Windows toast is an alarm that loops its sound, with the text escaped', () => {
  const x = windowsAlarmToastXml('Alarm', 'Tom & <Jerry> "now"');
  assert.match(x, /^<toast scenario="alarm"/);
  assert.match(x, /Notification\.Looping\.Alarm" loop="true"/);
  assert.match(x, /<text>Tom &amp; &lt;Jerry&gt; &quot;now&quot;<\/text>/);
  assert.match(x, /arguments="snooze".*arguments="dismiss"/);
});

test('Telegram counts its repeats', () => {
  assert.equal(phoneRepeatText('Reminder: Your alarm', 1), 'Reminder: Your alarm (2 of 3)');
});
