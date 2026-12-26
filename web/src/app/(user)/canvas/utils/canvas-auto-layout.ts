import type { CanvasConnection, CanvasNodeData, Position } from "../types";
import { offsets, packBoxes, type Packing, type PackMode } from "./canvas-grid-layout";
import { avoidFixed, layoutBounds, layoutUnits, moveUnit, type LayoutBox, type LayoutUnit } from "./canvas-layout-units";

export type LayoutOptions = {
    mode: PackMode | "flow";
    order: "source" | "position" | "name" | "area" | "shape" | "links";
    columns: number;
    gap: number;
    fit: boolean;
};
export const defaultLayout: LayoutOptions = { mode: "smart", order: "links", columns: 0, gap: 64, fit: true };
export type Adjustment = "left" | "centerX" | "right" | "top" | "centerY" | "bottom" | "spaceX" | "spaceY";
export type LayoutInput = {
    nodes: CanvasNodeData[];
    connections: CanvasConnection[];
    hidden: ReadonlySet<string>;
    selected: ReadonlySet<string>;
    aspect: number;
};
export type LayoutPlan = {
    positions: Map<string, Position>;
    boxes: LayoutBox[];
    mode: LayoutOptions["mode"] | "adjust";
    columns: number;
    shifted: boolean;
    grouped: boolean;
    reason?: string;
};

const natural = new Intl.Collator("zh-CN", { numeric: true, sensitivity: "base" });
function sortUnits(units: LayoutUnit[], order: LayoutOptions["order"]) {
    if (order === "name") units.sort((a, b) => natural.compare(a.root.title, b.root.title));
    if (order === "area") units.sort((a, b) => b.width * b.height - a.width * a.height);
    if (order === "shape") {
        const shape = (unit: LayoutUnit) => unit.width > unit.height * 1.05 ? 0 : unit.height > unit.width * 1.05 ? 2 : 1;
        units.sort((a, b) => shape(a) - shape(b));
    }
    if (order === "position") {
        // 同一水平带里的横竖图按从左到右阅读，不让高图的上边缘抢到最前。
        units.sort((a, b) => a.y - b.y);
        for (let i = 0; i < units.length;) {
            let end = i + 1, bottom = units[i].y + units[i].height;
            while (end < units.length && units[end].y < bottom) {
                bottom = Math.min(bottom, units[end].y + units[end].height);
                end++;
            }
            const row = units.slice(i, end).sort((a, b) => a.x - b.x);
            for (const item of row) units[i++] = item;
        }
    }
}

type Vertex = {
    unit: LayoutUnit;
    next: Set<Vertex>;
    prev: Set<Vertex>;
    rank: number;
    index: number;
};

// 只给可见端点建边。按入度分层，环中没有入口时从剩余的第一个节点断开回边。
function buildGraph(units: LayoutUnit[], connections: CanvasConnection[]) {
    const byId = new Map<string, Vertex>();
    const vertices = units.map((unit, index) => {
        const vertex: Vertex = { unit, next: new Set(), prev: new Set(), rank: 0, index };
        for (const node of unit.visible) byId.set(node.id, vertex);
        return vertex;
    });
    for (const link of connections) {
        const from = byId.get(link.fromNodeId), to = byId.get(link.toNodeId);
        if (!from || !to || from === to) continue;
        from.next.add(to);
        to.prev.add(from);
    }
    const incoming = vertices.map((v) => v.prev.size);
    const queue = vertices.filter((v) => !v.prev.size);
    let first = 0;
    for (let head = 0; head < vertices.length; head++) {
        if (head === queue.length) {
            while (incoming[first] < 0) first++;
            queue.push(vertices[first]);
        }
        const v = queue[head];
        incoming[v.index] = -1;
        for (const target of v.next) {
            if (incoming[target.index] < 0) continue;
            target.rank = Math.max(target.rank, v.rank + 1);
            if (--incoming[target.index] === 0) queue.push(target);
        }
    }
    return vertices;
}

