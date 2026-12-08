export interface FloorProjection {
  width: number;
  height: number;
  floors: {number: number; x: number; y: number}[];
}

/** Minimize displacement from the floor anchors while leaving room for each card. */
export function alignFloorLabels(projection: FloorProjection, cardHeight: number) {
  const margin = 8 + cardHeight / 2;
  const separation = cardHeight + 5;
  const ordered = [...projection.floors].sort((a, b) => b.number - a.number);
  const upper = margin;
  const lower = Math.max(upper, projection.height - margin - (ordered.length - 1) * separation);

  // Equalize adjacent offsets when the camera projects multiple floors too
  // close together, which spreads the cards around their collective centre.
  const blocks: {start: number; count: number; total: number}[] = [];
  ordered.forEach(({y}, index) => {
    const block = {start: index, count: 1, total: y - separation * index};
    while (blocks.length) {
      const previous = blocks[blocks.length - 1];
      if (previous.total / previous.count <= block.total / block.count) break;
      block.start = previous.start;
      block.total += previous.total;
      block.count += previous.count;
      blocks.pop();
    }
    blocks.push(block);
  });
  const labels = new Map<number, {top: number; width: number; angle: number}>();
  for (const {start, count, total} of blocks) {
    const offset = Math.max(upper, Math.min(lower, total / count));
    for (let index = start; index < start + count; index++) {
      const {number, x, y} = ordered[index];
      const top = offset + separation * index;
      const dx = projection.width + 7 - x;
      labels.set(number, {top, width: Math.hypot(dx, top - y), angle: Math.atan2(top - y, dx)});
    }
  }
  return labels;
}
