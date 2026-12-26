import assert from "node:assert/strict";
import test from "node:test";
import { CanvasNodeType, type CanvasNodeData } from "../types";
import { defaultLayout, planCanvasLayout, type Adjustment, type LayoutInput, type LayoutOptions } from "./canvas-auto-layout";
import { withDescendants } from "./canvas-group";
import { applyPositions, layoutBounds, nudgeSelection, type LayoutBox } from "./canvas-layout-units";

function sample(count: number): LayoutInput {
    const nodes: CanvasNodeData[] = Array.from({ length: count }, (_, i) => ({
        id: String(i), title: `图片${count - i}`, type: CanvasNodeType.Image,
        width: [320, 220, 480][i % 3], height: [320, 480, 225, 290, 150][i % 5],
        position: { x: (i * 413) % 5503, y: (i * 181) % 5533 },
    }));
    return { nodes, selected: new Set(), hidden: new Set(), connections: [], aspect: 16 / 9 };
}

function separated(boxes: LayoutBox[], gap: number) {
    const sorted = boxes.slice().sort((a, b) => a.x - b.x);
    for (let i = 0; i < sorted.length; i++) {
        const a = sorted[i];
        assert.ok(Number.isFinite(a.x + a.y + a.width + a.height));
        for (let j = i + 1; j < sorted.length && sorted[j].x < a.x + a.width + gap - 0.001; j++) {
            const b = sorted[j];
            assert.ok(a.y + a.height + gap <= b.y + 0.001 || b.y + b.height + gap <= a.y + 0.001, `overlap at ${i}/${j}`);
        }
    }
}

function verify(input: LayoutInput, options: LayoutOptions) {
    const before = structuredClone(input);
    const plan = planCanvasLayout(input, options);
    assert.deepEqual(input, before);
    assert.equal(plan.reason, undefined);
    separated(plan.boxes, options.gap);
    const nodes = applyPositions(input.nodes, plan.positions);
    nodes.forEach((node, i) => {
        assert.equal(node.metadata, input.nodes[i].metadata);
        assert.equal(node.width, input.nodes[i].width);
        assert.equal(node.height, input.nodes[i].height);
    });
    assert.equal(planCanvasLayout({ ...input, nodes }, options).positions.size, 0);
    return plan;
}

for (const n of [100, 500, 2000]) {
    test(`混合尺寸 ${n} 张：无重叠、重复执行不移动、不改原图`, () => {
        const input = sample(n);
        for (const mode of ["smart", "grid", "masonry"] as const) {
            const plan = verify(input, { ...defaultLayout, mode, gap: 28 });
            assert.equal(plan.boxes.length, n);
            const a = layoutBounds(input.nodes.map((node) => ({ ...node.position, ...node })));
            const b = layoutBounds(plan.boxes);
            assert.equal(a.x * 2 + a.width, b.x * 2 + b.width);
            assert.equal(a.y * 2 + a.height, b.y * 2 + b.height);
        }
    });
}

test("固定列数、横竖屏、自然排序、面积、方向、阅读顺序", () => {
    const input = sample(100);
    assert.ok(verify(input, defaultLayout).columns > verify({ ...input, aspect: 0.5 }, defaultLayout).columns);
    assert.equal(verify(input, { ...defaultLayout, mode: "grid", columns: 7 }).columns, 7);
    assert.equal(verify(input, { ...defaultLayout, mode: "column" }).columns, 1);
    for (const order of ["name", "area", "shape", "position", "source"] as const) {
        const plan = verify(input, { ...defaultLayout, mode: "row", order });
        const sorted = applyPositions(input.nodes, plan.positions).sort((a, b) => a.position.x - b.position.x);
        if (order === "name") assert.equal(sorted[1].title, "图片2");
        if (order === "area") assert.equal(sorted[0].width * sorted[0].height, 480 * 480);
        if (order === "shape") assert.ok(sorted[0].width > sorted[0].height && sorted[99].width < sorted[99].height);
        if (order === "source" || order === "position") assert.equal(sorted[0].id, "0");
    }
});

test("选中嵌套图片组成员时整组移动，隐藏和折叠的图不占位", () => {
    const input = sample(6);
    const [child, batch, group, other, hidden, folded] = input.nodes;
    group.type = CanvasNodeType.Group;
    batch.metadata = { isBatchRoot: true, groupId: group.id, imageBatchExpanded: true, batchChildIds: [child.id, folded.id] };
    child.metadata = { batchRootId: batch.id };
    folded.metadata = { batchRootId: batch.id };
    folded.position = { x: 90000, y: -90000 };
    input.hidden = new Set([hidden.id, folded.id]);
    input.selected = new Set([child.id, other.id]);
    const plan = verify(input, defaultLayout);
    assert.equal(plan.boxes.length, 2);
    assert.ok(plan.grouped && !plan.positions.has(hidden.id));
    assert.ok(layoutBounds(plan.boxes).width < 5000);
    const delta = (node: CanvasNodeData) => plan.positions.get(node.id)!.x - node.position.x;
    for (const item of [child, batch, folded]) assert.equal(delta(item), delta(group));
    batch.metadata.imageBatchExpanded = false;
    input.hidden = new Set([hidden.id]);
    assert.ok(planCanvasLayout(input, defaultLayout).reason);
    input.selected = new Set([group.id, other.id]);
    assert.ok(layoutBounds(verify(input, defaultLayout).boxes).height < 5000);
    assert.deepEqual(withDescendants(input.nodes, new Set([group.id])), new Set([group.id, batch.id, child.id, folded.id]));
    assert.deepEqual(withDescendants(input.nodes, new Set([child.id])), new Set([child.id]));
    const moved = nudgeSelection(input.nodes, input.hidden, new Set([batch.id, group.id]), { x: -10, y: 1 });
    assert.equal(moved.size, 4);
    assert.equal(moved.get(folded.id)!.x, folded.position.x - 10);
});