function packFlow(vertices: Vertex[], gap: number, aspect: number): Packing {
    // 各流程独立排版。过长的单层拆成小网格，各层由左向右、垂直居中。
    const seen = new Set<Vertex>();
    const blocks: { width: number; height: number; members: Vertex[]; positions: Position[] }[] = [];
    for (const root of vertices) {
        if (seen.has(root)) continue;
        const component = [root];
        seen.add(root);
        const layers = new Map<number, Vertex[]>();
        for (const v of component) {
            const layer = layers.get(v.rank);
            if (layer) layer.push(v);
            else layers.set(v.rank, [v]);
            for (const neighbors of [v.next, v.prev]) {
                for (const neighbor of neighbors) {
                    if (seen.has(neighbor)) continue;
                    seen.add(neighbor);
                    component.push(neighbor);
                }
            }
        }
        const order = new Map<Vertex, number>();
        const columns = Array.from(layers.keys()).sort((a, b) => a - b).map((rank) => {
            const members = layers.get(rank)!;
            // 上游重心相近的节点尽量靠在一起，减少跨线。
            for (const v of members) {
                let sum = 0, count = 0;
                for (const parent of v.prev) {
                    if (parent.rank >= rank) continue;
                    sum += order.get(parent)!;
                    count++;
                }
                order.set(v, count ? sum / count : v.index);
            }
            members.sort((a, b) => order.get(a)! - order.get(b)! || a.index - b.index);
            members.forEach((v, i) => order.set(v, i));
            const grid = packBoxes(members.map((v) => v.unit), "grid", gap, 0.7, members.length < 6 ? 1 : 0);
            return { ...grid, members };
        });
        const height = columns.reduce((max, c) => Math.max(max, c.height), 0);
        const x = offsets(columns.map((c) => c.width), gap + 56);
        const positions = columns.flatMap((col, i) => col.positions.map((p) => ({ x: p.x + x.starts[i], y: p.y + (height - col.height) / 2 })));
        blocks.push({ width: x.total, height, positions, members: columns.flatMap((col) => col.members) });
    }
    const packed = packBoxes(blocks, "grid", gap + 64, aspect);
    const points = new Map<Vertex, Position>();
    blocks.forEach((block, i) => block.members.forEach((v, j) => {
        points.set(v, { x: block.positions[j].x + packed.positions[i].x, y: block.positions[j].y + packed.positions[i].y });
    }));
    return { ...packed, mode: "flow", positions: vertices.map((v) => points.get(v)!) };
}

function adjustUnits(units: LayoutUnit[], action: Adjustment, gap: number) {
    const horizontal = ["left", "centerX", "right", "spaceX"].includes(action);
    const axis = horizontal ? "x" : "y", size = horizontal ? "width" : "height";
    const bounds = layoutBounds(units);
    if (action === "spaceX" || action === "spaceY") {
        units.sort((a, b) => a[axis] - b[axis]);
        const total = units.reduce((sum, item) => sum + item[size], 0);
        // 已经互相压住、原跨度放不下时，才从中间向外扩展。
        const spacing = total < bounds[size] ? (bounds[size] - total) / (units.length - 1) : gap;
        let cursor = bounds[axis] + (bounds[size] - total - spacing * (units.length - 1)) / 2;
        return units.map((item) => {
            const point = { x: item.x, y: item.y, [axis]: cursor };
            cursor += item[size] + spacing;
            return point;
        });
    }
    const factor = action === "left" || action === "top" ? 0 : action === "right" || action === "bottom" ? 1 : 0.5;
    // 对齐后若挤到一起，仅推开发生重叠的后续图块。
    const cross = horizontal ? "y" : "x", span = horizontal ? "height" : "width";
    units.sort((a, b) => a[cross] - b[cross]);
    let edge = -Infinity;
    return units.map((item) => {
        const point = { x: item.x, y: item.y };
        point[axis] = bounds[axis] + (bounds[size] - item[size]) * factor;
        if (point[cross] < edge) point[cross] = edge + gap;
        edge = point[cross] + item[span];
        return point;
    });
}

