import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button, Checkbox, InputNumber, Modal, Segmented, Select, Slider } from "antd";

import { canvasThemes } from "@/lib/canvas-theme";
import { useThemeStore } from "@/stores/use-theme-store";
import { useCanvasUiStore } from "../stores/use-canvas-ui-store";
import { defaultLayout, planCanvasLayout, type Adjustment, type LayoutInput, type LayoutOptions, type LayoutPlan } from "../utils/canvas-auto-layout";
import { layoutBounds } from "../utils/canvas-layout-units";

const modes = { smart: "智能", grid: "网格", masonry: "瀑布流", flow: "按连线分层", row: "单行", column: "单列" };
const orders = { links: "上下游优先", source: "节点顺序", position: "从上到下、从左到右", name: "名称（数字自然排序）", area: "从大到小", shape: "横图、方图、竖图" };
const actions = { left: "左对齐", centerX: "水平居中", right: "右对齐", top: "顶对齐", centerY: "垂直居中", bottom: "底对齐", spaceX: "水平等间距", spaceY: "垂直等间距" };
const choices = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));

// 预览只画包围盒，不挂载图片节点、读取素材或改变真实视口。
function LayoutPreview({ plan }: { plan: LayoutPlan }) {
    const ref = useRef<HTMLCanvasElement>(null);
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    useLayoutEffect(() => {
        const canvas = ref.current;
        const ctx = canvas?.getContext("2d");
        if (!ctx || !canvas || !plan.boxes.length) return;
        const bounds = layoutBounds(plan.boxes);
        const k = Math.min((canvas.width - 52) / bounds.width, (canvas.height - 52) / bounds.height);
        const left = (canvas.width - bounds.width * k) / 2, top = (canvas.height - bounds.height * k) / 2;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = theme.node.label;
        for (const box of plan.boxes) {
            ctx.fillRect(left + (box.x - bounds.x) * k, top + (box.y - bounds.y) * k, Math.max(1, box.width * k - 1), Math.max(1, box.height * k - 1));
        }
    }, [plan, theme]);
    return (
        <div className="flex aspect-[4/3] items-center justify-center rounded-lg" style={{ background: theme.canvas.background }}>
            {plan.reason ? <p className="m-0 px-6 text-sm leading-6" role="status">{plan.reason}</p> : <canvas ref={ref} width={800} height={600} className="w-full" aria-label="排版位置示意图" />}
        </div>
    );
}

type Props = LayoutInput & { onClose: () => void; onApply: (plan: LayoutPlan, fit: boolean) => void };

