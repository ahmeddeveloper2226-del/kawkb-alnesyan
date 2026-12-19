import { generateTerrain } from './terrainShared';

self.onmessage = (e: MessageEvent<{ segs: number; texSize: number; rockCount: number }>) => {
  const { segs, texSize, rockCount } = e.data;
  const d = generateTerrain(segs, texSize, rockCount);
  (self as unknown as Worker).postMessage(d, [
    d.positions.buffer,
    d.colors.buffer,
    d.uvs.buffer,
    d.albedo.buffer,
    d.normal.buffer,
    d.rockMatrices.buffer,
  ]);
};
