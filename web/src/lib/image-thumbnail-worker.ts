import { createImageThumbnails, type ImageSize } from "./image-thumbnail";

self.onmessage = async ({ data }: MessageEvent<{ blob: Blob; levels: number[]; size?: ImageSize }>) => {
    try {
        self.postMessage(await createImageThumbnails(data.blob, data.levels, data.size));
    } catch {
        // 坏图只影响本次请求，不让队列停摆，也不在主线程重复解码坏图。
        self.postMessage(null);
    }
};
