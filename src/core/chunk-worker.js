import { generateChunkTiles } from './worldgen.js';

self.onmessage = (event) => {
  const { id, seed, cx, cy } = event.data || {};
  const t0 = performance.now();
  const tiles = generateChunkTiles(seed, cx, cy);
  const ms = performance.now() - t0;
  self.postMessage({ id, cx, cy, tiles, ms }, [tiles.buffer]);
};
