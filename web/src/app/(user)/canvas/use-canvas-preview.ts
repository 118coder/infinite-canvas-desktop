"use client";

import { useEffect, useRef, useState } from "react";
import { lodFallbackKeys, lodKeyFor, SMALL_LOD_LEVEL } from "@/lib/image-thumbnail";
import { ensureImagePreview, previewUrlFor } from "@/services/image-storage";
import { waitForCanvasIdle } from "@/services/image-preview-queue";
import { useCanvasUiStore } from "./stores/use-canvas-ui-store";
import { viewportStore } from "./stores/use-viewport-store";
import type { CanvasNodeData } from "./types";

type PreviewSource = { nodeId: string; previewUrl?: string; previewSource?: string; storageKey?: string; naturalWidth?: number; naturalHeight?: number };
type Display = { source: string; key: string; url: string };

export function nodePreview(node: CanvasNodeData): PreviewSource {
    const { content, storageKey, primaryImageId, imageTaskResultId, clientTaskId, naturalWidth, naturalHeight } = node.metadata || {};
    // 生成任务可能把请求尺寸暂作原图尺寸。先从位图实测，不能拿估算值校正节点比例。
    const measured = clientTaskId || imageTaskResultId ? {} : { naturalWidth, naturalHeight };
    return { nodeId: node.id, previewUrl: content, storageKey, ...measured, previewSource: `${primaryImageId || ""}:${imageTaskResultId || ""}:${storageKey || content || ""}` };
}

// 磁盘命中也不能让上百个 Image.decode() 在同一帧启动。旧请求在真正解码前再次检查。
const decodes = new Set<() => void>();
let decoding = 0;
let frame = 0;
function drainDecodes() {
    if (frame || !decodes.size || decoding >= 4) return;
    frame = requestAnimationFrame(() => {
        frame = 0;
        for (const start of decodes) {
            if (decoding >= 4) break;
            decodes.delete(start);
            start();
        }
    });
}

function decode(url: string, signal: AbortSignal, small = false) {
    return new Promise<boolean>((resolve) => {
        const enqueue = () => {
            decodes.add(start);
            drainDecodes();
        };
        const start = () => {
            if (signal.aborted) return resolve(false);
            // 即使排队时没在缩放，轮到这张图时也可能已开始下一次手势。
            if (!small && viewportStore.isGestureActive()) {
                void waitForCanvasIdle().then(enqueue);
                return;
            }
            decoding++;
            const image = new Image();
            image.decoding = "async";
            image.src = url;
            void image.decode().then(() => resolve(true), () => resolve(false)).finally(() => {
                decoding--;
                drainDecodes();
            });
        };
        enqueue();
    });
}

// 画布中心优先，屏幕外的缓冲区其次，侧栏和引用缩略图最后。排队期间移动视口也会生效。
function previewPriority(node?: CanvasNodeData) {
    if (!node) return 3;
    const { x, y, k } = viewportStore.getLive();
    const dx = (x + (node.position.x + node.width / 2) * k) / window.innerWidth - 0.5;
    const dy = (y + (node.position.y + node.height / 2) * k) / window.innerHeight - 0.5;
    return Math.min(2, dx * dx + dy * dy);
}

// 只有已挂载的画布节点、侧栏行和引用才持有请求。取消一处不会取消其他使用者。
export function useCanvasPreview({ nodeId, previewUrl: content, previewSource: source, storageKey, naturalWidth, naturalHeight }: PreviewSource, level: number = SMALL_LOD_LEVEL, node?: CanvasNodeData) {
    const projectId = useCanvasUiStore((state) => state.openProjectId);
    const baseKey = `canvas-node:${projectId}:${nodeId}`;
    const nodeRef = useRef(node);
    nodeRef.current = node;
    const [display, setDisplay] = useState<Display | undefined>(() => {
        if ((!content && !storageKey) || !source) return;
        for (const key of lodFallbackKeys(baseKey, level)) {
            const url = previewUrlFor(key, source);
            if (url) return { source, key, url };
        }
    });

    const shown = useRef(display);
    shown.current = display;
    useEffect(() => {
        if (!projectId || (!content && !storageKey) || !source) return;
        const controller = new AbortController();
        const { signal } = controller;
        const size = naturalWidth && naturalHeight ? { width: naturalWidth, height: naturalHeight } : undefined;
        const demand = { signal, size, priority: () => previewPriority(nodeRef.current) };
        const target = lodKeyFor(baseKey, level);
        let applied = 0;
        const show = async (edge: number, hit?: string) => {
            const key = lodKeyFor(baseKey, edge);
            // 本地图片可直接复用恢复中的文件读取，不等其他节点（尤其是慢速远程媒体）。
            const cacheOnly = !content && !storageKey?.startsWith("image:");
            const url = hit || await ensureImagePreview(key, content, storageKey, source, cacheOnly, edge, demand);
            if (!url || signal.aborted || applied >= edge) return;
            if (shown.current?.url === url) {
                applied = edge;
                return;
            }
            if (edge < level && shown.current?.source === source && shown.current.url) return;
            // 缓存小图可补进刚移入的视野；大图解码和换档都让路给手势。
            if (signal.aborted || !(await decode(url, signal, edge === SMALL_LOD_LEVEL))) return;
            if (edge > SMALL_LOD_LEVEL) await waitForCanvasIdle();
            if (signal.aborted || applied >= edge) return;
            applied = edge;
            setDisplay({ source, key, url });
        };
        const load = async () => {
            // 缓存已有目标档就只解码一次，不先给每张图都解码一个永远用不到的 256 档。
            const hit = level > SMALL_LOD_LEVEL ? await ensureImagePreview(target, content, storageKey, source, true, level, demand) : undefined;
            if (signal.aborted) return;
            if (hit || level === SMALL_LOD_LEVEL) await show(level, hit);
            else await Promise.all([show(level), show(SMALL_LOD_LEVEL)]);
            if (!content || signal.aborted || applied || (shown.current?.source === source && shown.current.url)) return;
            // 少数跨域源能用 img 打开却不能 fetch；只有失败时才限流尝试原地址，绝不用它占位。
            await waitForCanvasIdle();
            const ok = !signal.aborted && await decode(content, signal);
            if (!signal.aborted) setDisplay({ source, key: target, url: ok ? content : "" });
        };
        void load().catch(() => {
            if (!signal.aborted && shown.current?.source !== source) setDisplay({ source, key: target, url: "" });
        });
        return () => controller.abort();
    }, [baseKey, projectId, content, source, storageKey, naturalWidth, naturalHeight, level]);

    // 同一张图换档继续显示上一帧；换图时绝不能沿用旧内容。
    return (content || storageKey) && display?.source === source ? display : undefined;
}
