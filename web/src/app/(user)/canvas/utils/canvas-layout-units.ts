import { CanvasNodeType, type CanvasNodeData, type Position } from "../types";
import { getNodeBounds } from "./canvas-group";
import { isCanvasImageNodeType } from "./canvas-panorama";

export type LayoutUnit = Position & {
    root: CanvasNodeData;
    members: CanvasNodeData[];
    visible: CanvasNodeData[];
    width: number;
    height: number;
    selected: boolean;
    imagesOnly: boolean;
};

// 逐级找所属图片组和组框，路径压缩，避免按每个根反复扫描整张画布。
// 收起或单独隐藏的组员只跟随位移，不参与尺寸、选区和连线计算。
export function layoutUnits(nodes: CanvasNodeData[], hidden: ReadonlySet<string>, selected: ReadonlySet<string>) {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const owner = new Map<CanvasNodeData, { root: CanvasNodeData; hidden: boolean }>();
    const groups = new Map<CanvasNodeData, CanvasNodeData[]>();
    for (const node of nodes) {
        let root = node;
        const path = new Set<CanvasNodeData>();
        while (!owner.has(root) && !path.has(root)) {
            path.add(root);
            const batch = byId.get(root.metadata?.batchRootId || "");
            const parent = batch || byId.get(root.metadata?.groupId || "");
            if (!parent) break;
            root = parent;
        }
        const known = owner.get(root);
        root = known?.root ?? root;
        let invisible = known?.hidden || hidden.has(root.id);
        for (const item of Array.from(path).reverse()) {
            const batch = byId.get(item.metadata?.batchRootId || "");
            invisible ||= hidden.has(item.id) || hidden.has(item.metadata?.groupId || "") || Boolean(batch && !batch.metadata?.imageBatchExpanded);
            owner.set(item, { root, hidden: invisible });
        }
        const group = groups.get(root);
        if (group) group.push(node);
        else groups.set(root, [node]);
    }
    const units: LayoutUnit[] = [];
    for (const [root, members] of groups) {
        const visible = members.filter((node) => !owner.get(node)!.hidden);
        if (!visible.length) continue;
        const { left, right, top, bottom } = getNodeBounds(visible);
        units.push({
            root, members, visible, x: left, y: top, width: right - left, height: bottom - top,
            selected: visible.some((node) => selected.has(node.id)),
            imagesOnly: visible.some((node) => isCanvasImageNodeType(node.type)) && members.every((node) => node.type === CanvasNodeType.Group || isCanvasImageNodeType(node.type)),
        });
    }
    return units;
}

export function moveUnit(positions: Map<string, Position>, unit: LayoutUnit, dx: number, dy: number) {
    if (Math.abs(dx) < 0.0001 && Math.abs(dy) < 0.0001) return;
    for (const node of unit.members) positions.set(node.id, { x: node.position.x + dx, y: node.position.y + dy });
}

export function nudgeSelection(nodes: CanvasNodeData[], hidden: ReadonlySet<string>, selected: ReadonlySet<string>, delta: Position) {
    const positions = new Map<string, Position>();
    for (const unit of layoutUnits(nodes, hidden, selected)) {
        if (unit.selected) moveUnit(positions, unit, delta.x, delta.y);
    }
    return positions;
}

export function applyPositions(nodes: CanvasNodeData[], positions: Map<string, Position>) {
    if (!positions.size) return nodes;
    return nodes.map((node) => {
        const position = positions.get(node.id);
        return position ? { ...node, position } : node;
    });
}

export type LayoutBox = Position & { width: number; height: number };
export function layoutBounds(boxes: LayoutBox[]) {
    let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
    for (const box of boxes) {
        x = Math.min(x, box.x);
        y = Math.min(y, box.y);
        right = Math.max(right, box.x + box.width);
        bottom = Math.max(bottom, box.y + box.height);
    }
    return { x, y, width: right - x, height: bottom - y };
}

// 将固定内容投影为两个方向上的禁止平移区间，选离原中心最近的安全出口。
// 一次移动整个排版块，不挪动未选节点，也不会为避让反复重排。
export function avoidFixed(box: LayoutBox, fixed: LayoutBox[], gap: number): Position {
    const shift = (axis: "x" | "y") => {
        const cross = axis === "x" ? "y" : "x";
        const size = axis === "x" ? "width" : "height";
        const span = axis === "x" ? "height" : "width";
        const intervals = fixed.filter((f) => f[cross] < box[cross] + box[span] + gap && f[cross] + f[span] + gap > box[cross])
            .map((f) => ({ start: f[axis] - box[axis] - box[size] - gap, end: f[axis] + f[size] + gap - box[axis] }))
            .sort((a, b) => a.start - b.start);
        let start = -Infinity, end = -Infinity;
        for (const interval of intervals) {
            if (interval.start >= end) {
                if (end > 0 || interval.start >= 0) break;
                start = interval.start;
            }
            end = Math.max(end, interval.end);
        }
        return start < 0 && end > 0 ? (Math.abs(start) < end ? start : end) : 0;
    };
    const x = shift("x");
    if (!x) return { x: 0, y: 0 };
    const y = shift("y");
    return Math.abs(x) < Math.abs(y) ? { x, y: 0 } : { x: 0, y };
}
