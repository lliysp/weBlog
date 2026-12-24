/**
 * weBlog · 角色状态主页
 *
 * 独立模块：解析 AI 回复里的 <wb-status>...</wb-status>，渲染成微博个人主页样式的
 * 状态卡。外观里「顶部胶囊入口」「尾部文字入口」两个开关互相独立，默认关闭。
 * 本文件只管状态栏自身；头像框/认证/会员/卡片背景/来源都复用角色装饰数据。
 */

const STATUS_STATS = { fans: 520, following: 1314, interactions: 99 };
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
    let root = null;
    let tailBtn = null;
    let open = false;
    let current = null;
    let lastKey = '';
    let timer = 0;
    let formatterHooked = false;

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

    function statusActive() {
        const sw = switches();
        return isChat() && (sw.top || sw.tail);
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

    function locateStatus() {
        const c = ctx();
        const chat = Array.isArray(c.chat) ? c.chat : [];
        let latestAi = null;
        let latestAiIndex = -1;
        for (let i = chat.length - 1; i >= 0; i -= 1) {
            const message = chat[i];
            if (!message || message.is_user || message.is_system) continue;
            if (!latestAi) {
                latestAi = message;
                latestAiIndex = i;
            }
            const raw = String(message.mes || '');
            if (!raw.includes('<wb-status')) continue;
            const parsed = parseStatusFromText(raw);
            if (parsed) return { data: parsed, message, index: i, latestAi };
        }
        return { data: null, message: latestAi, index: latestAiIndex, latestAi };
    }

    function ownerFor(located) {
        const c = ctx();
        const characters = Array.isArray(c.characters) ? c.characters : [];
        const currentChar = c.characterId >= 0 ? characters[c.characterId] : null;
        const message = located.message;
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

    function buildSnapshot() {
        const located = locateStatus();
        const owner = ownerFor(located);
        return {
            data: located.data,
            owner,
            deco: decorateFor(owner.decoKey),
            switches: switches(),
        };
    }

    function ensureDom() {
        const host = document.getElementById('sheld') || document.body;
        if (!root || !root.isConnected) {
            root?.remove();
            root = document.createElement('section');
            root.id = 'wb-status-home';
            root.className = 'wb-st-home';
            root.hidden = true;
            root.setAttribute('aria-label', '角色状态主页');
            root.addEventListener('click', event => {
                const target = event.target instanceof Element ? event.target : null;
                if (!target) return;
                if (target.closest('[data-st="back"]')) {
                    closeHome();
                    return;
                }
                if (target.closest('[data-st="decor"]')) {
                    const owner = current?.owner;
                    if (owner?.decoKey) deps.openCharDecor(owner.decoKey, owner.name);
                }
            });
            host.appendChild(root);
        }
        if (!tailBtn || !tailBtn.isConnected) {
            tailBtn?.remove();
            tailBtn = document.createElement('button');
            tailBtn.type = 'button';
            tailBtn.id = 'wb-status-tail';
            tailBtn.className = 'wb-st-tail';
            tailBtn.hidden = true;
            tailBtn.addEventListener('click', () => toggleFromTail());
            host.appendChild(tailBtn);
        }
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

    function renderHome() {
        if (!root || !current) return;
        const { data, owner, deco } = current;
        const statusList = data?.status || [];
        const statusText = statusList.length ? statusList.join(' · ') : '暂无状态';
        const mindText = data?.mind || '暂无心理';
        const placeText = data?.place || '暂无地点';
        const timeText = data?.time || '暂无时间';
        const subtextText = data?.subtext || '暂无潜台词';
        const nameClass = deco.level > 0 ? ' wb-vip-name' : '';
        const vip = deps.vipBadge(deco.level, deco.vipStyle);
        const cover = deco.cardBg ? `<img src="${esc(deco.cardBg)}" alt="" onerror="this.remove()">` : '';
        const plusIcon = icons.plus || '<span>⊕</span>';
        const chevron = icons.chevron || '<span>⌄</span>';
        const act = (icon, label) => `<span class="wb-st-act">${icon || ''}<span>${label}</span></span>`;
        const missing = condition => condition ? '' : ' is-missing';

        root.innerHTML = `
            <div class="wb-st-cover">${cover}
                <button type="button" class="wb-st-back" data-st="back" aria-label="退出主页">‹</button>
            </div>
            <div class="wb-st-sheet">
                <div class="wb-st-head">
                    ${avatarMarkup(current)}
                    <div class="wb-st-head-info">
                        <div class="wb-st-name-row"><span class="wb-st-name${nameClass}">${esc(owner.name)}</span>${vip}</div>
                        <span class="wb-st-status-pill${missing(statusList.length)}">${plusIcon}<span class="wb-st-status-text">${esc(statusText)}</span></span>
                    </div>
                </div>
                <div class="wb-st-stats">
                    <span><b>${STATUS_STATS.fans}</b>粉丝</span>
                    <span><b>${STATUS_STATS.following}</b>关注</span>
                    <span><b>${STATUS_STATS.interactions}</b>转评赞</span>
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
                    <button type="button" class="wb-st-add" data-st="decor" aria-label="编辑角色装饰" title="编辑角色装饰">＋</button>
                </div>
                <div class="wb-st-filterbar">
                    <span>全部微博</span>
                    <span class="wb-st-filter">${STATUS_ICON.filter}筛选</span>
                </div>
                <article class="wb-st-post">
                    <div class="wb-st-post-head">
                        ${avatarMarkup(current, true)}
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
                        ${act(icons.repost, '转发')}
                        ${act(icons.comment, '评论')}
                        ${act(icons.like, '赞')}
                    </div>
                </article>
            </div>`;
    }

    function updateTail() {
        if (!tailBtn) return;
        const sw = switches();
        const visible = isChat() && sw.tail;
        tailBtn.hidden = !visible;
        document.body.classList.toggle('wb-status-tail-on', visible);
        if (!visible) return;
        tailBtn.classList.toggle('is-open', open);
        tailBtn.setAttribute('aria-expanded', String(open));
        tailBtn.textContent = open ? '点击退出主页 ▾' : '点击进入主页 ▸';
    }

    function applyVisibility() {
        ensureDom();
        const active = statusActive();
        if (!active) {
            if (root) root.hidden = true;
            if (tailBtn) tailBtn.hidden = true;
            document.body.classList.remove('wb-status-open', 'wb-status-tail-on');
            return;
        }
        const sw = switches();
        if (root) root.hidden = !open;
        document.body.classList.toggle('wb-status-open', open);
        document.body.classList.toggle('wb-status-tail-on', sw.tail);
        updateTail();
    }

    function sync(force = false) {
        ensureDom();
        const sw = switches();
        const active = isChat() && (sw.top || sw.tail);
        if (!active) {
            open = false;
            current = null;
            lastKey = '';
            applyVisibility();
            return;
        }
        if (!isChat() && open) open = false;
        const snap = buildSnapshot();
        const key = JSON.stringify(snap);
        const changed = key !== lastKey;
        if (force || changed) {
            current = snap;
            lastKey = key;
            if (open) renderHome();
        }
        if (!current) current = snap;
        applyVisibility();
    }

    function schedule(delay = 140) {
        if (timer) return;
        timer = setTimeout(() => {
            timer = 0;
            sync();
        }, delay);
    }

    function openHome() {
        if (!statusActive()) return false;
        if (open) return true;
        sync();
        if (!current) return false;
        open = true;
        deps.onOpen?.();
        ensureDom();
        renderHome();
        if (root) {
            root.hidden = false;
            root.scrollTop = 0;
        }
        applyVisibility();
        return true;
    }

    function closeHome() {
        if (!open) return false;
        open = false;
        if (root) root.hidden = true;
        document.body.classList.remove('wb-status-open');
        updateTail();
        return true;
    }

    function toggleFromCapsule() {
        if (!isChat() || !switches().top) return false;
        return open ? closeHome() : openHome();
    }

    function toggleFromTail() {
        if (!isChat() || !switches().tail) return false;
        return open ? closeHome() : openHome();
    }

    installDisplayHook();
    ensureDom();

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
                    open = false;
                    if (root) root.hidden = true;
                    document.body.classList.remove('wb-status-open');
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
        openHome,
        closeHome,
        toggleFromCapsule,
        toggleFromTail,
        schedule,
        isOpen: () => open,
    };
}
