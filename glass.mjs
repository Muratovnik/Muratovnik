const height = 126;
const slope = 41 / height;
const gap = 6;

// Intersect the two diagonals x = a + slope*y and x = b - slope*y.
const joint = (a, b) => [(a + b) / 2, (b - a) / (2 * slope)];
const edge = 45 - gap;
const left = [[0, height], joint(edge, 41), joint(edge, 63), [22, height]];
const inset = [
  joint(edge - 20, 63 + gap), joint(edge, 63 + gap),
  [86 - gap, height], [66 - gap, height]
];
const center = [[45, 0], [67, 0], [90, 65], [113, 0], [135, 0], [94, height], [86, height]];
const right = left.map(([x, y]) => [180 - x, y]);
const strokes = [left, inset, center, right];

const axis = ([x, y]) => x + 0.43 * y;
function clip(polygon, limit, side) {
  const result = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const start = side * (axis(a) - limit), end = side * (axis(b) - limit);
    if (start >= 0) result.push(a);
    if ((start < 0) !== (end < 0)) {
      const t = start / (start - end);
      result.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    }
  }
  return result;
}

function area(polygon) {
  const twice = polygon.reduce((sum, [x, y], i) => {
    const [u, v] = polygon[(i + 1) % polygon.length];
    return sum + x * v - y * u;
  }, 0);
  return Math.abs(twice) / 2;
}

const total = strokes.reduce((sum, polygon) => sum + area(polygon), 0);
const max = axis([180, height]);

// A slice's width is not its share. Find each cut by the ink on its left.
function boundary(fraction) {
  let low = 0, high = max;
  for (let i = 0; i < 42; i++) {
    const mid = (low + high) / 2;
    const ink = strokes.reduce((sum, polygon) => sum + area(clip(polygon, mid, -1)), 0);
    if (ink < fraction * total) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

export function segments(rows) {
  let from = 0, cumulative = 0;
  return rows.map(({fraction}, i) => {
    cumulative += fraction;
    const to = i === rows.length - 1 ? max : boundary(cumulative);
    const parts = strokes.map(p => clip(clip(p, from, 1), to, -1)).filter(p => p.length > 2);
    from = to;
    return parts;
  });
}

const path = polygons => polygons.map(poly => 'M' + poly.map(
  point => point.map(n => +n.toFixed(5)).join(',')
).join('L') + 'Z').join('');

// Each strip alternates between its two edges. Shading follows the letter
// independently of the data, so new rankings keep the same folds.
function facets(points, tints) {
  return tints.map((tint, i) => {
    const d = path([points.slice(i, i + 3)]);
    return `<path d="${d}" fill="${tint < 0 ? '#000' : '#fff'}" opacity="${Math.abs(tint)}"/>`;
  }).join('\n');
}
const along = (a, b, t) => a.map((n, i) => n + (b[i] - n) * t);
function outer([a, b, c, d], tints) {
  return facets([d, a, along(d,c,.34), along(a,b,.38), along(d,c,.77), along(a,b,.76), c, b], tints);
}
function middle([a,b,c,d], tints) {
  const fold = along(a,d,.62);
  return facets([a,b,along(a,d,.24),along(b,c,.55),fold,c,[90,106]], tints.slice(0, 5)) +
    '\n' + facets([fold,[90,106],d], tints.slice(5));
}
const shading = [
  outer(left, [.19,-.09,.04,-.16,.27,.11]),
  facets([inset[1],inset[0],along(inset[1],inset[2],.48),along(inset[0],inset[3],.56),
    inset[2],inset[3]], [-.04,.23,-.14,.12]),
  middle([center[0],center[1],center[2],center[6]], [.19,.04,-.14,.11,-.08,.12]),
  facets([center[6],[90,106],center[5]], [.22]),
  middle([center[4],center[3],center[2],center[5]], [.22,.04,-.1,.13,.21,.03]),
  outer(right, [.21,.04,-.12,.17,-.05,.11])
].join('\n');

export function glass(rows, title) {
  // GitHub overrides image height with auto. Keep the aspect ratio on the
  // inner SVG so the space beside the mark stays reserved for both rows.
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">',
    `<title>${title}</title>`,
    '<svg width="100%" height="100%" viewBox="0 0 180 126" preserveAspectRatio="xMinYMid meet">',
    ...segments(rows).map((parts, i) => `<path fill="${rows[i].color}" d="${path(parts)}"/>`),
    shading, '</svg>', '</svg>', ''
  ].join('\n');
}