export const CanvasLayoutDialog = memo(function CanvasLayoutDialog({ nodes, connections, hidden, selected, aspect, onClose, onApply }: Props) {
    const [options, setOptions] = useState<LayoutOptions>(() => useCanvasUiStore.getState().layoutOptions ?? defaultLayout);
    const [selection, setSelection] = useState(selected.size > 0);
    const [images, setImages] = useState(false);
    const [adjustment, setAdjustment] = useState<Adjustment>();
    const patch = (next: Partial<LayoutOptions>) => setOptions((current) => ({ ...current, ...next }));
    const plan = useMemo(() => planCanvasLayout({ nodes, connections, hidden, selected, aspect }, options, selection, images, adjustment),
        [nodes, connections, hidden, selected, aspect, options, selection, images, adjustment]);
    const apply = () => {
        if (plan.reason) return;
        useCanvasUiStore.setState({ layoutOptions: options });
        onApply(plan, options.fit);
    };
    const adjustableColumns = options.mode === "smart" || options.mode === "grid" || options.mode === "masonry";
    return (
        <Modal title="整理画布" open centered width={740} onCancel={onClose} onOk={apply} cancelText="取消" okText={plan.reason || plan.positions.size ? "应用排版" : "保存设置"} okButtonProps={{ disabled: Boolean(plan.reason) }}>
            <div className="thin-scrollbar grid max-h-[70dvh] gap-5 overflow-y-auto py-2 sm:grid-cols-2" data-canvas-no-zoom>
                <div className="space-y-3">
                    <Segmented block value={adjustment ? "adjust" : "layout"} options={[{ label: "自动排版", value: "layout" }, { label: "对齐和分布", value: "adjust" }]} onChange={(value) => setAdjustment(value === "adjust" ? "left" : undefined)} />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <Segmented value={selection || adjustment ? "selected" : "all"} disabled={Boolean(adjustment)} options={[{ label: `选中 ${selected.size}`, value: "selected", disabled: !selected.size }, { label: "全部", value: "all" }]} onChange={(value) => setSelection(value === "selected")} />
                        <Checkbox checked={images} onChange={(e) => setImages(e.target.checked)}>只排图片</Checkbox>
                    </div>
                    {adjustment ? (
                        <div className="grid grid-cols-6 gap-2">
                            {choices(actions).map(({ value, label }) => (
                                <Button key={value} className={value.startsWith("space") ? "col-span-3" : "col-span-2"} type={adjustment === value ? "primary" : "default"} aria-pressed={adjustment === value} onClick={() => setAdjustment(value as Adjustment)}>{label}</Button>
                            ))}
                        </div>
                    ) : (
                        <>
                            <div className="grid grid-cols-3 gap-2">
                                {choices(modes).map(({ value, label }) => (
                                    <Button key={value} type={options.mode === value ? "primary" : "default"} aria-pressed={options.mode === value} onClick={() => patch({ mode: value as LayoutOptions["mode"] })}>{label}</Button>
                                ))}
                            </div>
                            <div className="flex items-center gap-3">
                                <span>顺序</span>
                                <Select aria-label="排列顺序" className="min-w-0 flex-1" disabled={options.mode === "flow"} value={options.mode === "flow" ? "links" : options.order} options={choices(orders)} onChange={(order) => patch({ order: order as LayoutOptions["order"] })} />
                            </div>
                            {adjustableColumns ? (
                                <div className="flex items-center gap-3">
                                    <span>列数</span>
                                    <InputNumber aria-label="指定列数" className="!w-auto flex-1" min={1} max={128} precision={0} placeholder="自动" value={options.columns || null} onChange={(value) => patch({ columns: Number(value) || 0 })} />
                                    <Button disabled={!options.columns} onClick={() => patch({ columns: 0 })}>自动</Button>
                                </div>
                            ) : null}
                        </>
                    )}
                    <div className="flex items-center justify-between gap-2">
                        <span className="tabular-nums">间距 {options.gap}</span>
                        <Segmented size="small" options={[{ label: "紧凑", value: 28 }, { label: "标准", value: 64 }, { label: "宽松", value: 112 }]} value={options.gap} onChange={(gap) => patch({ gap: Number(gap) })} />
                    </div>
                    <Slider min={16} max={192} step={4} value={options.gap} onChange={(gap) => patch({ gap })} />
                    <div className="flex items-center justify-between gap-2">
                        <Checkbox checked={options.fit} onChange={(e) => patch({ fit: e.target.checked })}>整理后适应视野</Checkbox>
                        <Button type="text" size="small" onClick={() => { setOptions(defaultLayout); setSelection(selected.size > 0); setImages(false); setAdjustment(undefined); }}>恢复默认</Button>
                    </div>
                </div>
                <div className="space-y-2">
                    <LayoutPreview plan={plan} />
                    {!plan.reason ? (
                        <div className="flex flex-wrap justify-between gap-1 text-sm tabular-nums" role="status">
                            <strong>{plan.mode === "adjust" ? actions[adjustment!] : modes[plan.mode]}{plan.columns && plan.mode !== "flow" ? ` · ${plan.columns} 列` : ""}</strong>
                            <span>{plan.boxes.length} 个单元 · {plan.positions.size ? `移动 ${plan.positions.size} 个节点` : "位置不变"}</span>
                        </div>
                    ) : null}
                    <div className="space-y-1 text-xs leading-5 opacity-75">
                        {plan.grouped ? <div>组内选中一张也会整组移动，组内相对位置不变。</div> : null}
                        {images ? <div>含文字、视频等内容的混合组保持原位。</div> : null}
                        {plan.shifted ? <div>为避开其他节点，排版区域已整体移开。</div> : null}
                        {adjustment ? <div>按选区边界对齐或均分空隙。原空间不足时才按设定间距展开。</div> : options.mode === "flow" ? <div>按上下游从左到右分层，无连线的单元不动。</div> : null}
                        <div>示意图只显示参与整理的单元。应用后可用 Ctrl / ⌘ + Z 撤销移动。</div>
                    </div>
                </div>
            </div>
        </Modal>
    );
});
