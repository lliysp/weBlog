/**
 * weBlog · 角色状态主页
 *
 * 独立模块：解析 AI 回复里的 <wb-status>...</wb-status>，渲染成微博个人主页样式的
 * 状态卡。外观里「顶部胶囊入口」「尾部文字入口」两个开关互相独立，默认关闭。
 * 本文件只管状态栏自身；头像框/认证/会员/卡片背景/来源都复用角色装饰数据。
 */

const STATUS_STAT_FIELDS = [
    ['fans', '粉丝', 520],
    ['following', '关注', 1314],
    ['interactions', '转评赞', 99],
    ['reposts', '转发', 0],
    ['comments', '评论', 0],
    ['likes', '赞', 0],
];
const DEFAULT_STATUS_BG = '#f2f2f2';
const STATUS_ICON = {
    mind: '<svg viewBox="0 0 24 24"><path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5M9 12h6M9 16h6"/></svg>',
    place: '<svg viewBox="0 0 24 24"><path d="M12 21s6.5-6.1 6.5-11.1A6.5 6.5 0 0 0 5.5 9.9C5.5 14.9 12 21 12 21z"/><circle cx="12" cy="9.8" r="2.3"/></svg>',
    filter: '<svg viewBox="0 0 24 24"><path d="M4 7h16M7 12h10M10 17h4"/></svg>',
};

function textOf(value) {
    if (typeof value === 'string') return value.replace(/\r\n?/g, '\n').trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return '';
}

function normalizeStatus(value) {
    if (Array.isArray(value)) return value.map(textOf).filter(Boolean);
    const text = textOf(value);
    if (!text) return [];
    return text.split(/\s*[·•・|｜,，、/]\s*/).map(item => item.trim()).filter(Boolean);
}

function normalizeColor(value, fallback = DEFAULT_STATUS_BG) {
    const text = String(value ?? '').trim();
    return /^#[0-9a-f]{6}$/i.test(text) ? text.toLowerCase() : fallback;
}

function readableTextColor(hex) {
    const match = /^#([0-9a-f]{6})$/i.exec(hex || '');
    if (!match) return '#6b6b6b';
    const value = parseInt(match[1], 16);
    const r = (value >> 16) & 255;
    const g = (value >> 8) & 255;
    const b = value & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.56 ? '#ffffff' : '#6b6b6b';
}

