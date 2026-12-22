#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'js', 'floaters.js'), 'utf8');
const window = {};
vm.runInContext(source, vm.createContext({ window }));
const api = window.UproarFloaters;
assert(api, 'UproarFloaters must register');
function event(x, y, txt, color = '#fff', life = 1.4) {
  return { x, y, txt, color, life };
}
function overlaps(a, b) {
  return Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 6 && Math.abs(a.y - b.y) < 22;
}

// Repeated nearby rewards retain every event as a visible multiplier.
{
  const list = [];
  api.add(list, event(100, 100, 'BONK +150', '#ff9e00'));
  api.add(list, event(106, 96, 'BONK +150', '#ff9e00'));
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].count, 2);
  assert.strictEqual(api.text(list[0]), 'BONK +150 ×2');
  console.log('ok - nearby duplicate rewards coalesce without losing count');
}

// Distinct simultaneous combat/reward callouts are stacked, never superimposed.
{
  const list = [
    event(100, 100, 'SMASH!', '#ff5f5f'),
    event(104, 102, '+500 CRUNCH!', '#ffd166'),
    event(98, 99, 'BONK +150', '#ff9e00'),
    event(400, 100, 'YUM +300', '#7dff5a')
  ];
  const placed = api.layout(list, { x: 0, y: 0 }, text => text.length * 9.6);
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) assert(!overlaps(placed[i], placed[j]), `${placed[i].txt} overlaps ${placed[j].txt}`);
  }
  console.log('ok - distinct overlapping floaters receive separate vertical slots');
}

// A burst is bounded, informational spam yields before damage/score callouts.
{
  const list = [];
  for (let n = 0; n < 30; n++) api.add(list, event(n * 40, 100, 'nothing to grab/eat', '#9aa0a6'));
  assert(list.length <= api.MAX_FLOATERS);
  const damage = event(50, 100, 'OUCH -15', '#ff5f5f');
  api.add(list, damage);
  assert(list.some(f => f.baseTxt === 'OUCH -15'));
  assert(list.length <= api.MAX_FLOATERS);
  console.log('ok - cap evicts informational spam before damage');
}

// Layout is pure: drifting world positions remain owned by the simulation.
{
  const list = [event(100, 100, 'SMASH!'), event(100, 100, 'KICK!')];
  const before = JSON.stringify(list);
  api.layout(list, { x: 10, y: 20 }, text => text.length * 9.6);
  assert.strictEqual(JSON.stringify(list), before);
  console.log('ok - render layout does not mutate simulation positions');
}
console.log('PASS floaters: coalescing, stacking, priority cap, pure layout');
