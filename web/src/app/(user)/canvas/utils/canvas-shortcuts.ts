// 弹窗可将焦点短暂留在 body；不能只看 event.target，也不能把已关闭的常驻弹窗算在内。
export function canvasKeyBlocked(event: KeyboardEvent) {
    if (event.defaultPrevented || event.isComposing || document.body.dataset.canvasFullscreenOpen) return true;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest("input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=textbox], [role=slider], .ant-modal-root, .ant-drawer, .ant-select, .ant-dropdown, .ant-popover, [data-canvas-agent-panel]")) return true;
    if (target?.closest("button, a, [role=button], [role=menu]") && (event.code === "Space" || event.key.startsWith("Arrow"))) return true;
    return Boolean(document.querySelector('.ant-modal-wrap:not([style*="display: none"]) [role="dialog"], .ant-drawer-open, [role="dialog"][aria-modal="true"]:not(.ant-modal)'));
}
