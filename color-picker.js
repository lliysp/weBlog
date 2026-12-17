// @ts-nocheck
/* ============================================================
 * weBlog · 自绘取色器（从 ST-Archive 移植）
 *
 * 色相条 + 明彩面 + 十六进制输入；不用 <input type="color">，
 * 避免安卓弹出系统三滑块对话框。
 *
 *   import { openColorPicker } from './color-picker.js';
 *   openColorPicker({ title: '首页对话名颜色', value: '#2b6cb0', onConfirm: (hex) => {…} });
 * ============================================================ */

function normalizeHex(value) {
    const raw = String(value || '').trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{3}$/.test(raw)) {
        return `#${raw.split('').map(ch => ch + ch).join('').toLowerCase()}`;
    }
    if (/^[0-9a-fA-F]{6}$/.test(raw)) return `#${raw.toLowerCase()}`;
    return '';
}

function hexToRgb(hex) {
    const raw = (normalizeHex(hex) || '#a45050').slice(1);
    return {
        r: parseInt(raw.slice(0, 2), 16),
        g: parseInt(raw.slice(2, 4), 16),
        b: parseInt(raw.slice(4, 6), 16),
    };
}

function hexToHsv(hex) {
    const { r, g, b } = hexToRgb(hex);
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const delta = max - min;

    let h = 0;
    if (delta !== 0) {
        if (max === rn) h = ((gn - bn) / delta) % 6;
        else if (max === gn) h = (bn - rn) / delta + 2;
        else h = (rn - gn) / delta + 4;
        h *= 60;
        if (h < 0) h += 360;
    }
    return { h, s: max === 0 ? 0 : delta / max, v: max };
}

function hsvToHex(h, s, v) {
    const sat = Math.min(1, Math.max(0, s));
    const val = Math.min(1, Math.max(0, v));
    const c = val * sat;
    const hp = (((h % 360) + 360) % 360) / 60;
    const x = c * (1 - Math.abs((hp % 2) - 1));
    const m = val - c;

    let r = 0;
    let g = 0;
    let b = 0;
    if (hp < 1) [r, g, b] = [c, x, 0];
    else if (hp < 2) [r, g, b] = [x, c, 0];
    else if (hp < 3) [r, g, b] = [0, c, x];
    else if (hp < 4) [r, g, b] = [0, x, c];
    else if (hp < 5) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];

    const to = (n) => Math.round((n + m) * 255).toString(16).padStart(2, '0');
    return `#${to(r)}${to(g)}${to(b)}`;
}

let dialogEl = null;
let refs = null;
let state = null;

function build() {
    if (dialogEl) return;

    const dialog = document.createElement('dialog');
    dialog.className = 'wb-cp-dialog';
    dialog.setAttribute('aria-label', '选择颜色');
    dialog.innerHTML = `
        <div class="wb-cp-card">
            <div class="wb-cp-title"></div>
            <div class="wb-cp-sv"><span class="wb-cp-sv-dot"></span></div>
            <div class="wb-cp-hue"><span class="wb-cp-hue-dot"></span></div>
            <div class="wb-cp-io">
                <span class="wb-cp-preview"></span>
                <input type="text" class="wb-cp-hex" maxlength="7" spellcheck="false"
                    autocomplete="off" aria-label="十六进制颜色">
            </div>
            <div class="wb-cp-actions">
                <button type="button" class="wb-cp-btn" data-act="cancel">取消</button>
                <button type="button" class="wb-cp-btn is-primary" data-act="ok">确定</button>
            </div>
        </div>
    `;
    document.body.appendChild(dialog);
    dialogEl = dialog;

    refs = {
        title: dialog.querySelector('.wb-cp-title'),
        sv: dialog.querySelector('.wb-cp-sv'),
        svDot: dialog.querySelector('.wb-cp-sv-dot'),
        hue: dialog.querySelector('.wb-cp-hue'),
        hueDot: dialog.querySelector('.wb-cp-hue-dot'),
        preview: dialog.querySelector('.wb-cp-preview'),
        hex: dialog.querySelector('.wb-cp-hex'),
    };

    const track = (el, handler) => {
        const run = (event) => {
            const rect = el.getBoundingClientRect();
            const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
            const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
            handler(x, y);
        };
        el.addEventListener('pointerdown', (event) => {
            if (!state) return;
            event.preventDefault();
            try { el.setPointerCapture(event.pointerId); } catch (error) { /* 老浏览器 */ }
            run(event);
        });
        el.addEventListener('pointermove', (event) => {
            if (!state) return;
            if (event.buttons === 0 && !el.hasPointerCapture?.(event.pointerId)) return;
            run(event);
        });
    };

    track(refs.sv, (x, y) => {
        state.hsv.s = x;
        state.hsv.v = 1 - y;
        sync();
    });
    track(refs.hue, (x) => {
        state.hsv.h = x * 360;
        sync();
    });

    refs.hex.addEventListener('input', () => {
        const hex = normalizeHex(refs.hex.value);
        if (!hex) return;
        state.hsv = hexToHsv(hex);
        sync({ keepHex: true });
    });

    dialog.querySelector('[data-act="cancel"]').addEventListener('click', () => close());
    dialog.querySelector('[data-act="ok"]').addEventListener('click', () => {
        const hex = state?.hex;
        const callback = state?.onConfirm;
        close();
        if (hex && typeof callback === 'function') callback(hex);
    });
    dialog.addEventListener('click', (event) => {
        if (event.target === dialog) close();
    });
    dialog.addEventListener('close', () => { state = null; });
}

function sync(options = {}) {
    if (!state) return;
    const { h, s, v } = state.hsv;
    const hex = hsvToHex(h, s, v);
    state.hex = hex;

    refs.sv.style.background = `linear-gradient(to top, #000, rgba(0, 0, 0, 0)), `
        + `linear-gradient(to right, #fff, ${hsvToHex(h, 1, 1)})`;
    refs.svDot.style.left = `${s * 100}%`;
    refs.svDot.style.top = `${(1 - v) * 100}%`;
    refs.hueDot.style.left = `${(h / 360) * 100}%`;
    refs.preview.style.background = hex;
    if (!options.keepHex) refs.hex.value = hex.toUpperCase();
}

function close() {
    if (!dialogEl) return;
    if (typeof dialogEl.close === 'function' && dialogEl.open) {
        try { dialogEl.close(); return; } catch (error) { /* 落到下面 */ }
    }
    dialogEl.removeAttribute('open');
    state = null;
}

/**
 * 打开取色器。
 * @param {{ title?: string, value?: string, onConfirm?: (hex: string) => void }} options
 */
export function openColorPicker(options = {}) {
    build();

    const value = normalizeHex(options.value) || '#a45050';
    state = {
        hsv: hexToHsv(value),
        hex: value,
        onConfirm: options.onConfirm,
    };

    refs.title.textContent = options.title || '选择颜色';
    sync();

    if (typeof dialogEl.showModal === 'function') {
        if (!dialogEl.open) {
            try { dialogEl.showModal(); } catch (error) { dialogEl.setAttribute('open', ''); }
        }
    } else {
        dialogEl.setAttribute('open', '');
    }
    return dialogEl;
}

export { normalizeHex as normalizePickerHex, hsvToHex, hexToHsv };