export function planCanvasLayout(input: LayoutInput, options: LayoutOptions, selectedOnly = input.selected.size > 0, imagesOnly = false, adjustment?: Adjustment): LayoutPlan {
    const { nodes, hidden, selected, connections } = input;
    const { mode, order, gap, columns } = options;
    const aspect = Math.min(4, Math.max(0.25, input.aspect || 1));
    const plan: LayoutPlan = { positions: new Map(), boxes: [], mode: adjustment ? "adjust" : mode, columns: 0, shifted: false, grouped: false };
    const all = layoutUnits(nodes, hidden, selected);
    let units = all.filter((unit) => (!(selectedOnly || adjustment) || unit.selected) && (!imagesOnly || unit.imagesOnly));
    const minimum = adjustment === "spaceX" || adjustment === "spaceY" ? 3 : 2;
    if (units.length < minimum) {
        const scope = selectedOnly || adjustment ? "选中范围" : "画布";
        plan.reason = `${scope}只有 ${units.length} 个可排${imagesOnly ? "图片" : ""}单元，至少需要 ${minimum} 个。组框和图片组各算一个。`;
        return plan;
    }
    let targets: Position[];
    if (adjustment) {
        targets = adjustUnits(units, adjustment, gap);
    } else {
        // 瀑布流的投放顺序是列顶从低到高（同高取左）；不能按网格的同一行重新分桶。
        // 指定阅读顺序时智能模式选择网格；流程图只按连线分层，避免再整理时部件换位。
        if (order === "position" && mode === "masonry") units.sort((a, b) => Math.abs(a.y - b.y) < 0.0001 ? a.x - b.x : a.y - b.y);
        else if (mode !== "flow") sortUnits(units, order);
        const graph = connections.length && (mode === "flow" || order === "links") ? buildGraph(units, connections) : [];
        const connected = graph.filter((v) => v.prev.size || v.next.size);
        if (mode === "flow" && !connected.length) {
            plan.reason = "范围内没有连接不同单元的可见连线，请改用智能或网格。";
            return plan;
        }
        let packed: Packing;
        // 智能模式不把长链排成一条超宽横线，也不让少数连线左右整张图片墙。
        if (mode === "flow" || (mode === "smart" && !columns && connected.length >= units.length * 0.6 && graph.every((v) => v.rank < 12))) {
            const flow = mode === "flow" ? connected : graph;
            units = flow.map((v) => v.unit);
            packed = packFlow(flow, gap, aspect);
        } else {
            if (order === "links" && graph.length) units = graph.sort((a, b) => a.rank - b.rank).map((v) => v.unit);
            packed = packBoxes(units, mode === "smart" && order === "position" ? "grid" : mode, gap, aspect, columns);
        }
        plan.mode = mode === "row" || mode === "column" ? mode : packed.mode;
        plan.columns = packed.columns;
        const bounds = layoutBounds(units);
        const x = bounds.x + (bounds.width - packed.width) / 2, y = bounds.y + (bounds.height - packed.height) / 2;
        const moving = new Set(units);
        const fixed = all.filter((unit) => !moving.has(unit));
        const shift = avoidFixed({ x, y, width: packed.width, height: packed.height }, fixed, gap);
        plan.shifted = Boolean(shift.x || shift.y);
        targets = packed.positions.map((p) => ({ x: x + p.x + shift.x, y: y + p.y + shift.y }));
    }
    units.forEach((unit, i) => {
        const target = targets[i];
        plan.grouped ||= unit.members.length > 1;
        plan.boxes.push({ ...target, width: unit.width, height: unit.height });
        moveUnit(plan.positions, unit, target.x - unit.x, target.y - unit.y);
    });
    return plan;
}
