import { createImageThumbnails, type ImageSize, type ImageThumbnails } from "@/lib/image-thumbnail";

// 单张 7680×4320 RGBA 就要约 127 MiB。限制的是展开的原图数，不是缩略图的文件大小。
const idleWorkers: Worker[] = [];
let workerEnabled = typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined";
let retireTimer: ReturnType<typeof setTimeout> | undefined;

async function resize(blob: Blob, levels: number[], size?: ImageSize): Promise<ImageThumbnails | null> {
    if (!workerEnabled) return createImageThumbnails(blob, levels, size);
    let worker: Worker | undefined;
    try {
        worker = idleWorkers.pop() ?? new Worker(new URL("../lib/image-thumbnail-worker.ts", import.meta.url), { type: "module" });
        const current = worker;
        const result = await new Promise<ImageThumbnails | null>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error("图片处理超时")), 30000);
            current.onmessage = (event) => { clearTimeout(timer); resolve(event.data); };
            current.onerror = current.onmessageerror = () => { clearTimeout(timer); reject(new Error("图片处理线程不可用")); };
            current.postMessage({ blob, levels, size });
        });
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        idleWorkers.push(worker);
        clearTimeout(retireTimer);
        retireTimer = setTimeout(() => idleWorkers.splice(0).forEach((item) => item.terminate()), 30000);
        return result;
    } catch {
        worker?.terminate();
        // 不支持模块 Worker 或加载失败时仍能显示，后续单路处理。
        workerEnabled = false;
        return createImageThumbnails(blob, levels, size);
    }
}

type Request = {
    source: string;
    level: number;
    priority: () => number;
    size?: ImageSize;
    load: () => Promise<Blob>;
};
type Job = Request & { finish: (result: ImageThumbnails | null) => void };
const waiting = new Set<Job>();
let gesture: Promise<void> | undefined;
let resume: (() => void) | undefined;
let scheduled = false;
let active = 0;

export function setCanvasGestureActive(value: boolean) {
    if (value) {
        gesture ??= new Promise<void>((resolve) => { resume = resolve; });
        return;
    }
    gesture = undefined;
    resume?.();
    resume = undefined;
    drain();
}

export async function waitForCanvasIdle() {
    while (gesture) await gesture;
}

export function queueThumbnail(request: Request) {
    return new Promise<ImageThumbnails | null>((finish) => {
        waiting.add({ ...request, finish });
        drain();
    });
}

// 每次空出位置都按当前视口重选。已移出画面或取消的请求不再读取原文件。
function drain() {
    const limit = workerEnabled && navigator.hardwareConcurrency >= 6 ? 2 : 1;
    if (gesture || scheduled || !waiting.size || active >= limit) return;
    scheduled = true;
    setTimeout(() => {
        scheduled = false;
        while (!gesture && waiting.size && active < limit) {
            let first: Job | undefined;
            let best = Infinity;
            for (const job of waiting) {
                const priority = job.priority();
                if (priority === Infinity) {
                    waiting.delete(job);
                    job.finish(null);
                } else if (priority < best) {
                    first = job;
                    best = priority;
                }
            }
            if (!first) break;
            const source = first.source;
            const batch = [...waiting].filter((job) => job.source === source);
            batch.forEach((job) => waiting.delete(job));
            active++;
            void runBatch(first, batch);
        }
    }, 8);
}

async function runBatch(first: Job, batch: Job[]) {
    let result: ImageThumbnails | null = null;
    try {
        const blob = await first.load();
        // 请求发出后用户也可能开始缩放，真正解码前再让一次路。
        if (gesture) await waitForCanvasIdle();
        const levels = batch.filter((job) => job.priority() !== Infinity).map((job) => job.level);
        if (levels.length) result = await resize(blob, levels, first.size);
    } catch {
        // 网络、解码失败均交给当前节点处理，不能卡住其余任务。
    } finally {
        batch.forEach((job) => job.finish(result));
        active--;
        drain();
    }
}
