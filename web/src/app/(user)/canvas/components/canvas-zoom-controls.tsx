import { memo, useLayoutEffect, useRef, useState } from "react";
import { CornerUpLeft, Focus, HelpCircle, Maximize2, Scan } from "lucide-react";
import { Button, Modal, Tooltip } from "antd";

import { canvasThemes } from "@/lib/canvas-theme";
import { useThemeStore } from "@/stores/use-theme-store";
import { viewportStore } from "../stores/use-viewport-store";

type CanvasZoomControlsProps = {
    onScaleChange: (scale: number) => void;
    onReset: () => void;
    onFitView: () => void;
    onFitSelection: () => void;
    onActualSize: () => void;
    onBack?: () => void;
};

// memo：回调由调用方保证稳定引用；缩放值单独订阅，避免视口变化重渲染画布页。
export const CanvasZoomControls = memo(function CanvasZoomControls({ onScaleChange, onReset, onFitView, onFitSelection, onActualSize, onBack }: CanvasZoomControlsProps) {
    const range = useRef<HTMLInputElement>(null);
    const label = useRef<HTMLButtonElement>(null);
    useLayoutEffect(() => {
        let previous = -1;
        const update = ({ k }: { k: number }) => {
            const value = Math.round(k * 100);
            if (value === previous) return;
            if (range.current) range.current.value = String(value);
            if (label.current) label.current.textContent = value + "%";
            previous = value;
        };
        update(viewportStore.getLive());
        return viewportStore.subscribeLive(update);
    }, []);
    const [shortcutsOpen, setShortcutsOpen] = useState(false);
    const colorTheme = useThemeStore((state) => state.theme);
    const theme = canvasThemes[colorTheme];
    const dockStyle = { background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.toolbar.item, boxShadow: colorTheme === "dark" ? "0 18px 45px rgba(0,0,0,.32)" : "0 16px 40px rgba(28,25,23,.12)" };
    const activeStyle = { background: theme.toolbar.activeBg, color: theme.toolbar.activeText };

    return (
        <div className="absolute bottom-[84px] left-5 z-50 max-w-[calc(100%-40px)]" onMouseDown={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
            <div className="flex h-10 items-center gap-1 rounded-xl border px-2 shadow-lg backdrop-blur" style={dockStyle}>
                <Tooltip title="返回上一视角（Shift+B）">
                    <Button type="text" className="!h-8 !w-8 !min-w-8 !p-0" disabled={!onBack} style={{ color: theme.toolbar.item, opacity: onBack ? 1 : 0.4 }} icon={<CornerUpLeft className="size-4" />} onClick={onBack} aria-label="返回上一视角" />
                </Tooltip>
                <Tooltip title="重置视图">
                    <Button type="text" className="!h-8 !w-8 !min-w-8 !p-0" style={{ color: theme.toolbar.item }} icon={<Focus className="size-4" />} onClick={onReset} aria-label="重置视图" />
                </Tooltip>
                <Tooltip title="适应全部节点（Shift+1）">
                    <Button type="text" className="!h-8 !w-8 !min-w-8 !p-0" style={{ color: theme.toolbar.item }} icon={<Maximize2 className="size-4" />} onClick={onFitView} aria-label="适应全部节点" />
                </Tooltip>
                <Tooltip title="适应选中节点（Shift+2）">
                    <Button type="text" className="!h-8 !w-8 !min-w-8 !p-0" style={{ color: theme.toolbar.item }} icon={<Scan className="size-4" />} onClick={onFitSelection} aria-label="适应选中节点" />
                </Tooltip>
                <Tooltip title="放大/缩小画布">
                    <input
                        type="range"
                        min="5"
                        max="500"
                        step="1"
                        ref={range}
                        className="w-24 min-w-0"
                        style={{ accentColor: theme.node.activeStroke }}
                        onChange={(event) => onScaleChange(Number(event.target.value) / 100)}
                        aria-label="放大/缩小画布"
                    />
                </Tooltip>
                <Tooltip title="以当前中心恢复 100%（Shift+0）">
                    <button ref={label} type="button" onClick={onActualSize} className="w-10 shrink-0 cursor-pointer text-right text-xs tabular-nums hover:underline" style={{ color: theme.node.muted }} aria-label="恢复百分之百缩放" />
                </Tooltip>
                <Tooltip title="快捷键">
                    <Button type="text" className="!h-8 !w-8 !min-w-8 !p-0" style={shortcutsOpen ? activeStyle : { color: theme.toolbar.item }} icon={<HelpCircle className="size-4" />} onClick={() => setShortcutsOpen(true)} aria-label="快捷键" />
                </Tooltip>
            </div>
            <CanvasShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
        </div>
    );
});

const shortcuts = [
    ["L", "预览排版、对齐和分布"],
    ["Shift + L", "智能整理选中，未选时整理全部"],
    ["方向键 / Shift + 方向键", "微移 1 / 10 个画布单位"],
    ["Shift + 1 / 2", "适应全部 / 适应选中"],
    ["Shift + 0", "保持中心，回到 100%"],
    ["Shift + B", "返回上一视角"],
    ["Shift + I / R", "只选图片 / 反选可见节点"],
    ["Ctrl / Cmd + A", "全选可见节点"],
    ["滚轮", "以鼠标为中心缩放"],
    ["空格 + 拖动", "临时切换选择和移动工具"],
    ["Shift + 框选", "保留原选区并追加"],
    ["Shift / Ctrl / Cmd + 点击", "追加或取消选择节点"],
    ["Alt + 点击", "设为选中节点的参考内容"],
    ["右键", "打开节点或画布菜单"],
    ["Ctrl / Cmd + G / Shift + G", "打组 / 取消打组"],
    ["Ctrl / Cmd + D", "创造副本（含连线）"],
    ["Ctrl / Cmd + C / V", "复制 / 粘贴节点、文本或图片"],
    ["Ctrl / Cmd + Z / Shift + Z", "撤销 / 重做（也可 Ctrl / Cmd + Y）"],
    ["Delete / Backspace", "删除选中"],
    ["Esc", "关闭浮层或取消选择"],
    ["拖入图片、视频或音频", "上传到画布"],
];

export function CanvasShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    return (
        <Modal title="画布快捷键" open={open} onCancel={onClose} footer={null} centered width={550}>
            <div className="thin-scrollbar max-h-[68dvh] space-y-2 overflow-y-auto border-t pt-3 pr-2 text-sm" style={{ borderColor: theme.node.stroke }}>
                {shortcuts.map(([keys, action]) => (
                    <div key={keys} className="flex items-center justify-between gap-3">
                        <kbd className="rounded-md border px-2 py-1 text-xs" style={{ borderColor: theme.toolbar.border, color: theme.toolbar.item }}>{keys}</kbd>
                        <span className="text-right opacity-75">{action}</span>
                    </div>
                ))}
            </div>
        </Modal>
    );
}
