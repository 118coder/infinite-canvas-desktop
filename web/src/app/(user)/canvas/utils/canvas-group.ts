import { CanvasNodeType, type CanvasNodeData } from "../types";

export const GROUP_PADDING = 24;

export function getNodeBounds(nodes: CanvasNodeData[]) {
    return nodes.reduce(
        (bounds, node) => ({
            left: Math.min(bounds.left, node.position.x),
            top: Math.min(bounds.top, node.position.y),
            right: Math.max(bounds.right, node.position.x + node.width),
            bottom: Math.max(bounds.bottom, node.position.y + node.height),
        }),
        { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
    );
}

// 只向下展开被拖动的组，不把单独拖出的成员强行绑回父组。
export function withDescendants(nodes: CanvasNodeData[], selected: ReadonlySet<string>) {
    const children = new Map<string, string[]>();
    for (const node of nodes) {
        if (node.metadata?.batchChildIds?.length) children.set(node.id, [...(children.get(node.id) || []), ...node.metadata.batchChildIds]);
        if (!node.metadata?.groupId && !node.metadata?.batchRootId) continue;
        for (const id of [node.metadata.groupId, node.metadata.batchRootId]) {
            if (!id) continue;
            const list = children.get(id);
            if (list) list.push(node.id);
            else children.set(id, [node.id]);
        }
    }
    const ids = new Set(selected);
    // Set 的迭代器也会访问刚追加的成员，天然去重并截断循环。
    for (const id of ids) for (const child of children.get(id) || []) ids.add(child);
    return ids;
}

export function findGroupDropTarget(movedIds: Pick<Set<string>, "has">, nodes: CanvasNodeData[]) {
    if (nodes.some((node) => movedIds.has(node.id) && node.type === CanvasNodeType.Group)) return null;

    const movingNodes = nodes.filter((node) => movedIds.has(node.id) && node.type !== CanvasNodeType.Group);
    return [...nodes].reverse().find((group) => {
        if (group.type !== CanvasNodeType.Group || movedIds.has(group.id)) return false;
        return movingNodes.some((node) => {
            const centerX = node.position.x + node.width / 2;
            const centerY = node.position.y + node.height / 2;
            return centerX >= group.position.x && centerX <= group.position.x + group.width && centerY >= group.position.y && centerY <= group.position.y + group.height;
        });
    }) || null;
}

export function snapNodesIntoGroup(movedIds: Pick<Set<string>, "has">, nodes: CanvasNodeData[], group: CanvasNodeData) {
    const movingNodes = nodes.filter((node) => movedIds.has(node.id) && node.type !== CanvasNodeType.Group);
    if (!movingNodes.length) return nodes;

    const bounds = getNodeBounds(movingNodes);
    const left = group.position.x + GROUP_PADDING;
    const top = group.position.y + GROUP_PADDING;
    const right = group.position.x + group.width - GROUP_PADDING;
    const bottom = group.position.y + group.height - GROUP_PADDING;
    const dx = bounds.left < left ? left - bounds.left : bounds.right > right ? right - bounds.right : 0;
    const dy = bounds.top < top ? top - bounds.top : bounds.bottom > bottom ? bottom - bounds.bottom : 0;

    return nodes.map((node) => {
        if (!movedIds.has(node.id) || node.type === CanvasNodeType.Group) return node;
        return {
            ...node,
            position: { x: node.position.x + dx, y: node.position.y + dy },
            metadata: { ...node.metadata, groupId: group.id },
        };
    });
}

export function findContainingGroupId(node: CanvasNodeData, groupsFrontToBack: CanvasNodeData[]) {
    const centerX = node.position.x + node.width / 2;
    const centerY = node.position.y + node.height / 2;
    return groupsFrontToBack.find((group) => centerX >= group.position.x && centerX <= group.position.x + group.width && centerY >= group.position.y && centerY <= group.position.y + group.height)?.id;
}
