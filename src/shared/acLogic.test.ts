import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AcMode,
  FanSpeed,
  buildGreeCommandPayload,
  clampTemperature,
  computeScheduledShutdown,
  formatCountdownHMS,
  formatDurationHuman,
  parseDurationToSeconds,
  parseGreeStatusValues,
  parseSiriCommand,
} from './acLogic';

test('clampTemperature keeps GS-18XZNA3V/I within 16C..30C', () => {
  assert.equal(clampTemperature(12), 16);
  assert.equal(clampTemperature(23.4), 23);
  assert.equal(clampTemperature(35), 30);
});

test('parseSiriCommand parses all required Siri commands and arbitrary durations', () => {
  assert.deepEqual(parseSiriCommand('Hey Siri, turn on AC.'), { intent: 'turn_on' });
  assert.deepEqual(parseSiriCommand('Hey Siri, turn off AC.'), { intent: 'turn_off' });
  assert.deepEqual(parseSiriCommand('Hey Siri, set AC temperature to 23 degrees.'), {
    intent: 'set_temperature',
    temperature: 23,
  });

  const m55 = parseSiriCommand('Hey Siri, turn on AC for 55 minutes.');
  assert.equal(m55.intent, 'turn_on_for_duration');
  if (m55.intent === 'turn_on_for_duration') {
    assert.equal(m55.durationSeconds, 55 * 60);
  }

  const h5 = parseSiriCommand('Hey Siri, turn on AC for 5 hours.');
  assert.equal(h5.intent, 'turn_on_for_duration');
  if (h5.intent === 'turn_on_for_duration') {
    assert.equal(h5.durationSeconds, 5 * 3600);
  }

  const h6 = parseSiriCommand('Hey Siri, turn on AC for 6 hours.');
  assert.equal(h6.intent, 'turn_on_for_duration');
  if (h6.intent === 'turn_on_for_duration') {
    assert.equal(h6.durationSeconds, 6 * 3600);
  }

  const combo = parseSiriCommand('Turn on AC for 1 hour 30 minutes');
  assert.equal(combo.intent, 'turn_on_for_duration');
  if (combo.intent === 'turn_on_for_duration') {
    assert.equal(combo.durationSeconds, 5400);
  }
});

test('parseDurationToSeconds handles decimal hours and spoken phrases', () => {
  assert.equal(parseDurationToSeconds('2.5 hours'), 9000);
  assert.equal(parseDurationToSeconds('half an hour'), 1800);
  assert.equal(parseDurationToSeconds('42 mins'), 2520);
  assert.equal(parseDurationToSeconds('no duration'), null);
});

test('computeScheduledShutdown calculates exact 1:00 AM + 5 hours = 6:00 AM timestamp', () => {
  const start = Date.UTC(2026, 10, 27, 1, 0, 0);
  const scheduled = computeScheduledShutdown(5 * 3600, start);
  assert.equal(scheduled.createdAt, '2026-11-27T01:00:00.000Z');
  assert.equal(scheduled.scheduledOffAt, '2026-11-27T06:00:00.000Z');
  assert.equal(formatDurationHuman(scheduled.durationSeconds), '5h');
  assert.equal(formatCountdownHMS(5 * 3600 * 1000), '05:00:00');
});

test('buildGreeCommandPayload and parseGreeStatusValues round-trip GREE protocol keys', () => {
  const cmd = buildGreeCommandPayload({
    power: true,
    mode: AcMode.Cool,
    targetTemp: 23,
    fanSpeed: FanSpeed.High,
  });
  assert.deepEqual(cmd.opt, ['Pow', 'Mod', 'SetTem', 'TemUn', 'TemRec', 'WdSpd']);
  assert.deepEqual(cmd.p, [1, 1, 23, 0, 0, 5]);

  const parsed = parseGreeStatusValues([...cmd.opt, 'TemSen'], [...cmd.p, 67]);
  assert.equal(parsed.power, true);
  assert.equal(parsed.mode, AcMode.Cool);
  assert.equal(parsed.targetTemp, 23);
  assert.equal(parsed.fanSpeed, FanSpeed.High);
  assert.equal(parsed.indoorTemp, 27);
});
