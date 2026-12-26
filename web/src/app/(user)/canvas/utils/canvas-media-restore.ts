import { cachedImageUrl, resolveImageUrl, uploadImage, type UploadedImage } from "@/services/image-storage";
import { resolveMediaUrl } from "@/services/file-storage";

import { CanvasNodeType, type CanvasNodeData, type CanvasNodeMetadata } from "../types";
import { isCanvasImageNodeType } from "./canvas-panorama";

export function imageMetadata(image: UploadedImage): CanvasNodeMetadata {
    return { content: image.url, storageKey: image.storageKey, status: "success", naturalWidth: image.width, naturalHeight: image.height, bytes: image.bytes, mimeType: image.mimeType };
}

// 上一次浏览器会话的 blob: 不能拿来当图片地址。只清理临时地址，不改存储键和持久源。
export function initialCanvasMedia(nodes: CanvasNodeData[]) {
    return nodes.map((node) => {
        const key = node.metadata?.storageKey;
        if (!key || !node.metadata?.content?.startsWith("blob:")) return node;
        const content = isCanvasImageNodeType(node.type) ? cachedImageUrl(key) || "" : "";
        return content === node.metadata.content ? node : { ...node, metadata: { ...node.metadata, content } };
    });
}

// 媒体恢复期间允许拖动、删除和换图。只合并仍属于同一份资源的字段，绝不整批 setNodes 覆盖编辑。
export function canvasMediaUpdater(initial: CanvasNodeData[], resolved: CanvasNodeData[]) {
    const changes = new Map<string, { before: CanvasNodeData; after: CanvasNodeData }>();
    resolved.forEach((after, index) => {
        const before = initial[index];
        if (after.metadata?.content !== before.metadata?.content || after.metadata?.storageKey !== before.metadata?.storageKey) {
            changes.set(before.id, { before, after });
        }
    });
    if (!changes.size) return;
    // 当前状态与撤销快照共享同一数组时，更新后也必须共享，避免打开就多一条撤销记录。
    const cached = new WeakMap<CanvasNodeData[], CanvasNodeData[]>();
    return (nodes: CanvasNodeData[]) => {
        const hit = cached.get(nodes);
        if (hit) return hit;
        let changed = false;
        const result = nodes.map((node) => {
            const change = changes.get(node.id);
            if (!change || !node.metadata) return node;
            const { before, after } = change;
            if (node.type !== before.type || node.metadata.storageKey !== before.metadata?.storageKey || node.metadata.content !== before.metadata?.content || node.metadata.clientTaskId !== before.metadata?.clientTaskId) return node;
            changed = true;
            const media = before.metadata?.storageKey ? { content: after.metadata?.content } : {
                content: after.metadata?.content, storageKey: after.metadata?.storageKey, naturalWidth: after.metadata?.naturalWidth,
                naturalHeight: after.metadata?.naturalHeight, bytes: after.metadata?.bytes, mimeType: after.metadata?.mimeType,
            };
            return { ...node, metadata: { ...node.metadata, ...media } };
        });
        cached.set(nodes, changed ? result : nodes);
        return changed ? result : nodes;
    };
}

export async function hydrateCanvasImages(nodes: CanvasNodeData[], signal?: AbortSignal) {
    // 限制并发：服务端存储的画布首次恢复时会逐节点请求元数据，N 路并发会把连接池和服务端打满
    return mapWithConcurrency(nodes, 6, async (node) => {
            if (signal?.aborted) return node;
            try {
                const content = node.metadata?.content;
                if ((node.type === CanvasNodeType.Video || node.type === CanvasNodeType.Audio) && node.metadata?.storageKey) return { ...node, metadata: { ...node.metadata, content: await resolveMediaUrl(node.metadata.storageKey, content) } };
                if (!isCanvasImageNodeType(node.type) || (!content && !node.metadata?.storageKey)) return node;
                if (node.metadata?.storageKey) {
                    const resolved = await resolveImageUrl(node.metadata.storageKey, "");
                    if (resolved) return { ...node, metadata: { ...node.metadata, content: resolved } };
                    // 解析失败：会话级 blob: 链接和 base64 一定已经失效，清空后交给"图片缺失"占位；
                    // 远端 http 地址仍然保留，至少让用户看到原图。
                    const fallback = content && !content.startsWith("blob:") && !content.startsWith("data:") ? content : "";
                    return { ...node, metadata: { ...node.metadata, content: fallback } };
                }
                if (!content || !content.startsWith("data:image/")) return node;
                // 内联 base64 大图转本地存储：加超时，单个节点失败不影响整张画布
                const uploaded = await withTimeout(uploadImage(content, { localOnly: true }), 8000);
                return { ...node, metadata: { ...node.metadata, ...imageMetadata(uploaded) } };
            } catch (error) {
                console.error("节点媒体恢复失败", node.id, error);
                return initialCanvasMedia([node])[0];
            }
    });
}

async function mapWithConcurrency<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
    const results = new Array<R>(items.length);
    let next = 0;
    const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (next < items.length) {
            const index = next++;
            results[index] = await worker(items[index]);
        }
    });
    await Promise.all(runners);
    return results;
}

// 恢复媒体时整体加超时兜底：底层 IndexedDB/图片解码卡住时，画布仍然可以进入
export async function hydrateCanvasImagesSafe(nodes: CanvasNodeData[], signal?: AbortSignal) {
    try {
        return await withTimeout(hydrateCanvasImages(nodes, signal), 15000);
    } catch (error) {
        console.error("画布媒体恢复超时，改用原始节点", error);
        return initialCanvasMedia(nodes);
    }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("媒体恢复超时")), timeoutMs);
        promise.then(
            (value) => {
                clearTimeout(timer);
                resolve(value);
            },
            (error) => {
                clearTimeout(timer);
                reject(error);
            },
        );
    });
}