test("选区只排图片且避让固定文字，单个单元不回退到全图", () => {
    const input = sample(5);
    input.nodes.forEach((node) => { node.position = { x: 0, y: 0 }; });
    input.nodes[2].type = CanvasNodeType.Text;
    input.selected = new Set(["0", "1", "2"]);
    const plan = planCanvasLayout(input, defaultLayout, true, true);
    assert.equal(plan.boxes.length, 2);
    assert.ok(plan.shifted);
    const next = applyPositions(input.nodes, plan.positions);
    for (const i of [2, 3, 4]) {
        assert.equal(next[i], input.nodes[i]);
        separated([...plan.boxes, { ...next[i].position, width: next[i].width, height: next[i].height }], defaultLayout.gap);
    }
    assert.equal(planCanvasLayout({ ...input, nodes: next }, defaultLayout, true, true).positions.size, 0);
    input.selected = new Set(["0"]);
    assert.ok(planCanvasLayout(input, defaultLayout).reason);
    assert.equal(planCanvasLayout(input, defaultLayout, false).boxes.length, 5);
});

test("高扇入分列、独立流程分区、环路、重复边、失效端点和孤立节点", () => {
    const input = sample(508);
    const edges = [...Array.from({ length: 500 }, (_, i) => [String(i), "500"]), ["1", "500"], ["501", "502"], ["502", "503"], ["503", "501"], ["504", "505"], ["506", "506"], ["507", "absent"]];
    input.connections = edges.map(([fromNodeId, toNodeId], i) => ({ id: String(i), fromNodeId, toNodeId }));
    const plan = verify(input, { ...defaultLayout, mode: "flow" });
    assert.equal(plan.boxes.length, 506);
    assert.ok(!plan.positions.has("506") && !plan.positions.has("507"));
    const nodes = applyPositions(input.nodes, plan.positions);
    assert.ok(new Set(nodes.slice(0, 500).map((node) => node.position.x)).size > 4);
    assert.ok(nodes.slice(0, 500).every((node) => node.position.x + node.width < nodes[500].position.x));
});

test("长链不递归；智能排版不会拉成一条横线", () => {
    const input = sample(10000);
    input.connections = input.nodes.slice(1).map((node, i) => ({ id: node.id, fromNodeId: node.id, toNodeId: String(i) }));
    const plan = planCanvasLayout(input, defaultLayout);
    assert.equal(plan.boxes.length, 10000);
    assert.ok(plan.columns > 1 && plan.columns < 300);
});

test("六向对齐、双向等空隙与数量不足提示", () => {
    const input = sample(5);
    input.selected = new Set(input.nodes.map((node) => node.id));
    const adjust = (action: Adjustment) => planCanvasLayout(input, defaultLayout, true, false, action);
    for (const action of ["left", "right", "centerX", "top", "bottom", "centerY", "spaceX", "spaceY"] as const) {
        const { boxes } = adjust(action);
        separated(boxes, 0);
        const horizontal = ["left", "right", "centerX", "spaceX"].includes(action);
        const axis = horizontal ? "x" : "y", span = horizontal ? "width" : "height";
        if (action.startsWith("space")) {
            const gaps = boxes.slice(1).map((box, i) => box[axis] - boxes[i][axis] - boxes[i][span]);
            assert.ok(gaps.every((gap) => gap === gaps[0]));
        } else {
            const factor = action.startsWith("center") ? 0.5 : ["bottom", "right"].includes(action) ? 1 : 0;
            assert.equal(new Set(boxes.map((b) => b[axis] + factor * b[span])).size, 1);
        }
    }
    input.selected = new Set(["0", "1"]);
    assert.ok(adjust("spaceX").reason);
});

test("从原位置阅读的瀑布流不会在第二次整理时换位", () => {
    const input = sample(83);
    input.selected = new Set(input.nodes.slice(2).map((node) => node.id));
    input.nodes.forEach((node, i) => { node.height += (i % 10) / 13; });
    for (const mode of ["masonry", "grid", "smart"] as const) verify(input, { ...defaultLayout, order: "position", mode });
});

test("只排图片不动混合组，隐藏组不拉入子图；连线排序跳过隐藏端点", () => {
    const input = sample(7);
    input.nodes[0].type = CanvasNodeType.Group;
    input.nodes[1].type = CanvasNodeType.Text;
    input.nodes[1].metadata = { groupId: "0" };
    input.nodes[2].metadata = { groupId: "0" };
    input.nodes[3].metadata = { isBatchRoot: true, groupId: "0", imageBatchExpanded: true };
    input.nodes[4].metadata = { batchRootId: "3" };
    input.connections = [{ id: "a", fromNodeId: "6", toNodeId: "5" }, { id: "b", fromNodeId: "4", toNodeId: "6" }];
    const plan = planCanvasLayout(input, { ...defaultLayout, mode: "row" }, false, true);
    assert.equal(plan.boxes.length, 2);
    assert.ok([...plan.positions.keys()].every((id) => ["5", "6"].includes(id)));
    input.hidden = new Set(["0"]);
    const layout = verify(input, { ...defaultLayout, mode: "row" });
    const result = applyPositions(input.nodes, layout.positions);
    assert.equal(layout.boxes.length, 2);
    assert.ok(result[6].position.x < result[5].position.x);
});
