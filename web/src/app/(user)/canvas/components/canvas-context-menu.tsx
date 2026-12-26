"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import type { ReactNode } from "react";
import { BetweenHorizontalStart, Boxes, Copy, CopyPlus, Download, Eye, EyeOff, GalleryHorizontal, GalleryHorizontalEnd, Grid2x2, Image as ImageIcon, Images, Maximize, Scan, Music2, Network, Save, SquareSplitHorizontal, Trash2, Type, Ungroup, Upload, Video } from "lucide-react";

import { canvasThemes } from "@/lib/canvas-theme";
import { useThemeStore } from "@/stores/use-theme-store";
import type { ContextMenuState } from "../types";
import type { VideoFramePosition } from "../utils/canvas-video-frame";

type NodeMenuActions = {
    onCaptureVideoFrame?: (position: VideoFramePosition) => void;
    onDuplicate: () => void;
    onGroup?: () => void;
    onUngroup?: () => void;
    onCopyContent?: () => void;
    onSaveAsset?: () => void;
    onDownload?: () => void;
    onHide?: () => void;
    onHideGroup?: () => void;
    onUnhide?: () => void;
    onDelete: () => void;
};

export function CanvasContextMenu({
    menu,
    canCaptureVideoFrame,
    nodeActions,
    onClose,
    onCanvasCreate,
    onCanvasUpload,
    onSelectVisible,
    onFitSelection,
    onFitView,
    onAutoLayout,
    onOpenLayout,
    hiddenCount,
    onShowHidden,
    onPaste,
}: {
    menu: ContextMenuState;
    canCaptureVideoFrame: boolean;
    nodeActions: NodeMenuActions;
    onClose: () => void;
    onCanvasCreate: (type: "image" | "text" | "video" | "audio", position: { x: number; y: number }) => void;
    onCanvasUpload: (position: { x: number; y: number }) => void;
    onSelectVisible: (mode: "all" | "images" | "invert") => void;
    onFitSelection: () => void;
    onFitView: () => void;
    onAutoLayout: () => void;
    onOpenLayout: () => void;
    hiddenCount: number;
    onShowHidden: () => void;
    onPaste: () => void;
}) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];

    const menuRef = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const element = menuRef.current;
        if (!element) return;
        const place = () => {
            element.style.left = Math.max(8, Math.min(menu.x, window.innerWidth - element.offsetWidth - 8)) + "px";
            element.style.top = Math.max(8, Math.min(menu.y, window.innerHeight - element.offsetHeight - 8)) + "px";
        };
        place();
        const observer = new ResizeObserver(place);
        observer.observe(element);
        window.addEventListener("resize", place);
        return () => {
            observer.disconnect();
            window.removeEventListener("resize", place);
        };
    }, [menu.x, menu.y]);

    useEffect(() => {
        const close = (event: PointerEvent) => {
            const target = event.target;
            if (target instanceof Element && target.closest(".ant-popover")) return;
            onClose();
        };
        const escape = (event: KeyboardEvent) => {
            if (event.key !== "Escape" || event.isComposing) return;
            event.preventDefault();
            onClose();
        };
        window.addEventListener("keydown", escape, true);
        window.addEventListener("pointerdown", close);
        return () => {
            window.removeEventListener("keydown", escape, true);
            window.removeEventListener("pointerdown", close);
        };
    }, [onClose]);

    return (
        <div
            ref={menuRef}
            data-canvas-no-zoom
            className="thin-scrollbar fixed z-[80] max-h-[calc(100dvh-16px)] min-w-44 max-w-[calc(100vw-16px)] overflow-y-auto overscroll-contain rounded-xl border py-1 shadow-2xl"
            style={{ left: menu.x, top: menu.y, background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
            onPointerDown={(event) => event.stopPropagation()}
        >
            {menu.type === "node" ? (
                <>
                    <MenuButton icon={<Grid2x2 className="size-4" />} label="整理选区与对齐" onClick={onOpenLayout} />
                    <MenuButton icon={<Scan className="size-4" />} label="适应选中节点" onClick={onFitSelection} />
                    <Divider />
                    <NodeMenuItems canCaptureVideoFrame={canCaptureVideoFrame} actions={nodeActions} />
                </>
            ) : null}
            {menu.type === "connection" ? <MenuButton icon={<Trash2 className="size-4" />} label="删除连线" onClick={nodeActions.onDelete} danger /> : null}
            {menu.type === "canvas" ? (
                <>
                    <MenuButton icon={<ImageIcon className="size-4" />} label="新建图片" onClick={() => onCanvasCreate("image", { x: menu.worldX, y: menu.worldY })} />
                    <MenuButton icon={<Video className="size-4" />} label="新建视频" onClick={() => onCanvasCreate("video", { x: menu.worldX, y: menu.worldY })} />
                    <MenuButton icon={<Music2 className="size-4" />} label="新建音频" onClick={() => onCanvasCreate("audio", { x: menu.worldX, y: menu.worldY })} />
                    <MenuButton icon={<Type className="size-4" />} label="新建文本" onClick={() => onCanvasCreate("text", { x: menu.worldX, y: menu.worldY })} />
                    <MenuButton icon={<Upload className="size-4" />} label="上传文件" onClick={() => onCanvasUpload({ x: menu.worldX, y: menu.worldY })} />
                    <Divider />
                    <MenuButton icon={<Copy className="size-4" />} label="粘贴节点" onClick={onPaste} />
                    <MenuButton icon={<SquareSplitHorizontal className="size-4" />} label="全选可见节点" onClick={() => onSelectVisible("all")} />
                    <MenuButton icon={<Images className="size-4" />} label="只选图片" onClick={() => onSelectVisible("images")} />
                    <MenuButton icon={<Scan className="size-4" />} label="反选可见节点" onClick={() => onSelectVisible("invert")} />
                    <Divider />
                    <MenuButton icon={<Network className="size-4" />} label="智能整理" onClick={onAutoLayout} />
                    <MenuButton icon={<Grid2x2 className="size-4" />} label="排版预览与对齐" onClick={onOpenLayout} />
                    <MenuButton icon={<Maximize className="size-4" />} label="适应全部节点" onClick={onFitView} />
                    {hiddenCount ? <MenuButton icon={<Eye className="size-4" />} label={`显示隐藏的图片（${hiddenCount}）`} onClick={onShowHidden} /> : null}
                </>
            ) : null}
        </div>
    );
}

function NodeMenuItems({ canCaptureVideoFrame, actions }: { canCaptureVideoFrame: boolean; actions: NodeMenuActions }) {
    return (
        <>
            {canCaptureVideoFrame ? (
                <>
                    <MenuButton icon={<BetweenHorizontalStart className="size-4" />} label="截取首帧" onClick={() => actions.onCaptureVideoFrame?.("first")} />
                    <MenuButton icon={<GalleryHorizontalEnd className="size-4" />} label="截取尾帧" onClick={() => actions.onCaptureVideoFrame?.("last")} />
                    <MenuButton icon={<GalleryHorizontal className="size-4" />} label="截取当前帧" onClick={() => actions.onCaptureVideoFrame?.("current")} />
                    <Divider />
                </>
            ) : null}
            {actions.onGroup ? <MenuButton icon={<Boxes className="size-4" />} label="打组" onClick={actions.onGroup} /> : null}
            {actions.onUngroup ? <MenuButton icon={<Ungroup className="size-4" />} label="取消打组" onClick={actions.onUngroup} /> : null}
            <MenuButton icon={<CopyPlus className="size-4" />} label="创造副本" onClick={actions.onDuplicate} />
            {actions.onCopyContent ? <MenuButton icon={<Copy className="size-4" />} label="复制内容" onClick={actions.onCopyContent} /> : null}
            {actions.onSaveAsset ? <MenuButton icon={<Save className="size-4" />} label="保存到我的素材" onClick={actions.onSaveAsset} /> : null}
            {actions.onDownload ? <MenuButton icon={<Download className="size-4" />} label="下载" onClick={actions.onDownload} /> : null}
            <Divider />
            {actions.onUnhide ? <MenuButton icon={<Eye className="size-4" />} label="取消隐藏" onClick={actions.onUnhide} /> : null}
            {actions.onHide ? <MenuButton icon={<EyeOff className="size-4" />} label="隐藏选中图片" onClick={actions.onHide} /> : null}
            {actions.onHideGroup ? <MenuButton icon={<EyeOff className="size-4" />} label="隐藏整个分组" onClick={actions.onHideGroup} /> : null}
            <MenuButton icon={<Trash2 className="size-4" />} label="删除" onClick={actions.onDelete} danger />
        </>
    );
}

function Divider() {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    return <div className="my-1 border-t" style={{ borderColor: theme.toolbar.border }} />;
}

function MenuButton({ icon, label, onClick, danger = false }: { icon: ReactNode; label: string; onClick?: () => void; danger?: boolean }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];

    return (
        <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs transition-colors hover:opacity-80" style={{ color: danger ? "#f87171" : theme.node.text }} onClick={onClick}>
            {icon}
            <span>{label}</span>
        </button>
    );
}
