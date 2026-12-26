// 1536 沿用无后缀主档。高分屏总览落在 256~512px 时，不必给每张图都解码 768 档。
export const IMAGE_LOD_LEVELS = [256, 512, 768, 1536, 2048] as const;
export const MAIN_LOD_LEVEL = 1536;
export const MAX_LOD_LEVEL = 2048;
export const SMALL_LOD_LEVEL = 256;
// 迟滞系数：需求长边接近档位上界时才升级，避免缩放过程中反复切档触发重复解码。
const LOD_HYSTERESIS = 0.9;

export function lodKeyFor(baseKey: string, level: number) {
    return level === MAIN_LOD_LEVEL ? baseKey : `${baseKey}@${level}`;
}

/** 删除/清理预览时必须覆盖全部档位，否则打开画布会把其它档位误删重生成。 */
export function allLodKeys(baseKey: string) {
    return IMAGE_LOD_LEVELS.map((level) => lodKeyFor(baseKey, level));
}

/** 从目标档一路回退到最低档：高档未生成时先显示低档，绝不显示原图。 */
export function lodFallbackKeys(baseKey: string, targetLevel: number) {
    return IMAGE_LOD_LEVELS.filter((level) => level <= targetLevel)
        .slice()
        .reverse()
        .map((level) => lodKeyFor(baseKey, level));
}

/** 按屏幕实际渲染像素需求选档，结果离散，缩放过程中不会连续变化。 */
export function pickLodLevel(requiredLongEdge: number, previousLevel = 0) {
    for (const level of IMAGE_LOD_LEVELS) {
        // 升档和回落用不同阈值，避免在档位边缘稍滚一下就重新解码。
        const threshold = previousLevel > level ? 0.76 : LOD_HYSTERESIS;
        if (requiredLongEdge <= level * threshold) return level;
    }
    return MAX_LOD_LEVEL;
}

export function requiredLodLongEdge(renderedWidth: number, renderedHeight: number, scale: number, devicePixelRatio = globalThis.devicePixelRatio || 1) {
    return Math.max(renderedWidth, renderedHeight) * scale * devicePixelRatio;
}

export type ImageSize = { width: number; height: number };
export type ImageThumbnails = ImageSize & { blobs: Map<number, Blob> };

// 已知原始尺寸的 JPEG 让浏览器直接选较小的解码尺寸。未知尺寸、格式不支持或比例不符时读真实位图。
async function decodeThumbnail(blob: Blob, maxEdge: number, size?: ImageSize) {
    if (size && blob.type === "image/jpeg" && typeof ImageDecoder !== "undefined") {
        const scale = maxEdge / Math.max(size.width, size.height);
        if (scale < 1) {
            let decoder: ImageDecoder | undefined;
            try {
                decoder = new ImageDecoder({ data: blob.stream(), type: blob.type, desiredWidth: Math.max(1, Math.round(size.width * scale)), desiredHeight: Math.max(1, Math.round(size.height * scale)) });
                const { image } = await decoder.decode();
                if (Math.abs(image.displayWidth * size.height - image.displayHeight * size.width) <= Math.max(size.width, size.height)) return { bitmap: image, ...size };
                image.close();
            } catch {
                // 部分浏览器支持 ImageDecoder 但未提供该编解码器。
            } finally {
                decoder?.close();
            }
        }
    }
    const bitmap = await createImageBitmap(blob);
    return { bitmap, width: bitmap.width, height: bitmap.height };
}

// 同一原图同时缺小档和显示档时，只展开一次像素。绘制结束立即释放原图，不等 WebP 编码。
export async function createImageThumbnails(blob: Blob, levels: number[], size?: ImageSize): Promise<ImageThumbnails> {
    const { bitmap, width, height } = await decodeThumbnail(blob, Math.max(...levels), size);
    const blobs = new Map<number, Blob>();
    const encodes: Promise<void>[] = [];
    try {
        for (const level of new Set(levels)) {
            const scale = level / Math.max(width, height);
            if (scale >= 1) {
                blobs.set(level, blob);
                continue;
            }
            const w = Math.max(1, Math.round(width * scale));
            const h = Math.max(1, Math.round(height * scale));
            const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : document.createElement("canvas");
            if (!("convertToBlob" in canvas)) {
                canvas.width = w;
                canvas.height = h;
            }
            // 输出必定要回读编码，不让 8K 原图上传到负责画布缩放的 GPU 图层。
            const context = canvas.getContext("2d", { willReadFrequently: true });
            if (!context) continue;
            context.drawImage(bitmap, 0, 0, w, h);
            const encoded = "convertToBlob" in canvas
                ? canvas.convertToBlob({ type: "image/webp", quality: 0.86 })
                : new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.86));
            encodes.push(encoded.then((result) => { if (result) blobs.set(level, result); }));
        }
    } finally {
        bitmap.close();
    }
    await Promise.all(encodes);
    return { width, height, blobs };
}
