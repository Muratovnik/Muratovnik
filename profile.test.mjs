import assert from 'node:assert/strict';
import test from 'node:test';
import {segments} from './glass.mjs';
import {languageShares, render} from './refresh.mjs';

// Intersect a horizontal scan line with the outlines, including the bottom ends.
function crossings(polygon, y) {
  const xs = [];
  for (const [i, [x, a]] of polygon.entries()) {
    const [u, b] = polygon[(i + 1) % polygon.length];
    if (Math.min(a, b) < y && y <= Math.max(a, b)) xs.push(x + (u - x) * (y - a) / (b - a));
  }
  return xs.sort((a, b) => a - b);
}

test('the inset keeps the same clearance as the other strokes down to the baseline', () => {
  const [[left, inset, center, right]] = segments([{fraction:1}]);
  function gap(a, b, y) {
    return crossings(b, y)[0] - crossings(a, y).at(-1);
  }
  const clearance = gap(center, right, 25);
  assert.ok(clearance >= 5);
  for (const y of [47, 60, 75, 100, 125, 126]) {
    assert.ok(Math.abs(gap(inset, center, y) - clearance) < 1e-8, 'at y=' + y);
  }
  assert.ok(Math.abs(gap(left, inset, 56) - clearance) < 1e-8);
});

// Integrate horizontal spans independently of the generator's area formula.
function ink(polygons) {
  let total = 0;
  for (let i = 0; i < 1260; i++) {
    for (const polygon of polygons) {
      const xs = crossings(polygon, (i + 0.5) / 10);
      for (let j = 0; j < xs.length; j += 2) total += xs[j + 1] - xs[j];
    }
  }
  return total;
}

test('coloured areas cover the whole letter in proportion to bytes, including small shares', () => {
  const whole = ink(segments([{fraction:1}])[0]);
  for (const ratios of [[.5,.5], [.38,.36,.08,.08,.06,.02,.012,.008], [.999,.001]]) {
    const slices = segments(ratios.map(fraction => ({fraction})));
    ratios.forEach((want, i) => assert.ok(Math.abs(ink(slices[i]) / whole - want) < .00001));
  }
});

test('language ranks, report destinations and repository shares follow the same input', () => {
  const tables = new Map([
    ['first', {'C#':30, Go:13, Rust:12, Vue:11, PHP:10, C:9, CSS:8, HTML:3, Shell:1}],
    ['second', {'C#':10, Shell:2}]
  ]);
  const languages = languageShares(tables);
  assert.deepEqual(languages[0].details.map(d => d.fraction), [.75,.25]);
  assert.equal(languages.at(-1).name, 'Other');
  assert.deepEqual(languages.at(-1).details.map(d => d.fraction), [4/6,2/6]);
  const template = '<!-- profile:begin -->\n<!-- profile:end -->\n';
  const {readme, report, assets} = render(template, {languages, downloads:15, repositories:2},
    21, {total:12, repositories:4}, languages.map(() => ''));
  assert.match(readme, /<strong>36<\/strong>/);
  assert.doesNotMatch(readme, /Thunderstore|GitHub Releases/);
  assert.match(readme, /languages.md#lang-c-sharp/);
  assert.match(report, /HTML, Shell/);
  const targets = [...readme.matchAll(/languages\.md#([^"]+)/g)].map(m => m[1]);
  assert.equal(new Set(targets).size, languages.length);
  for (const id of targets) assert.ok(report.includes('<a name="' + id + '">'));
  for (const [, file] of (readme + report).matchAll(/src="\.\/assets\/([^"]+)"/g)) {
    assert.ok(assets.has(file), file);
  }
  tables.set('second', {Shell:100});
  const next = languageShares(tables);
  assert.equal(next[0].name, 'Shell');
  assert.deepEqual(next.at(-1).members, ['CSS','HTML']);
});
