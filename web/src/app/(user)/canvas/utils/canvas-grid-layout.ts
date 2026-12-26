import type { Position } from "../types";

type Size = { width: number; height: number };
export type PackMode = "smart" | "grid" | "masonry" | "row" | "column";

// 每列的左边界（或每行的上边界），原地做一次前缀和。
export function offsets(sizes: number[], gap: number) {
    let total = 0;
    const starts = sizes.map((size) => {
        const start = total;
        total += size + gap;
        return start;
    });
    return { starts, total: Math.max(0, total - gap) };
}

// 只试估算值附近的少量列数；不再为 N 个候选各扫描 N 个节点。
function columnChoices(items: Size[], gap: number, aspect: number, columns: number) {
    const count = items.length;
    if (columns > 0) return [Math.min(count, Math.max(1, Math.round(columns)))];
    if (count <= 12) return items.map((_, i) => i + 1);
    let width = 0, height = 0;
    for (const item of items) {
        width += item.width + gap;
        height += item.height + gap;
    }
    const estimate = Math.sqrt(count * aspect * height / Math.max(1, width));
    const candidates = [estimate * 0.65, estimate * 0.82, estimate * 1.2, estimate * 1.5, estimate - 2, estimate - 1, estimate, estimate + 1, estimate + 2];
    return new Set(candidates.map((n) => Math.min(count, Math.max(1, Math.round(n)))));
}

function measureGrid(items: Size[], columns: number, gap: number) {
    const widths = Array<number>(columns).fill(0);
    const heights = Array<number>(Math.ceil(items.length / columns)).fill(0);
    items.forEach((item, i) => {
        const col = i % columns, row = Math.floor(i / columns);
        widths[col] = Math.max(widths[col], item.width);
        heights[row] = Math.max(heights[row], item.height);
    });
    const x = offsets(widths, gap), y = offsets(heights, gap);
    return {
        width: x.total, height: y.total, columns, mode: "grid" as const,
        positions: () => items.map((item, i) => {
            const col = i % columns, row = Math.floor(i / columns);
            return { x: x.starts[col] + (widths[col] - item.width) / 2, y: y.starts[row] + (heights[row] - item.height) / 2 };
        }),
    };
}

// 用列底高度最小堆找到下一张图的位置，等高时优先左列。最后按每列实际最宽图定横坐标。
function measureMasonry(items: Size[], columns: number, gap: number) {
    const widths = Array<number>(columns).fill(0);
    const heights = Array<number>(columns).fill(0);
    const heap = Array.from({ length: columns }, (_, i) => i);
    const before = (a: number, b: number) => heights[a] < heights[b] || (heights[a] === heights[b] && a < b);
    const assigned = new Uint32Array(items.length);
    const tops = new Float64Array(items.length);
    let height = 0;
    items.forEach((item, i) => {
        const col = heap[0];
        assigned[i] = col;
        tops[i] = heights[col];
        widths[col] = Math.max(widths[col], item.width);
        heights[col] += item.height + gap;
        height = Math.max(height, heights[col] - gap);
        let parent = 0;
        while (parent * 2 + 1 < columns) {
            let child = parent * 2 + 1;
            if (child + 1 < columns && before(heap[child + 1], heap[child])) child++;
            if (!before(heap[child], col)) break;
            heap[parent] = heap[child];
            parent = child;
        }
        heap[parent] = col;
    });
    const x = offsets(widths, gap);
    return {
        width: x.total, height, columns, mode: "masonry" as const,
        positions: () => items.map((item, i) => ({ x: x.starts[assigned[i]] + (widths[assigned[i]] - item.width) / 2, y: tops[i] })),
    };
}

export type Packing = Size & { positions: Position[]; columns: number; mode: "grid" | "masonry" | "flow" };

/** 非空单元列表。仅为胜出的方案创建坐标对象，智能模式相近时优先规整的网格。 */
export function packBoxes(items: Size[], mode: PackMode, gap: number, aspect: number, columns = 0): Packing {
    const requested = mode === "row" ? items.length : mode === "column" ? 1 : columns;
    const area = items.reduce((sum, item) => sum + item.width * item.height, 0);
    let best: ReturnType<typeof measureGrid | typeof measureMasonry> | undefined;
    let bestScore = Infinity;
    const mixed = mode === "smart" && items.some((item) => item.height !== items[0].height);
    for (const count of columnChoices(items, gap, aspect, requested)) {
        const measures = mode === "masonry" ? [measureMasonry] : mixed ? [measureGrid, measureMasonry] : [measureGrid];
        for (const measure of measures) {
            const layout = measure(items, count, gap);
            const ratio = Math.abs(Math.log(layout.width / layout.height / aspect));
            const waste = 1 - area / (layout.width * layout.height);
            const tail = (count - items.length % count) % count;
            const score = ratio + 1.6 * waste + (layout.mode === "grid" ? 0.25 * tail / count : 0.06);
            if (score < bestScore) {
                best = layout;
                bestScore = score;
            }
        }
    }
    return { ...best!, positions: best!.positions() };
}
