import { Delaunay } from 'd3-delaunay';

export type Point = readonly [number, number];

export interface Shard {
  readonly outline: readonly Point[];
  readonly centre: Point;
  readonly disputed: boolean;
}

/** Same seed, same cracks, so the block does not reshuffle on every visit. */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return state / 4_294_967_296;
  };
}

function breakUp(left: number, right: number, height: number, size: number, next: () => number, disputed: boolean): Shard[] {
  const columns = Math.max(1, Math.round((right - left) / size));
  const rows = Math.max(1, Math.round(height / size));
  const seeds: [number, number][] = [];
  for (let c = 0; c < columns; c += 1) {
    for (let r = 0; r < rows; r += 1) {
      seeds.push([left + ((c + 0.1 + next() * 0.8) / columns) * (right - left), ((r + 0.1 + next() * 0.8) / rows) * height]);
    }
  }
  const cells = Delaunay.from(seeds).voronoi([left, 0, right, height]);
  return seeds.map((centre, i) => ({ outline: (cells.cellPolygon(i) as Point[]).slice(0, -1), centre, disputed }));
}

/**
 * Breaks a block into shards. The disputed share is broken separately, so its
 * edge falls exactly where the amount says it should.
 */
export function shatter(width: number, height: number, disputedShare: number, size: number): readonly Shard[] {
  const next = numbers(1182);
  const edge = width * (1 - Math.min(1, Math.max(0, disputedShare)));
  const free = edge > 0 ? breakUp(0, edge, height, size, next, false) : [];
  const held = edge < width ? breakUp(edge, width, height, size, next, true) : [];
  return [...free, ...held];
}