/** 解析一个 <wb-status> 里的 JSON；mood 是旧字段，有的话并入 status。 */
export function parseStatusPayload(raw) {
    let source = String(raw ?? '').trim();
    if (!source) return null;
    source = source.replace(/^```(?:json|wb-status)?\s*/i, '').replace(/\s*```$/i, '').trim();
    let data = null;
    try {
        data = JSON.parse(source);
    } catch {
        const start = source.indexOf('{');
        const end = source.lastIndexOf('}');
        if (start < 0 || end <= start) return null;
        try {
            data = JSON.parse(source.slice(start, end + 1));
        } catch {
            return null;
        }
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;

    const status = normalizeStatus(data.status ?? data['状态'] ?? '');
    for (const mood of normalizeStatus(data.mood ?? data['心情'] ?? '')) {
        if (!status.includes(mood)) status.push(mood);
    }
    const parsed = {
        time: textOf(data.time ?? data['时间']),
        place: textOf(data.place ?? data['地点']),
        status,
        mind: textOf(data.mind ?? data['心理']),
        subtext: textOf(data.subtext ?? data['潜台词']),
    };
    if (!parsed.time && !parsed.place && !parsed.status.length && !parsed.mind && !parsed.subtext) return null;
    return parsed;
}

/** 取一段文本里最后一个合法的 <wb-status> 块。 */
export function parseStatusFromText(raw) {
    const source = String(raw ?? '');
    if (!source.includes('<wb-status')) return null;
    const re = /<wb-status[^>]*>([\s\S]*?)<\/wb-status>/gi;
    let found = null;
    let match;
    while ((match = re.exec(source))) {
        const parsed = parseStatusPayload(match[1]);
        if (parsed) found = parsed;
    }
    return found;
}

export function initStatusBar(deps) {
    const ctx = deps.getContext;
    const esc = deps.esc;
    const icons = deps.icons || {};
    const cards = new Map(); // mesid → 这一楼自己的状态卡（收起的文字入口 + 展开的完整主页）
    let openKey = null;
    let latestKey = null;
    let openScroll = null;
    let timer = 0;
    let formatterHooked = false;

    function statusStore() {
        const c = ctx();
        if (!c.extensionSettings || typeof c.extensionSettings !== 'object') c.extensionSettings = {};
        if (!c.extensionSettings.wb || typeof c.extensionSettings.wb !== 'object') c.extensionSettings.wb = {};
        const wb = c.extensionSettings.wb;
        if (!wb.statusDeco || typeof wb.statusDeco !== 'object') wb.statusDeco = {};
        return wb.statusDeco;
    }

    function normalizeStats(raw) {
        const out = {};
        for (const [key, , fallback] of STATUS_STAT_FIELDS) {
            const value = Number(raw?.[key]);
            out[key] = Number.isFinite(value) && value >= 0
                ? Math.min(999999999, Math.round(value))
                : fallback;
        }
        return out;
    }

    function statusDecorFor(decoKey) {
        const raw = decoKey ? statusStore()[decoKey] : null;
        return {
            cover: typeof raw?.cover === 'string' ? raw.cover : '',
            stats: normalizeStats(raw?.stats),
            statusBg: normalizeColor(raw?.statusBg),
        };
    }

    function isChat() {
        try {
            return Boolean(deps.isChat());
        } catch {
            return document.body.classList.contains('wb-chat');
        }
    }

    function switches() {
        const value = deps.getSwitches?.() || {};
        return { top: value.top === true, tail: value.tail === true };
    }

    function installDisplayHook() {
        if (formatterHooked) return;
        const formatter = ctx()?.messageFormatter;
        if (!formatter || typeof formatter.addHook !== 'function') return;
        formatterHooked = true;
        try {
            formatter.addHook((mes) => {
                if (!mes || !mes.includes('<wb-status')) return mes;
                return mes.replace(/<wb-status[^>]*>[\s\S]*?(?:<\/wb-status>|$)/gi, '');
            }, {
                stage: formatter.stage?.BEFORE_REGEX ?? 'beforeRegex',
                order: formatter.order?.EARLIEST ?? 0,
            });
        } catch (error) {
            formatterHooked = false;
            console.warn('[WB] 状态块显示过滤注册失败', error);
        }
    }

    function statusEntries() {
        const c = ctx();
        const chat = Array.isArray(c.chat) ? c.chat : [];
        const entries = [];
        for (let i = 0; i < chat.length; i += 1) {
            const message = chat[i];
            if (!message || message.is_user || message.is_system) continue;
            if (message.extra?.type === 'comment') continue;
            const raw = String(message.mes || '');
            if (!raw.includes('<wb-status')) continue;
            const parsed = parseStatusFromText(raw);
            if (parsed) entries.push({ mesid: i, key: String(i), message, data: parsed });
        }
        return entries;
    }

    function ownerFor(message) {
        const c = ctx();
        const characters = Array.isArray(c.characters) ? c.characters : [];
        const currentChar = c.characterId >= 0 ? characters[c.characterId] : null;
        let avatar = message?.original_avatar ? String(message.original_avatar) : '';
        if (!avatar && currentChar?.avatar) avatar = String(currentChar.avatar);
        let char = avatar ? characters.find(item => item?.avatar === avatar) : null;
        if (!char && message?.name) char = characters.find(item => item?.name === message.name) || null;
        if (!char) char = currentChar;
        let name = message && !message.is_user ? textOf(message.name) : '';
        if (!name) name = textOf(char?.name) || textOf(c.name2) || '角色';
        const decoKey = avatar || (c.groupId ? String(c.groupId) : '');
        return { avatar, name, decoKey };
    }

    function decorateFor(decoKey) {
        const raw = decoKey ? deps.charDeco(decoKey) : null;
        return {
            verify: raw?.verify || '',
            level: Number(raw?.level) || 0,
            vipStyle: raw?.vipStyle || 'gold',
            frame: raw?.frame || '',
            cardBg: raw?.cardBg || '',
            source: String(raw?.source || '').trim() || deps.defaultSource,
        };
    }

    function snapshotFor(entry) {
        const owner = ownerFor(entry.message);
        return {
            mesid: entry.mesid,
            key: entry.key,
            data: entry.data,
            owner,
            deco: decorateFor(owner.decoKey),
            statusDeco: statusDecorFor(owner.decoKey),
            switches: switches(),
        };
    }

    function setHidden(el, hidden) {
        if (el && Boolean(el.hidden) !== Boolean(hidden)) el.hidden = Boolean(hidden);
    }

    function avatarMarkup(snap, small = false) {
        const { owner, deco } = snap;
        const url = owner.avatar ? deps.avatarUrl(owner.avatar) : '';
        const initial = esc((owner.name || '?').slice(0, 1));
        const frame = deps.frameHtml(deco);
        const verify = deps.verifyBadge(deco.verify || '');
        const cls = `wb-st-avatar${small ? ' is-sm' : ''}${deco.frame ? ' has-frame' : ''}`;
        return `<span class="${cls}"><span class="wb-st-avatar-ph">${initial}</span>${url ? `<img src="${esc(url)}" alt="" onerror="this.remove()">` : ''}${frame}${verify}</span>`;
    }

    function renderHome(card) {
        if (!card?.root) return;
        const { data, owner, deco, statusDeco } = card;
        const stats = statusDeco.stats;
        const statusBg = statusDeco.statusBg;
        const statusFg = readableTextColor(statusBg);
        const statusList = data?.status || [];
        const statusText = statusList.length ? statusList.join(' · ') : '暂无状态';
        const mindText = data?.mind || '暂无心理';
        const placeText = data?.place || '暂无地点';
        const timeText = data?.time || '暂无时间';
        const subtextText = data?.subtext || '暂无潜台词';
        const nameClass = deco.level > 0 ? ' wb-vip-name' : '';
        const vip = deps.vipBadge(deco.level, deco.vipStyle);
        const coverSrc = statusDeco.cover || deco.cardBg;
        const cover = coverSrc ? `<img src="${esc(coverSrc)}" alt="" onerror="this.remove()">` : '';
        const chevron = icons.chevron || '<span>⌄</span>';
        const act = (icon, label, count) => `<span class="wb-st-act">${icon || ''}<span>${label} ${Number(count) || 0}</span></span>`;
        const missing = condition => condition ? '' : ' is-missing';

        card.root.innerHTML = `
            <div class="wb-st-cover">${cover}</div>
            <div class="wb-st-sheet">
                <div class="wb-st-head">
                    ${avatarMarkup(card)}
                    <div class="wb-st-head-info">
                        <div class="wb-st-name-row"><span class="wb-st-name${nameClass}">${esc(owner.name)}</span>${vip}</div>
                        <span class="wb-st-status-pill" style="background:${statusBg};color:${statusFg}"><span class="wb-st-status-text${missing(statusList.length)}">${esc(statusText)}</span></span>
                    </div>
                </div>
                <div class="wb-st-stats">
                    <span><b>${stats.fans}</b>粉丝</span>
                    <span><b>${stats.following}</b>关注</span>
                    <span><b>${stats.interactions}</b>转评赞</span>
                </div>
                <div class="wb-st-bio">
                    <div class="wb-st-bio-row">
                        <span class="wb-st-bio-ico">${STATUS_ICON.mind}</span>
                        <span class="wb-st-bio-key">心理</span>
                        <span class="wb-st-bio-val${missing(data?.mind)}">${esc(mindText)}</span>
                    </div>
                    <div class="wb-st-bio-row">
                        <span class="wb-st-bio-ico">${STATUS_ICON.place}</span>
                        <span class="wb-st-bio-key">地点</span>
                        <span class="wb-st-bio-val${missing(data?.place)}">${esc(placeText)}</span>
                    </div>
                </div>
                <div class="wb-st-tabs">
                    <span class="wb-st-tab">精选</span>
                    <span class="wb-st-tab is-on">微博</span>
                    <span class="wb-st-tab">超话</span>
                    <span class="wb-st-tab">相册</span>
                    <button type="button" class="wb-st-add" data-st="decor" aria-label="装饰状态栏" title="装饰状态栏">＋</button>
                </div>
                <div class="wb-st-filterbar">
                    <span>全部微博</span>
                    <span class="wb-st-filter">${STATUS_ICON.filter}筛选</span>
                </div>
                <article class="wb-st-post">
                    <div class="wb-st-post-head">
                        ${avatarMarkup(card, true)}
                        <div class="wb-st-post-id">
                            <div class="wb-st-post-name-row"><span class="wb-st-post-name${nameClass}">${esc(owner.name)}</span>${vip}</div>
                            <div class="wb-st-post-sub">
                                <span class="${missing(data?.time) ? 'is-missing' : ''}">${esc(timeText)}</span>
                                <span>来自 ${esc(deco.source)}</span>
                            </div>
                        </div>
                        <span class="wb-st-post-caret" aria-hidden="true">${chevron}</span>
                    </div>
                    <div class="wb-st-post-body${missing(data?.subtext)}">${esc(subtextText)}</div>
                    <div class="wb-st-post-actions">
                        ${act(icons.repost, '转发', stats.reposts)}
                        ${act(icons.comment, '评论', stats.comments)}
                        ${act(icons.like, '赞', stats.likes)}
                    </div>
                </article>
            </div>`;
    }

    function openStatusDecorPanel(owner) {
        if (!owner?.decoKey) return;
        const key = owner.decoKey;
        const view = statusDecorFor(key);
        document.getElementById('wb-decor')?.remove();
        const box = document.createElement('div');
        box.id = 'wb-decor';
        const nums = STATUS_STAT_FIELDS.map(([field, label]) =>
            `<label>${label}<input data-sd-num="${field}" type="number" min="0" max="999999999" inputmode="numeric" value="${view.stats[field]}"></label>`).join('');
        const cover = view.cover;
        box.innerHTML = `
            <div class="wb-sheet-mask" data-sd="cancel"></div>
            <div class="wb-sheet-panel">
                <div class="wb-sheet-title">装饰状态栏${owner.name ? ` · ${esc(owner.name)}` : ''}</div>
                <div class="wb-decor-sub">封面图</div>
                ${cover
                    ? `<div class="wb-decor-media">
                            <span class="wb-ph"><img src="${esc(cover)}" alt=""></span>
                            <div class="wb-decor-media-actions">
                                <button type="button" class="wb-decor-media-btn" data-sd="cover">更换</button>
                                <button type="button" class="wb-decor-media-btn is-danger" data-sd="coverdel">删除</button>
                            </div>
                       </div>`
                    : '<div class="wb-decor-grid"><button type="button" class="wb-decor-add" data-sd="cover" aria-label="上传封面图">＋</button></div>'}
                <div class="wb-decor-hint">只用于状态主页顶部封面；留空会回落到这个角色的卡片背景，再没有就是浅灰渐变</div>
                <div class="wb-decor-sub">状态</div>
                <label class="wb-decor-source">状态底色<button type="button" class="wb-st-color-btn" data-sd="statusbg" aria-label="选择状态底色" style="background:${view.statusBg}"></button></label>
                <div class="wb-decor-hint">状态胶囊不显示表情，只显示文字；底色跟状态胶囊走，字色按深浅自动切换</div>
                <div class="wb-decor-sub">数据</div>
                <div class="wb-decor-nums">${nums}</div>
                <div class="wb-decor-hint">粉丝 / 关注 / 转评赞显示在资料区；转发 / 评论 / 赞显示在潜台词微博底部。封面、底色和数字都按当前角色保存</div>
                <div class="wb-decor-actions">
                    <button type="button" class="wb-sheet-row is-cancel" data-sd="cancel">取消</button>
                    <button type="button" class="wb-sheet-row" data-sd="save">保存</button>
                </div>
            </div>`;
        document.body.appendChild(box);

        let busy = false;
        const savedState = () => {
            const record = statusStore()[key];
            return record && typeof record === 'object' ? JSON.parse(JSON.stringify(record)) : null;
        };
        const restoreRecord = before => {
            const dict = statusStore();
            if (before) dict[key] = before;
            else delete dict[key];
        };
        const reopen = () => {
            box.remove();
            sync(true);
            openStatusDecorPanel(owner);
        };

        box.addEventListener('click', async event => {
            const target = event.target instanceof Element ? event.target : null;
            if (!target) return;
            const action = target.closest('[data-sd]')?.dataset.sd;
            if (!action || busy) return;
            if (action === 'cancel') {
                box.remove();
                return;
            }
            if (action === 'statusbg') {
                deps.openColorPicker({
                    title: '状态底色',
                    value: view.statusBg,
                    onConfirm: async hex => {
                        if (busy) return;
                        busy = true;
                        try {
                            const before = savedState();
                            const record = before || {};
                            const nextColor = normalizeColor(hex, view.statusBg);
                            statusStore()[key] = {
                                ...record,
                                stats: normalizeStats(record.stats),
                                statusBg: nextColor,
                            };
                            const saved = await deps.saveSettingsConfirmed();
                            if (!saved) {
                                restoreRecord(before);
                                deps.toast('保存失败，请重试');
                                return;
                            }
                            reopen();
                            deps.toast('已更新');
                        } finally {
                            busy = false;
                        }
                    },
                });
                return;
            }
            if (action === 'save') {
                busy = true;
                try {
                    const before = savedState();
                    const record = before || {};
                    const inputs = Object.fromEntries([...box.querySelectorAll('[data-sd-num]')]
                        .map(input => [input.dataset.sdNum, input.value]));
                    const next = {
                        ...record,
                        stats: normalizeStats(inputs),
                        statusBg: normalizeColor(record.statusBg, view.statusBg),
                    };
                    if (!next.cover) delete next.cover;
                    statusStore()[key] = next;
                    const saved = await deps.saveSettingsConfirmed();
                    if (!saved) {
                        restoreRecord(before);
                        deps.toast('保存失败，请重试');
                        return;
                    }
                    box.remove();
                    sync(true);
                    deps.toast('已保存');
                } finally {
                    busy = false;
                }
                return;
            }
            if (action === 'cover') {
                busy = true;
                try {
                    const file = await deps.pickImageFile();
                    if (!file) return;
                    deps.toast('上传中…');
                    const url = await deps.uploadImage(file);
                    if (!url) return;
                    const before = savedState();
                    const record = before || {};
                    const oldCover = record.cover || '';
                    statusStore()[key] = {
                        ...record,
                        cover: url,
                        stats: normalizeStats(record.stats),
                        statusBg: normalizeColor(record.statusBg, view.statusBg),
                    };
                    const saved = await deps.saveSettingsConfirmed();
                    if (!saved) {
                        restoreRecord(before);
                        if (url && url !== oldCover) deps.queueDeletedImages(url, { trusted: true });
                        deps.toast('保存失败，请重试');
                        return;
                    }
                    if (oldCover && oldCover !== url) deps.queueDeletedImages(oldCover);
                    reopen();
                    deps.toast('已更新');
                } catch (error) {
                    console.warn('[WB] 状态栏封面上传失败', error);
                    deps.toast('封面上传失败，请重试');
                } finally {
                    busy = false;
                }
                return;
            }
            if (action === 'coverdel') {
                busy = true;
                try {
                    const before = savedState();
                    const oldCover = before?.cover || '';
                    if (!oldCover) return;
                    if (!(await deps.confirmSheet('确定删除状态栏封面？<br>删除后不可恢复。', '删除'))) return;
                    const next = {
                        ...before,
                        stats: normalizeStats(before.stats),
                        statusBg: normalizeColor(before.statusBg, view.statusBg),
                    };
                    delete next.cover;
                    statusStore()[key] = next;
                    const saved = await deps.saveSettingsConfirmed();
                    if (!saved) {
                        restoreRecord(before);
                        deps.toast('保存失败，请重试');
                        return;
                    }
                    deps.queueDeletedImages(oldCover);
                    reopen();
                    deps.toast('已删除');
                } finally {
                    busy = false;
                }
            }
        });
    }

    /** 一楼一张卡：每张都挂在对应 .mes 后面，收起的文字入口也是这一楼自己的 */
    function createCard(key) {
        const dock = document.createElement('div');
        dock.className = 'wb-st-dock';
        dock.dataset.wbStatusFor = key;
        const root = document.createElement('section');
        root.className = 'wb-st-home';
        root.hidden = true;
        root.setAttribute('aria-label', '角色状态主页');
        const tailBtn = document.createElement('button');
        tailBtn.type = 'button';
        tailBtn.className = 'wb-st-tail';
        tailBtn.hidden = true;
        const card = {
            key,
            mesid: Number(key),
            dock,
            root,
            tailBtn,
            owner: null,
            data: null,
            deco: null,
            statusDeco: null,
            snapKey: '',
        };
        root.addEventListener('click', event => {
            const target = event.target instanceof Element ? event.target : null;
            if (!target) return;
            if (target.closest('[data-st="decor"]') && card.owner?.decoKey) openStatusDecorPanel(card.owner);
        });
        tailBtn.addEventListener('click', () => toggleCard(key, 'tail'));
        dock.append(root, tailBtn);
        return card;
    }

    function attachCard(card, mesEl) {
        if (!mesEl?.parentElement) return;
        if (card.dock.parentElement !== mesEl.parentElement || card.dock.previousElementSibling !== mesEl) {
            mesEl.insertAdjacentElement('afterend', card.dock);
        }
    }

    function updateCardVisibility(card) {
        const sw = switches();
        const tailVisible = isChat() && sw.tail;
        const isOpen = openKey === card.key;
        setHidden(card.root, !isOpen);
        setHidden(card.tailBtn, !tailVisible);
        setHidden(card.dock, !isOpen && !tailVisible);
        if (!tailVisible) return;
        card.tailBtn.classList.toggle('is-open', isOpen);
        card.tailBtn.setAttribute('aria-expanded', String(isOpen));
        const label = isOpen ? '点击退出主页 ▾' : '点击进入主页 ▸';
        if (card.tailBtn.textContent !== label) card.tailBtn.textContent = label;
    }

    function restoreScrollIfClosed() {
        const restore = openScroll;
        openScroll = null;
        if (restore == null) return;
        const chatEl = document.getElementById('chat');
        if (!chatEl) return;
        requestAnimationFrame(() => {
            if (openKey) return;
            chatEl.scrollTo({ top: restore, behavior: 'auto' });
        });
    }

    function removeAllCards() {
        for (const card of cards.values()) card.dock.remove();
        cards.clear();
        openKey = null;
        openScroll = null;
        latestKey = null;
        document.body.classList.remove('wb-status-open', 'wb-status-tail-on');
    }

    function sync(force = false) {
        const sw = switches();
        const active = isChat() && (sw.top || sw.tail);
        if (!active) {
            removeAllCards();
            return;
        }
        const chat = document.getElementById('chat');
        const rendered = new Map();
        if (chat) {
            for (const el of chat.children) {
                if (!(el instanceof Element) || !el.classList.contains('mes')) continue;
                const id = el.getAttribute('mesid');
                if (id !== null) rendered.set(String(id), el);
            }
        }
        // 只处理当前聊天里已经渲染出来的楼层；每楼只解析自己的 <wb-status>，旧卡不会被新回复覆盖
        const entries = statusEntries().filter(entry => rendered.has(entry.key));
        const desired = new Map(entries.map(entry => [entry.key, entry]));
        latestKey = entries.length ? entries[entries.length - 1].key : null;
        const wanted = new Set(desired.keys());
        if (!sw.tail) {
            wanted.clear();
            if (latestKey && sw.top) wanted.add(latestKey);
        }
        if (openKey && !wanted.has(openKey)) {
            const oldCard = cards.get(openKey);
            openKey = null;
            openScroll = null;
            if (oldCard) setHidden(oldCard.root, true);
        }
        for (const [key, card] of [...cards]) {
            if (wanted.has(key)) continue;
            card.dock.remove();
            cards.delete(key);
        }
        for (const key of wanted) {
            const entry = desired.get(key);
            if (!entry) continue;
            const snap = snapshotFor(entry);
            const snapKey = JSON.stringify(snap);
            let card = cards.get(key);
            if (!card) {
                card = createCard(key);
                cards.set(key, card);
            }
            attachCard(card, rendered.get(key));
            const isOpen = openKey === key;
            if (force || card.snapKey !== snapKey) {
                card.mesid = snap.mesid;
                card.owner = snap.owner;
                card.data = snap.data;
                card.deco = snap.deco;
                card.statusDeco = snap.statusDeco;
                card.snapKey = snapKey;
                if (isOpen) renderHome(card);
            }
            updateCardVisibility(card);
        }
        document.body.classList.toggle('wb-status-open', Boolean(openKey));
        document.body.classList.toggle('wb-status-tail-on', sw.tail);
    }

    function schedule(delay = 140) {
        if (timer) return;
        timer = setTimeout(() => {
            timer = 0;
            sync();
        }, delay);
    }

    function scrollToCard(card) {
        requestAnimationFrame(() => {
            if (openKey !== card.key || !card.root.isConnected || card.root.hidden) return;
            const chatEl = document.getElementById('chat');
            if (!chatEl) return;
            const bar = document.getElementById('wb-chatbar');
            const barH = bar ? bar.getBoundingClientRect().height : 0;
            const top = chatEl.scrollTop + card.root.getBoundingClientRect().top - chatEl.getBoundingClientRect().top - barH - 6;
            chatEl.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
        });
    }

    function openCard(key) {
        const targetKey = String(key);
        const card = cards.get(targetKey);
        if (!card) return false;
        if (openKey === targetKey) return true;
        const prev = openKey ? cards.get(openKey) : null;
        if (!openKey) {
            const chatEl = document.getElementById('chat');
            openScroll = chatEl ? chatEl.scrollTop : null;
        }
        if (prev) updateCardVisibility(prev);
        openKey = targetKey;
        deps.onOpen?.();
        renderHome(card);
        updateCardVisibility(card);
        document.body.classList.add('wb-status-open');
        scrollToCard(card);
        return true;
    }

    function closeCard(key = openKey) {
        const targetKey = key != null ? String(key) : openKey;
        if (!openKey || targetKey !== openKey) return false;
        const card = cards.get(openKey);
        openKey = null;
        if (card) updateCardVisibility(card);
        document.body.classList.remove('wb-status-open');
        restoreScrollIfClosed();
        return true;
    }

    function toggleCard(key, via = 'tail') {
        if (!isChat()) return false;
        const sw = switches();
        if (via === 'capsule' && !sw.top) return false;
        if (via === 'tail' && !sw.tail) return false;
        const targetKey = String(key);
        if (!cards.has(targetKey)) return false;
        return openKey === targetKey ? closeCard(targetKey) : openCard(targetKey);
    }

    function toggleFromCapsule() {
        if (!isChat() || !switches().top) return false;
        sync();
        if (!latestKey || !cards.has(latestKey)) return false;
        return toggleCard(latestKey, 'capsule');
    }

    function closeHome() {
        return openKey != null ? closeCard(openKey) : false;
    }

    installDisplayHook();

    try {
        const c = ctx();
        const types = c.eventTypes || c.event_types || {};
        const source = c.eventSource;
        if (source && typeof source.on === 'function') {
            const refresh = () => schedule(90);
            for (const key of ['MESSAGE_RECEIVED', 'CHARACTER_MESSAGE_RENDERED', 'MESSAGE_SWIPED', 'MESSAGE_UPDATED', 'MESSAGE_EDITED', 'MESSAGE_DELETED', 'MESSAGE_SENT']) {
                if (types[key]) source.on(types[key], refresh);
            }
            if (types.CHAT_CHANGED) {
                source.on(types.CHAT_CHANGED, () => {
                    removeAllCards();
                    schedule(180);
                });
            }
        }
    } catch { /* 事件不可用时仍靠 DOM 观察器与 updateChat 刷新 */ }

    const chat = document.getElementById('chat');
    if (chat) {
        new MutationObserver(() => schedule(160)).observe(chat, {
            childList: true,
            subtree: true,
            characterData: true,
        });
    }

    return {
        sync,
        refresh: () => sync(true),
        closeHome,
        toggleFromCapsule,
        schedule,
        isOpen: () => openKey != null,
    };
}
