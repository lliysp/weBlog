import { createOrEditCharacter, is_send_press as isSendPress, renameGroupOrCharacterChat, saveChatConditional, saveSettings, select_selected_character, setUserName, updateMessageBlock } from '../../../../script.js';
import { addTagsToEntity, removeTagFromEntity } from '../../../tags.js';
import { getUserAvatars, setUserAvatar } from '../../../personas.js';
import { openWorldInfoEditor, world_info } from '../../../world-info.js';
import { openGroupById } from '../../../group-chats.js';
import { getTokenCountAsync } from '../../../tokenizers.js';
import { saveBase64AsFile } from '../../../utils.js';
import { openColorPicker } from './color-picker.js';
import { initStatusBar } from './status.js';

/**
 * weBlog — 微博风竖屏皮肤
 * 命名空间：body.wb / #wb-app / .wb-* / extension_settings.wb
 *           chat_metadata.wb / message.extra.wb / IndexedDB wb-*
 *
 * 主要分段（按文件顺序）：
 *   图标 / 上下文 / 数据 / 收藏·提示 / 认证·会员标 / 页面渲染 / 菜单页 / 用户列表 /
 *   角色列表 / 菜单动作 / 设置世界书 / 群组 / 标签 / 原生抽屉转发 / 装饰 / 渲染·模式 /
 *   聊天页 / 外观 / 图片大图预览 / 转发消息菜单 / 版本切换 / 预设面板折叠
 *
 * 性能约定（2026-12-15）：聊天页重复刷新统一走 scheduleChatSync() 合并；
 * updateChat / decorateMessages / syncFootCounts / syncCardBgs 必须可以低成本重复调用，
 * 没变化就不要碰 DOM，也不要在循环里反复调 ctx() / charDeco()。
 */

const MOBILE_MQ = '(max-width: 768px)';
const FEED_MAX_DEFAULT = 20;
const FEED_MAX_MIN = 5;
const FEED_MAX_MAX = 100;
const FEED_CHIP_LIMIT = 6;
const DEFAULT_SOURCE = '微博轻享版';
// 酒馆原生系统消息的名字（script.js 的 systemUserName）；隐藏的普通楼层沿用角色/用户自己的名字
const NATIVE_SYSTEM_NAME = 'SillyTavern System';

const state = {
    chats: [],
    loading: false,
    loaded: false,
    filter: null,      // 按角色筛选（avatar / group id）
    tab: 'recommend',  // recommend | featured（精选 = 收藏的对话）
    view: 'feed',
    returnView: 'menu',   // 列表页的 ‹ 回到进列表前那一页（菜单）
    mounted: false,
    home: true,
    menuReturnChat: null,  // 从聊天页进菜单页时记下当前对话，菜单的 ‹ 才能回到聊天而不是首页
    returningChat: false,  // 正在从菜单页回聊天：ST 中间会闪一帧空对话，别借机切回首页
};

let statusBar = null;

// 菜单页：原生抽屉入口（角色挪到「推荐访问 → 查看全部」里了）
const MENU_ITEMS = [
    ['预设', 'ai-config-button', 'fa-sliders'],
    ['API 连接', 'sys-settings-button', 'fa-plug'],
    ['格式化', 'advanced-formatting-button', 'fa-font'],
    ['世界书', 'WI-SP-button', 'fa-globe'],
    ['用户设置', 'user-settings-button', 'fa-user-cog'],
    ['背景', 'backgrounds-button', 'fa-image'],
    ['扩展', 'extensions-settings-button', 'fa-cubes'],
    ['用户', 'people', 'fa-face-smile'],
];

// ---------------------------------------------------------------- 图标

const ICON = {
    // 转发：用户给的 SVG（E:\svg\转发.svg），实心路径，靠 .is-fill 走 fill 而不是 stroke
    repost: '<svg class="is-fill" viewBox="0 0 1024 1024"><path d="M832 250.352L468.215 612.354c-15.66 15.582-40.986 15.52-56.569-0.14-15.582-15.659-15.52-40.985 0.14-56.568L777.222 192H626c-22.091 0-40-17.909-40-40s17.909-40 40-40h174c61.856 0 112 50.144 112 112v174c0 22.091-17.909 40-40 40s-40-17.909-40-40V250.352z m0 339.909c0-22.092 17.909-40 40-40s40 17.908 40 40V800c0 61.856-50.144 112-112 112H224c-61.856 0-112-50.144-112-112V224c0-61.856 50.144-112 112-112h209.74c22.09 0 40 17.909 40 40s-17.91 40-40 40H224c-17.673 0-32 14.327-32 32v576c0 17.673 14.327 32 32 32h576c17.673 0 32-14.327 32-32V590.26z"/></svg>',
    comment: '<svg viewBox="0 0 24 24"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.9-.9L3 20.5l1.4-4.1A8.4 8.4 0 0 1 3.6 11.5a8.4 8.4 0 0 1 8.4-8.4h.6a8.4 8.4 0 0 1 8.4 8.4z"/></svg>',
    like: '<svg viewBox="0 0 24 24"><path d="M7 21V9l5-6 1.2 1.2a3 3 0 0 1 .7 2.6L13 9h5.5a2.5 2.5 0 0 1 2.4 3.1l-1.4 6.5A2.5 2.5 0 0 1 17 21z"/><path d="M7 9H4v12h3"/></svg>',
    search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>',
    chevron: '<svg viewBox="0 0 24 24"><path d="M7 10l5 5 5-5"/></svg>',
    up: '<svg viewBox="0 0 24 24"><path d="M7 14l5-5 5 5"/></svg>',
    copy: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg>',
    pen: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/></svg>',
    menu: '<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
    // 底部评论栏：分享（三个节点）/ 带星星的评论气泡（照用户给的图）
    share: '<svg viewBox="0 0 24 24"><circle cx="6" cy="12" r="2.4"/><circle cx="17" cy="5.8" r="2.4"/><circle cx="17" cy="18.2" r="2.4"/><path d="M8.2 10.9l6.6-3.8M8.2 13.1l6.6 3.8"/></svg>',
    stop: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><rect x="9" y="9" width="6" height="6" rx="1"/></svg>',
    sparkComment: '<svg viewBox="0 0 24 24"><path d="M4 5.5h11.5a2 2 0 0 1 2 2v6.6a2 2 0 0 1-2 2H9.2L5 19.2v-3.1H4a2 2 0 0 1-2-2V7.5a2 2 0 0 1 2-2z"/><path d="M19.6 2.6l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7z"/></svg>',
    emoji: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M8.5 14.5a4 4 0 0 0 7 0"/><circle cx="9" cy="10" r=".6" fill="currentColor"/><circle cx="15" cy="10" r=".6" fill="currentColor"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 8.5v7M8.5 12h7"/></svg>',
    wand: '<svg viewBox="0 0 24 24"><path d="M15 4l1.2 2.8L19 8l-2.8 1.2L15 12l-1.2-2.8L11 8l2.8-1.2z"/><path d="M4 20l7-7"/><path d="M18 15l.7 1.6 1.6.7-1.6.7L18 19.6l-.7-1.6-1.6-.7 1.6-.7z"/></svg>',
    // 外观：用户给的 E:\svg\主题_o.svg（四角星），实心路径
    look: '<svg class="is-fill" viewBox="0 0 1024 1024"><path d="M507.733333 529.066667l76.8 136.533333 115.2-106.666667 153.6-34.133333L789.333333 384l17.066667-153.6-153.6 17.066667L512 183.466667l-34.133333 153.6-106.666667 115.2 136.533333 76.8z m-46.933333 21.333333l-157.866667-89.6 132.266667-145.066667 42.666667-192 179.2 81.066667 196.266666-25.6-21.333333 196.266667 81.066667 179.2-192 42.666666-145.066667 132.266667-85.333333-149.333333-281.6 281.6-29.866667-29.866667 281.6-281.6z" fill="currentColor"></path></svg>',
    crown: '<svg viewBox="0 0 1138 1024"><path d="M186.997713 866.592817L96.433117 325.992722l245.184301 204.225439 224.932418-358.162496 200.641538 358.219383 275.334574-204.282326-83.965668 540.600095H186.997713zM60.821662 269.503625a59.902336 59.902336 0 1 1 0-119.747785 59.902336 59.902336 0 0 1 0 119.747785zM569.8493 119.776228A59.902336 59.902336 0 1 1 569.8493 0.028444a59.902336 59.902336 0 0 1 0 119.747784z m508.970751 149.727397a59.902336 59.902336 0 1 1 0-119.747785 59.902336 59.902336 0 0 1 0 119.747785zM213.279649 1001.984612a28.443654 28.443654 0 1 1 0-56.887309h720.193328a28.443654 28.443654 0 0 1 0 56.887309H213.222762z"/></svg>',
};

// ---------------------------------------------------------------- 上下文

function ctx() {
    return SillyTavern.getContext();
}

function isMobile() {
    return window.matchMedia(MOBILE_MQ).matches;
}

/** 手机地址栏会吃掉 100vh：用 visualViewport 量真实可见高度写进 --wb-vh */
let lastViewportHeight = 0;
let viewportRaf = 0;
let editRevealTimer = 0;
let editRevealQuickTimer = 0;
function updateViewportHeight() {
    if (viewportRaf) return;
    viewportRaf = requestAnimationFrame(() => {
        viewportRaf = 0;
        const height = Math.round(window.visualViewport?.height || window.innerHeight);
        if (height > 0 && height !== lastViewportHeight) {
            lastViewportHeight = height;
            document.body.style.setProperty('--wb-vh', `${height}px`);
            // 只有键盘/地址栏真的改变了可视高度才需要把编辑框滚回视野；visualViewport.scroll 不反复排任务
            if (document.getElementById('chat')?.classList.contains('wb-editing-floor')) scheduleEditReveal();
        }
    });
}

function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[ch]));
}

// ---------------------------------------------------------------- 数据

function chatKey(item) {
    const owner = item.group ? `g:${item.group}` : `c:${item.avatar}`;
    return `${owner}::${item.chatId}`;
}

/** 原生自动命名 2026-11-11@14h13m06s735ms 直接显示太丑 */
function prettyName(chatId) {
    const match = String(chatId).match(/^(\d{4})-(\d{2})-(\d{2})@/);
    return match ? `新对话 · ${match[2]}-${match[3]}` : String(chatId);
}

function formatDate(value) {
    if (!value) return '最近对话';
    const then = new Date(value);
    if (Number.isNaN(then.getTime())) return '最近对话';
    const diff = Date.now() - then.getTime();
    const minute = 60 * 1000;
    const hour = 60 * minute;
    const day = 24 * hour;
    if (diff < 5 * minute) return '刚刚';
    if (diff < hour) return `${Math.floor(diff / minute)} 分钟前`;
    if (diff < day) return `${Math.floor(diff / hour)} 小时前`;
    if (diff < 2 * day) return '昨天';
    if (diff < 7 * day) return `${Math.floor(diff / day)} 天前`;
    const pad = n => String(n).padStart(2, '0');
    const sameYear = then.getFullYear() === new Date().getFullYear();
    return sameYear ? `${pad(then.getMonth() + 1)}-${pad(then.getDate())}` : `${then.getFullYear()}-${pad(then.getMonth() + 1)}-${pad(then.getDate())}`;
}

function avatarUrl(avatar) {
    if (!avatar || avatar === 'none') return '';
    return `/thumbnail?type=avatar&file=${encodeURIComponent(avatar)}`;
}

function cleanPreview(value) {
    const text = String(value || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\*\*|__|~~/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    // 酒馆对空存档返回 [The message is empty]
    if (!text || /^\[[^\]]*\]$/.test(text)) return '';
    return text;
}

function normalize(raw) {
    const c = ctx();
    const characters = Array.isArray(c.characters) ? c.characters : [];
    const groups = Array.isArray(c.groups) ? c.groups : [];
    const character = raw.avatar ? characters.find(x => x.avatar === raw.avatar) : null;
    const group = raw.group ? groups.find(x => x.id === raw.group) : null;
    if (!character && !group) return null;

    const chatId = String(raw.file_name || '').replace(/\.jsonl$/i, '');
    const lastMes = typeof raw.last_mes === 'number' ? raw.last_mes : (Date.parse(String(raw.last_mes || '')) || 0);

    return {
        key: chatKey({ ...raw, chatId }),
        file: raw.file_name,
        chatId,
        chatName: prettyName(chatId),
        name: character?.name || group?.name || '未知',
        avatar: raw.avatar || '',
        group: raw.group || '',
        isGroup: Boolean(group),
        thumb: character ? avatarUrl(character.avatar) : '',
        lastMes,
        dateText: formatDate(lastMes),
        items: Number(raw.chat_items) || 0,
        preview: cleanPreview(raw.mes),
    };
}

async function loadChats() {
    const c = ctx();
    const response = await fetch('/api/chats/recent', {
        method: 'POST',
        headers: c.getRequestHeaders(),
        body: JSON.stringify({ max: feedLimit(), pinned: [] }),
        cache: 'no-cache',
    });
    if (!response.ok) throw new Error(`recent chats ${response.status}`);
    const list = await response.json();
    if (!Array.isArray(list)) return [];
    return list.map(normalize).filter(Boolean).sort((a, b) => b.lastMes - a.lastMes);
}

/** 首页一次加载多少条最近对话（用户可在菜单页「外观」里改） */
function feedLimit() {
    const value = Number(lookStore().feedMax);
    return Number.isFinite(value)
        ? Math.max(FEED_MAX_MIN, Math.min(FEED_MAX_MAX, Math.round(value)))
        : FEED_MAX_DEFAULT;
}

let refreshLoop = null;
let refreshAgain = false;

/** 拉取最近对话。加载中进行的新请求不丢弃：强制刷新会排队，等当前请求结束后再拉一轮。
 *  重命名/删除后的 await refresh(true) 因此一定等到一轮在本次调用之后发起的加载完成。 */
function refresh(force = false) {
    if (refreshLoop) {
        if (force) refreshAgain = true;
        return refreshLoop;
    }
    const run = async () => {
        let currentForce = force;
        while (true) {
            refreshAgain = false;
            state.loading = true;
            if (!state.loaded || currentForce) renderFeed();
            try {
                state.chats = await loadChats();
                state.loaded = true;
            } catch (error) {
                console.warn('[WB] 拉取对话失败', error);
                state.chats = [];
            } finally {
                state.loading = false;
                renderFeed();
                syncProfileStatsDom();
            }
            if (!refreshAgain) break;
            currentForce = true;
        }
    };
    refreshLoop = run().finally(() => {
        refreshLoop = null;
        // 极端时序：在 finally 排队期间又有人要求强制刷新
        if (refreshAgain) {
            refreshAgain = false;
            void refresh(true);
        }
    });
    return refreshLoop;
}

// ---------------------------------------------------------------- 收藏 / 提示

function wbSettings() {
    const c = ctx();
    if (!c.extensionSettings.wb || typeof c.extensionSettings.wb !== 'object') c.extensionSettings.wb = {};
    const store = c.extensionSettings.wb;
    if (!store.favorites || typeof store.favorites !== 'object') store.favorites = {};
    if (!store.groupFollowing || typeof store.groupFollowing !== 'object') store.groupFollowing = {};
    if (!store.cards || typeof store.cards !== 'object') store.cards = {};
    return store;
}

/** 对话被删除（或所属角色/群组被删除）后，清掉按 chat key 存的收藏与卡片装饰 */
function purgeChatDecorKeys(store, predicate) {
    for (const field of ['favorites', 'cards']) {
        const map = store[field];
        if (!map || typeof map !== 'object') continue;
        for (const key of Object.keys(map)) {
            if (predicate(key)) delete map[key];
        }
    }
}

function isFav(item, store = wbSettings()) {
    return Boolean(store.favorites[item.key]);
}

function toggleFav(item) {
    const store = wbSettings();
    if (store.favorites[item.key]) delete store.favorites[item.key];
    else store.favorites[item.key] = Date.now();
    try { ctx().saveSettingsDebounced(); } catch { /* 忽略 */ }
}

function isGroupFollowed(groupId, store = wbSettings()) {
    return Boolean(store.groupFollowing?.[groupId]);
}

function toggleGroupFollow(groupId) {
    if (!groupId) return;
    const store = wbSettings();
    if (store.groupFollowing[groupId]) delete store.groupFollowing[groupId];
    else store.groupFollowing[groupId] = Date.now();
    try { ctx().saveSettingsDebounced(); } catch { /* 忽略 */ }
    if (state.view === 'feed') renderFeed();
}

function toast(message) {
    let node = document.getElementById('wb-toast');
    if (!node) {
        node = document.createElement('div');
        node.id = 'wb-toast';
        document.body.appendChild(node);
    }
    node.textContent = message;
    node.classList.add('is-on');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => node.classList.remove('is-on'), 1600);
}

// ---------------------------------------------------------------- 上次停留的页面（聊天 / 推荐 / 精选）

const UI_STATE_KEY = 'wb.ui.v1';
let restoringUi = true;   // 启动恢复完成前别把「上次页面」盖成首页
let restoreCancelled = false;
let bootChatHold = false; // 上次停在聊天：启动时先盖住首页，等对话打开再露出来
let lastUiJson = '';

function readUiState() {
    try {
        const raw = localStorage.getItem(UI_STATE_KEY);
        if (!raw) return null;
        const data = JSON.parse(raw);
        return data && typeof data === 'object' ? data : null;
    } catch {
        return null;
    }
}

/** 当前对话的标识；关对话时拿不到 chatId 就返回 null */
function currentChatUi() {
    const c = ctx();
    const chatId = String(c.getCurrentChatId?.() || c.chatId || '');
    if (!chatId) return null;
    const isGroup = Boolean(c.groupId);
    const group = isGroup ? String(c.groupId) : '';
    const avatar = isGroup ? '' : String(c.characters?.[c.characterId]?.avatar || '');
    return {
        key: chatKey({ avatar, group, chatId }),
        chatId,
        avatar,
        group,
        isGroup,
    };
}

/** 记住当前页面；tab 一起记，从聊天返回首页时还是离开前那个 tab */
function persistUiPage(page, extra = {}) {
    if (restoringUi) return;
    const data = { page, tab: state.tab, ...extra };
    const json = JSON.stringify(data);
    if (json === lastUiJson) return;
    lastUiJson = json;
    try { localStorage.setItem(UI_STATE_KEY, json); } catch { /* 忽略 */ }
}

/** 启动恢复还没结束用户就动手了：放弃恢复，以用户当前操作为准 */
function cancelUiRestore() {
    if (!restoringUi) return;
    restoringUi = false;
    restoreCancelled = true;
    releaseBootChatHold();
}

/** 启动恢复：找上次打开的对话；不在最近 40 条里时再确认对话文件还在 */
async function findRestoreChat(wanted) {
    if (!wanted || typeof wanted.chatId !== 'string' || !wanted.chatId) return null;
    const inList = state.chats.find(chat => chat.key === wanted.key)
        || state.chats.find(chat => chat.chatId === wanted.chatId
            && (wanted.isGroup
                ? chat.isGroup && String(chat.group) === String(wanted.group)
                : !chat.isGroup && chat.avatar === wanted.avatar));
    if (inList) return inList;
    if (wanted.isGroup) {
        const group = (ctx().groups || []).find(g => String(g.id) === String(wanted.group));
        if (!group || !Array.isArray(group.chats) || !group.chats.includes(wanted.chatId)) return null;
    } else {
        try {
            const response = await fetch('/api/characters/chats', {
                method: 'POST',
                headers: ctx().getRequestHeaders(),
                body: JSON.stringify({ avatar_url: wanted.avatar, simple: true }),
            });
            if (!response.ok) return null;
            const list = await response.json();
            if (!Array.isArray(list)) return null;
            if (!list.some(item => String(item?.file_id || '').replace(/\.jsonl$/i, '') === wanted.chatId)) return null;
        } catch {
            return null;
        }
    }
    return {
        key: wanted.key || chatKey({ avatar: wanted.avatar, group: wanted.group, chatId: wanted.chatId }),
        chatId: wanted.chatId,
        avatar: wanted.avatar || '',
        group: wanted.group || '',
        isGroup: Boolean(wanted.isGroup),
    };
}

/** ST 初始化完了会发 APP_READY；在那之前 getCharacters 还没回来，openChat 会直接判找不到角色 */
function waitForAppReady() {
    return new Promise(resolve => {
        let done = false;
        const finish = () => {
            if (done) return;
            done = true;
            resolve();
        };
        try {
            const c = ctx();
            c.eventSource.once(c.eventTypes.APP_READY, finish);
        } catch {
            finish();
            return;
        }
        // 正常情况扩展在 APP_READY 之前就加载好了；这里只防极端情况卡死
        setTimeout(finish, 8000);
    });
}

/** 等目标角色 / 群组出现在 ST 的列表里（getCharacters 是异步的） */
async function waitForRestoreTarget(item, timeout = 8000) {
    const started = performance.now();
    while (performance.now() - started < timeout) {
        const c = ctx();
        if (item.isGroup) {
            if ((c.groups || []).some(g => String(g.id) === String(item.group))) return true;
        } else {
            const chars = c.characters || [];
            if (chars.some(ch => ch.avatar === item.avatar)) return true;
            // 角色列表已经拉完还没这个角色：不用干等超时
            if (chars.length > 0) return false;
        }
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    return false;
}

/** 启动时恢复上次页面：聊天（同一个对话）/ 推荐 / 精选 */
async function restoreLastUi(saved, appReady) {
    const savedChat = saved?.page === 'chat' ? saved.chat : null;
    // mount() 里的 setView('feed') 会触发一轮 refresh；等它把对话列表拉完时，
    // 同时等 ST 把角色/群组加载完，两个异步等待并行，恢复聊天能早一点开始
    const targetReadyPromise = savedChat ? waitForRestoreTarget(savedChat) : null;
    const started = performance.now();
    while (state.loading && performance.now() - started < 8000) {
        await new Promise(resolve => setTimeout(resolve, 50));
    }
    if (restoreCancelled) return;

    let restoredChat = false;
    if (savedChat && state.loaded) {
        const [targetReady] = await Promise.all([targetReadyPromise, appReady]);
        if (restoreCancelled) return;
        if (targetReady) {
            const item = await findRestoreChat(savedChat);
            if (item) {
                await openChat(item);
                if (restoreCancelled) return;
                const c = ctx();
                restoredChat = document.body.classList.contains('wb-chat')
                    && String(c.chatId || '') === String(item.chatId);
            }
        }
    }
    if (restoreCancelled) return;

    restoringUi = false;
    releaseBootChatHold();
    if (restoredChat) {
        const chat = currentChatUi();
        persistUiPage('chat', chat ? { chat } : {});
    } else if (savedChat && !state.loaded) {
        // 对话列表没拉到（网络失败）：留着上次记录，下次刷新还能再试
    } else if (document.body.classList.contains('wb-chat')) {
        // 没找到上次的对话，但酒馆自己开了别的对话：按当前页面记
        const chat = currentChatUi();
        if (chat) persistUiPage('chat', { chat });
        else persistUiPage('feed');
    } else {
        persistUiPage('feed');
    }
}


// ---------------------------------------------------------------- 认证 / 会员标
//
// 两处都只在这里定义，别的地方一律调 verifyBadge() / vipBadge()：
//   认证 V：按类型区分颜色（黄/蓝/金/红），类型名就是 data-v 的值
//   会员：按「样式（配色）× 等级（1–10，罗马数字）」组合
// 以后加一种 V 或一种会员配色，只往这两张表里加一行，卡片/消息/主页同时生效。

const VERIFY_TYPES = {
    none: { label: '' },
    yellow: { label: 'V', color: '#ffb400' },
    blue: { label: 'V', color: '#3d9ef7' },
    gold: { label: 'V', color: '#d9a300' },
    red: { label: 'V', color: '#f25d5d' },
};

const VIP_STYLES = {
    gold: { crownFill: '#2f2f38', crownStroke: '#f3bf37', ribbon: '#ffcf4a', edge: '#f0a000', text: '#cf2f1f' },
    silver: { crownFill: '#33383f', crownStroke: '#cfd8e3', ribbon: '#e2e8f0', edge: '#a9b6c6', text: '#5b6673' },
    red: { crownFill: '#3a2323', crownStroke: '#f0a0a0', ribbon: '#ff9b8f', edge: '#e06455', text: '#7a1f14' },
};

const VIP_ROMAN = ['', 'Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ', 'Ⅶ', 'Ⅷ', 'Ⅸ', 'Ⅹ'];
const VIP_MAX = VIP_ROMAN.length - 1;

// 装饰面板里的显示名（数据里存的永远是上面两张表的键）
const VERIFY_LABEL = { none: '无', yellow: '黄V', blue: '蓝V', gold: '金V', red: '红V' };
const VIP_LABEL = { gold: '金', silver: '银', red: '红' };

/** 认证 V：type 取 VERIFY_TYPES 的键；没传/没设就什么都不画（不能默认黄V） */
function verifyBadge(type = '') {
    const conf = VERIFY_TYPES[type];
    if (!conf || !conf.label) return '';
    return `<span class="wb-badge" data-v="${esc(type)}">${conf.label}</span>`;
}

/** 会员标：皇冠压缎带，level 1–10，style 取 VIP_STYLES 的键 */
function vipBadge(level = 2, style = 'gold') {
    const lv = Number(level);
    if (!Number.isInteger(lv) || lv < 1 || lv > VIP_MAX) return '';
    const styleKey = VIP_STYLES[style] ? style : 'gold';
    const s = VIP_STYLES[styleKey];
    const roman = VIP_ROMAN[lv];
    const svg = `<svg class="wb-vip-ribbon" viewBox="0 0 50 18" aria-hidden="true">
        <path d="M16.7 3.4h28.5l3.4 5.2-3.4 5.2H14.36z" fill="${s.ribbon}"/>
        <path d="M16.7 3.4h28.5l3.4 5.2-3.4 5.2H14.36" fill="none" stroke="${s.edge}" stroke-width=".8" stroke-linejoin="round"/>
        <text x="31" y="11.5" text-anchor="middle" font-size="9.4" font-weight="700"
              font-family="Georgia, 'Times New Roman', serif" fill="${s.text}">${roman}</text>
    </svg>`;
    return `<span class="wb-vip" data-style="${esc(styleKey)}"><span class="wb-vip-crown" style="--wb-crown-fill:${s.crownFill};--wb-crown-stroke:${s.crownStroke}">${ICON.crown}</span>${svg}</span>`;
}

/** 角色装饰：按角色 avatar 存，首页卡 / 推荐访问 / 聊天页共用同一份 */
function charDeco(avatar, store = wbSettings()) {
    const key = String(avatar || '');
    // 空 id（还没确定当前 persona / 分组）不要写进 store，否则会多出一个 "" 的脏 key
    if (!key) return { verify: '', level: 0, vipStyle: 'gold' };
    if (!store.chars || typeof store.chars !== 'object') store.chars = {};
    if (!store.chars[key] || typeof store.chars[key] !== 'object') store.chars[key] = {};
    const deco = store.chars[key];
    if (deco.verify !== undefined && !VERIFY_TYPES[deco.verify]) delete deco.verify;
    if (typeof deco.cardBg !== 'string') deco.cardBg = '';
    if (typeof deco.frame !== 'string') deco.frame = '';
    if (typeof deco.source !== 'string') deco.source = '';
    const lv = Number(deco.level);
    deco.level = Number.isInteger(lv) && lv >= 0 && lv <= VIP_MAX ? lv : 0;
    if (!VIP_STYLES[deco.vipStyle]) deco.vipStyle = 'gold';
    return deco;
}

/** 角色装饰面板：认证 / 会员等级 / 会员配色（三处头像共用） */
function openCharDecor(avatar, label = '') {
    document.getElementById('wb-decor')?.remove();
    const deco = charDeco(avatar);
    const box = document.createElement('div');
    box.id = 'wb-decor';
    box.innerHTML = `
        <div class="wb-sheet-mask" data-cd="cancel"></div>
        <div class="wb-sheet-panel">
            <div class="wb-sheet-title">装饰角色${label ? ` · ${esc(label)}` : ''}</div>
            <div class="wb-decor-nums">
                <label>认证<select data-cd-select="verify">${['', ...Object.keys(VERIFY_TYPES).filter(k => k !== 'none')].map(key =>
                    `<option value="${key}" ${(deco.verify || '') === key ? 'selected' : ''}>${key ? (VERIFY_LABEL[key] || key) : '无'}</option>`).join('')}</select></label>
                <label>等级<input data-cd-level type="number" min="0" max="${VIP_MAX}" inputmode="numeric" value="${deco.level}"></label>
                <label>会员<select data-cd-select="vipStyle">${Object.keys(VIP_STYLES).map(key =>
                    `<option value="${key}" ${deco.vipStyle === key ? 'selected' : ''}>${VIP_LABEL[key] || key}</option>`).join('')}</select></label>
            </div>
            <div class="wb-decor-hint">等级 0 = 不显示会员标</div>
            <label class="wb-decor-source">来自<input data-cd-source value="${esc(deco.source || '')}" placeholder="${DEFAULT_SOURCE}" maxlength="20"></label>
            <div class="wb-decor-hint">这个角色所有聊天卡片的默认来源；留空显示「${DEFAULT_SOURCE}」。卡片自己的「来自」优先</div>
            <div class="wb-decor-sub">卡片背景</div>
            ${deco.cardBg
                ? `<div class="wb-decor-media">
                        <span class="wb-ph"><img src="${esc(deco.cardBg)}" alt=""></span>
                        <div class="wb-decor-media-actions">
                            <button class="wb-decor-media-btn" data-cd="cardbg">更换</button>
                            <button class="wb-decor-media-btn is-danger" data-cd="cardbgdel">删除</button>
                        </div>
                   </div>`
                : '<div class="wb-decor-grid"><button class="wb-decor-add" data-cd="cardbg">＋</button></div>'}
            <div class="wb-decor-hint">${deco.cardBg ? '该角色的聊天卡片背景' : '点＋上传：这个角色所有聊天卡片的背景（单张卡片还能单独覆盖）'}</div>
            <div class="wb-decor-sub">头像框</div>
            ${deco.frame
                ? `<div class="wb-decor-media">
                        <span class="wb-ph"><img src="${esc(deco.frame)}" alt=""></span>
                        <div class="wb-decor-media-actions">
                            <button class="wb-decor-media-btn" data-cd="frame">更换</button>
                            <button class="wb-decor-media-btn is-danger" data-cd="framedel">删除</button>
                        </div>
                   </div>`
                : '<div class="wb-decor-grid"><button class="wb-decor-add" data-cd="frame">＋</button></div>'}
            <div class="wb-decor-hint">${deco.frame ? '这个角色的头像框' : '点＋上传：正方形透明底 PNG，框画在边缘，建议 512×512'}</div>
            <div class="wb-decor-actions">
                <button class="wb-sheet-row is-cancel" data-cd="cancel">取消</button>
                <button class="wb-sheet-row" data-cd="save">保存</button>
            </div>
        </div>`;
    document.body.appendChild(box);

    let busy = false;
    /** 单字段修改：先改内存并等原生保存确认，失败就把内存恢复成旧值 */
    const persistField = async (field, next) => {
        const prev = deco[field] || '';
        deco[field] = next;
        const saved = await saveSettingsConfirmed();
        if (!saved) deco[field] = prev;
        return saved;
    };
    const finishFieldChange = () => {
        refreshDecorViews();
        box.remove();
        openCharDecor(avatar, label);
    };

    box.addEventListener('click', async event => {
        const action = event.target.closest('[data-cd]')?.dataset.cd;
        if (busy) return;
        if (action === 'cancel') {
            box.remove();
            return;
        }
        if (action === 'cardbg' || action === 'cardbgdel') {
            busy = true;
            try {
                const oldUrl = deco.cardBg || '';
                let next = '';
                if (action === 'cardbg') {
                    const file = await pickImageFile();
                    if (!file) return;
                    toast('上传中…');
                    next = await uploadImage(file);
                } else if (!(await confirmSheet('确定删除这个角色的卡片背景？<br>删除后不可恢复。', '删除'))) {
                    return;
                }
                const saved = await persistField('cardBg', next);
                if (!saved) {
                    if (next && next !== oldUrl) queueDeletedImages(next, { trusted: true });
                    toast('保存失败，请重试');
                    return;
                }
                finishFieldChange();
                if (oldUrl && oldUrl !== next) queueDeletedImages(oldUrl);
                toast(action === 'cardbgdel' ? '已删除' : '已更新');
            } catch (error) {
                console.warn('[WB] 卡片背景上传失败', error);
                toast(uploadFailMessage(error));
            } finally {
                busy = false;
            }
            return;
        }
        if (action === 'frame' || action === 'framedel') {
            busy = true;
            try {
                const oldUrl = deco.frame || '';
                let next = '';
                if (action === 'frame') {
                    const file = await pickImageFile();
                    if (!file) return;
                    toast('上传中…');
                    next = await uploadImage(file);
                } else if (!(await confirmSheet('确定删除这个角色的头像框？<br>删除后不可恢复。', '删除'))) {
                    return;
                }
                const saved = await persistField('frame', next);
                if (!saved) {
                    if (next && next !== oldUrl) queueDeletedImages(next, { trusted: true });
                    toast('保存失败，请重试');
                    return;
                }
                finishFieldChange();
                if (oldUrl && oldUrl !== next) queueDeletedImages(oldUrl);
                toast(action === 'framedel' ? '已删除' : '已更新');
            } catch (error) {
                console.warn('[WB] 头像框上传失败', error);
                toast(uploadFailMessage(error));
            } finally {
                busy = false;
            }
            return;
        }
        if (action === 'save') {
            const saveBtn = box.querySelector('[data-cd="save"]');
            if (saveBtn?.disabled) return;
            busy = true;
            if (saveBtn) saveBtn.disabled = true;
            const hadVerify = Object.prototype.hasOwnProperty.call(deco, 'verify');
            const prev = { verify: deco.verify, level: deco.level, vipStyle: deco.vipStyle, source: deco.source };
            const verify = box.querySelector('[data-cd-select="verify"]')?.value || '';
            if (verify) deco.verify = verify;
            else delete deco.verify;
            const lv = Math.round(Number(box.querySelector('[data-cd-level]')?.value) || 0);
            deco.level = lv >= 0 && lv <= VIP_MAX ? lv : 0;
            deco.vipStyle = box.querySelector('[data-cd-select="vipStyle"]')?.value || 'gold';
            deco.source = box.querySelector('[data-cd-source]')?.value.trim().slice(0, 20) || '';
            // 认证/会员这类装饰以前走 saveSettingsDebounced（1s 防抖），点完保存马上刷新会丢；
            // 这里直接调原生 saveSettings，并等 SETTINGS_UPDATED 确认确实写进服务器后再关面板。
            let saved = false;
            try {
                saved = await saveSettingsConfirmed();
            } catch (error) {
                console.warn('[WB] 保存角色装饰失败', error);
            } finally {
                busy = false;
                if (saveBtn) saveBtn.disabled = false;
            }
            if (!saved) {
                // 保存失败时把内存里的三项恢复，避免取消面板后仍显示未落盘的新值
                if (hadVerify) deco.verify = prev.verify;
                else delete deco.verify;
                deco.level = prev.level;
                deco.vipStyle = prev.vipStyle;
                deco.source = prev.source;
                toast('保存失败，已恢复原装饰');
                return;
            }
            box.remove();
            refreshDecorViews();
            toast('已保存');
        }
    });
}

/** 头像框那一层：传装饰对象，别让调用方再查一次 */
function frameHtml(deco) {
    const frame = deco?.frame || '';
    return frame ? `<span class="wb-avatar-frame" style="background-image:url('${esc(frame)}')"></span>` : '';
}

function avatarNode(item, cls = '', knownDeco = undefined) {
    const key = item.isGroup ? '' : (item.avatar || item.id || '');
    const deco = knownDeco !== undefined ? knownDeco : (key ? charDeco(key) : null);
    // 没设认证就不画（分组固定蓝V）；以前默认 yellow 会让所有人都带个黄V
    const v = verifyBadge(item.isGroup ? 'blue' : (deco?.verify || ''));
    const frame = deco?.frame ? ' has-frame' : '';
    if (item.thumb) {
        return `<span class="wb-avatar ${cls}${frame}"><img src="${esc(item.thumb)}" alt="" loading="lazy" onerror="this.remove()">${frameHtml(deco)}${v}</span>`;
    }
    const initial = esc((item.name || '?').slice(0, 1));
    return `<span class="wb-avatar ${cls}${frame}"><span class="wb-avatar-ph">${initial}</span>${frameHtml(deco)}${v}</span>`;
}

function acts(re, cm, like) {
    return `<div class="wb-card-foot">
        <span class="wb-act">${ICON.repost}<span class="wb-num">${re}</span></span>
        <span class="wb-act">${ICON.comment}<span class="wb-num">${cm}</span></span>
        <span class="wb-act">${ICON.like}<span class="wb-num">${like}</span></span>
    </div>`;
}

/** 聊天楼层底部三键：decorateMessages 和 syncFootCounts 共用，别在两处各写一份 */
function chatFootHtml(re, total, like) {
    return `<span class="wb-act" data-wbact="repost">${ICON.repost}<span class="wb-num">${re}</span></span>
        <span class="wb-act" data-wbact="comment">${ICON.comment}<span class="wb-num">${total}</span></span>
        <span class="wb-act" data-wbact="like">${ICON.like}${like ? `<span class="wb-num">${esc(like)}</span>` : ''}</span>`;
}

function footSignature(re, total, like) {
    return `${Number(re) || 0}|${Number(total) || 0}|${like || ''}`;
}

function feedCard(item) {
    const store = wbSettings();
    // 卡片上的「关注」= 关注这个角色/群组，不是收藏对话；收藏对话在 ⌄ 菜单里
    const followed = item.isGroup ? isGroupFollowed(item.group, store) : Boolean(charOf(item.avatar)?.fav);
    const deco = cardDeco(item.key, store);
    const charD = item.avatar ? charDeco(item.avatar, store) : null;
    const sourceD = item.avatar ? charD : (item.group ? charDeco(item.group, store) : null);
    const source = String(deco.source || '').trim() || String(sourceD?.source || '').trim() || DEFAULT_SOURCE;
    const stats = deco.stats || {};
    // 卡片背景：这张卡片自己设的优先，没有就跟着角色/用户装饰里的 cardBg 走
    const bg = deco.bg || charD?.cardBg || '';
    return `<article class="wb-card" data-chat="${esc(item.key)}" data-avatar="${esc(item.avatar || item.group)}"${bg ? ` data-wb-bg="${esc(bg)}"` : ''}>
        <div class="wb-card-head">
            <span class="wb-decor-host" data-char-decor="${esc(item.avatar || item.group)}" data-char-name="${esc(item.name)}">${avatarNode(item, '', charD)}</span>
            <div class="wb-card-main">
                <div class="wb-name-row">
                    <span class="wb-name ${charD?.level ? 'wb-vip-name' : ''}">${esc(item.name)}</span>${item.isGroup ? '' : vipBadge(charD?.level, charD?.vipStyle)}
                </div>
                <div class="wb-card-meta">${esc(item.dateText)} · 来自 ${esc(source)}</div>
            </div>
            ${item.isGroup
                ? `<span class="wb-follow ${followed ? 'is-on' : ''}" data-fav-group="${esc(item.group)}">${followed ? '已关注' : '＋关注'}</span>`
                : `<span class="wb-follow ${followed ? 'is-on' : ''}" data-fav-char="${esc(item.avatar)}">${followed ? '已关注' : '＋关注'}</span>`}
            <span class="wb-caret" data-menu="${esc(item.key)}">${ICON.chevron}</span>
        </div>
        <div class="wb-card-topic" data-chat-topic>#${esc(item.chatName || item.chatId || item.name || '对话')}#</div>
        <div class="wb-card-body">${esc(item.preview || '（这个对话还没有内容）')}</div>
        ${gridMarkup(deco.images)}
        ${acts(stats.re ?? 0, stats.cm ?? 0, stats.like ?? 0)}
    </article>`;
}

function feedAuthors(items = state.chats) {
    const seen = new Set();
    const authors = [];
    for (const item of items) {
        const id = item.avatar || item.group;
        if (!id || seen.has(id)) continue;
        seen.add(id);
        authors.push({ id, name: item.name });
    }
    return authors;
}

/** 首页当前 tab 能看到的对话：精选只看收藏的对话 */
function feedSource() {
    return state.tab === 'featured' ? state.chats.filter(item => isFav(item)) : state.chats;
}

/** 首页名字筛选右端的「展开」：照 srBook 的选人弹层，双列 pill 网格 */
function openFeedFilter() {
    const authors = feedAuthors(feedSource());
    showSheet(`
        <div class="wb-sheet-title">选择角色</div>
        <div class="wb-filter-grid">
            <button class="wb-filter-pill ${state.filter ? '' : 'is-on'}" data-pick="filter:">全部角色</button>
            ${authors.map(author => `<button class="wb-filter-pill ${state.filter === author.id ? 'is-on' : ''}" data-pick="filter:${esc(author.id)}">${esc(author.name)}</button>`).join('')}
        </div>
    `, pick => {
        if (!pick.startsWith('filter:')) return;
        state.filter = pick.slice('filter:'.length) || null;
        closeSheet();
        renderFeed();
    });
}

// ---------------------------------------------------------------- 页面

function viewFeed() {
    const source = feedSource();
    const authors = feedAuthors(source);
    // 当前筛选的角色在当前 tab 下已经没有对话（例如在精选里取消了最后一个收藏）→ 清掉筛选
    if (state.filter && !authors.some(author => author.id === state.filter)) state.filter = null;
    let list = source;
    if (state.filter) list = list.filter(item => (item.avatar || item.group) === state.filter);

    const chips = authors.slice(0, FEED_CHIP_LIMIT).map(author =>
        `<span class="wb-strip-item ${state.filter === author.id ? 'is-on' : ''}" data-filter="${esc(author.id)}">${esc(author.name)}</span>`);

    const body = state.loading && !state.loaded
        ? '<div class="wb-empty">加载中…</div>'
        : (list.length
            ? list.map(feedCard).join('')
            : (state.tab === 'featured'
                ? '<div class="wb-empty">还没有收藏的对话<br><span>点卡片右侧 ⌄ 里的「收藏对话」收藏</span></div>'
                : '<div class="wb-empty">还没有对话<br><span>去酒馆里开一个吧</span></div>'));

    const meId = currentPersonaId();
    const meThumb = meId ? `/thumbnail?type=persona&file=${encodeURIComponent(meId)}` : '';
    const meDeco = meId ? charDeco(meId) : null;
    const meFrame = meDeco?.frame || '';
    return `<div class="wb-page">
        <header class="wb-topbar">
            <span class="wb-top-avatar${meFrame ? ' has-frame' : ''}" data-act="settings">${meThumb ? `<img src="${esc(meThumb)}" alt="" onerror="this.remove()">` : ''}${frameHtml(meDeco)}</span>
            <span class="wb-top-tabs">
                <span class="wb-top-tab ${state.tab === 'recommend' ? 'is-on' : ''}" data-tab="recommend">推荐</span>
                <span class="wb-top-tab ${state.tab === 'featured' ? 'is-on' : ''}" data-tab="featured">精选</span>
            </span>
            <span class="wb-top-plus" data-act="search">＋</span>
        </header>
        <div class="wb-strip-wrap">
            <div class="wb-strip">
                ${chips.length ? chips.join('') : '<span class="wb-strip-item is-on">全部</span>'}
            </div>
            <span class="wb-strip-menu" data-feed-filter title="选择角色" aria-label="选择角色"><i class="fa-solid fa-chevron-down"></i></span>
        </div>
        ${body}
        <div class="wb-p-end">已经到底了~</div>
    </div>`;
}

// ---------------------------------------------------------------- 菜单页（个人主页）

/** 个人主页的装饰：简介 / 在线 / 背景图 / 页面背景 / 粉丝·访客数字
 *  认证和会员标不在这里设置 —— 直接读当前 persona 在用户列表里设的那份 */
function profileStore() {
    const store = wbSettings();
    if (!store.profile || typeof store.profile !== 'object') store.profile = {};
    const p = store.profile;
    if (typeof p.name !== 'string') p.name = '';
    if (typeof p.bio !== 'string') p.bio = '';
    if (typeof p.banner !== 'string') p.banner = '';
    if (typeof p.pageBg !== 'string') p.pageBg = '';
    if (typeof p.online !== 'boolean') p.online = true;
    if (!p.stats || typeof p.stats !== 'object') p.stats = {};
    return p;
}

/** 菜单页装饰图（横幅 / 整页背景）：每次 setView('menu') 都会重建 DOM，
 *  不提前解码的话背景图会先露出默认蓝底再刷出来。保留解码后的 Image，切页时可直接绘制。 */
const decorImageCache = new Map();
function warmDecorImage(url) {
    if (!url || decorImageCache.has(url)) return;
    const img = new Image();
    img.src = url;
    decorImageCache.set(url, img);
    img.decode?.().catch(() => {});
}
function warmProfileDecorImages() {
    const p = profileStore();
    const keep = new Set([p.banner, p.pageBg].filter(Boolean));
    for (const url of decorImageCache.keys()) {
        if (!keep.has(url)) decorImageCache.delete(url);
    }
    keep.forEach(warmDecorImage);
}

/** 名字只用「用户设定」里的（persona），不再单独做装饰字段 */
function profileName() {
    return String(ctx().name1 || '我');
}

/** 当前 persona 的头像：优先聊天锁定的，其次同名 persona，最后默认 persona */
function profileAvatar() {
    const c = ctx();
    const pu = c.powerUserSettings || {};
    const personas = pu.personas || {};
    const name = String(c.name1 || '');
    const byName = Object.keys(personas).find(key => personas[key] === name);
    const id = c.chatMetadata?.persona || c.user_avatar || byName || pu.default_persona || '';
    if (!id) return '';
    try {
        return c.getThumbnailUrl?.('persona', id) || '';
    } catch {
        return '';
    }
}

/** 当前 persona 的 id（跟 profileAvatar 同一套判断）
 *  注意 c.user_avatar 才是原生选中后立刻变了的值，chatMetadata/default 都可能是旧的 */
function currentPersonaId() {
    const c = ctx();
    const pu = c.powerUserSettings || {};
    const personas = pu.personas || {};
    const name = String(c.name1 || '');
    const byName = Object.keys(personas).find(key => personas[key] === name);
    return String(c.chatMetadata?.persona || c.user_avatar || byName || pu.default_persona || '');
}

function profileBio() {
    const bio = profileStore().bio.trim();
    return bio || '暂无简介';
}

function profileBanner() {
    return profileStore().banner || '';
}

function profileStats() {
    const p = profileStore();
    const chars = ctx().characters || [];
    return {
        posts: Number.isFinite(p.stats.posts) ? p.stats.posts : (state.chats?.length || 0),
        follows: Number.isFinite(p.stats.follows) ? p.stats.follows : chars.filter(c => c.fav).length,
        fans: Number.isFinite(p.stats.fans) ? p.stats.fans : 0,
        visitors: Number.isFinite(p.stats.visitors) ? p.stats.visitors : 0,
    };
}

/** 最近对话是异步加载的：如果用户在加载完成前已经点进菜单页，
   加载结束后只更新四个数字，不整页重画（保住滚动和面板状态）。 */
function syncProfileStatsDom() {
    const nodes = [...document.querySelectorAll('#wb-app .wb-me-stats b')];
    if (nodes.length !== 4) return;
    const stats = profileStats();
    [stats.posts, stats.follows, stats.fans, stats.visitors].forEach((value, index) => {
        const text = String(value);
        if (nodes[index].textContent !== text) nodes[index].textContent = text;
    });
}

/** 收藏角色：走 ST 自己的 fav 字段，写不进去就回滚。
 *  同一个角色同时只允许一个请求在飞，避免快速连点导致响应乱序覆盖服务器最终值。 */
const favRequestsInFlight = new Set();
async function toggleCharFav(avatar) {
    if (favRequestsInFlight.has(avatar)) return;
    const chars = ctx().characters || [];
    const index = chars.findIndex(c => c.avatar === avatar);
    if (index < 0) return;
    const char = chars[index];
    const next = !char.fav;
    const previousFav = char.fav;
    const extensions = char.data?.extensions;
    const hadExtensionFav = Boolean(extensions && Object.prototype.hasOwnProperty.call(extensions, 'fav'));
    const previousExtensionFav = extensions?.fav;
    favRequestsInFlight.add(avatar);
    const refreshView = () => {
        if (state.view === 'feed') renderFeed();
        else setView(state.view === 'chars' ? 'chars' : 'menu');
    };
    char.fav = next;
    if (char.data) {
        char.data.extensions = char.data.extensions || {};
        char.data.extensions.fav = next;
    }
    refreshView();
    try {
        // ST 读卡时以 V2 的 data.extensions.fav 为准；只写根 fav 刷新后会被旧值覆盖。
        // 两份一起 merge，避免出现 Spec v2 mismatch，也同步原生编辑页的 ★。
        const response = await fetch('/api/characters/merge-attributes', {
            method: 'POST',
            headers: ctx().getRequestHeaders(),
            body: JSON.stringify({ avatar, fav: next, data: { extensions: { fav: next } } }),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
    } catch (error) {
        console.warn('[WB] 收藏角色失败', error);
        char.fav = previousFav;
        if (extensions) {
            if (hadExtensionFav) extensions.fav = previousExtensionFav;
            else delete extensions.fav;
        } else if (char.data) delete char.data.extensions;
        refreshView();
        toast('收藏失败');
    } finally {
        favRequestsInFlight.delete(avatar);
    }
}

/** 装饰主页：背景图 + 名字 / 简介 / 在线 / 等级 / 四个数字 */
function openProfileDecor() {
    document.getElementById('wb-decor')?.remove();
    const p = profileStore();
    const box = document.createElement('div');
    box.id = 'wb-decor';
    box.innerHTML = `
        <div class="wb-sheet-mask" data-pd="cancel"></div>
        <div class="wb-sheet-panel">
            <div class="wb-sheet-title">装饰主页</div>
            ${p.banner
                ? `<div class="wb-decor-media">
                        <span class="wb-ph"><img src="${esc(p.banner)}" alt=""></span>
                        <div class="wb-decor-media-actions">
                            <button class="wb-decor-media-btn" data-pd="banner">更换</button>
                            <button class="wb-decor-media-btn is-danger" data-pd="delbanner">删除</button>
                        </div>
                   </div>`
                : '<div class="wb-decor-grid"><button class="wb-decor-add" data-pd="banner">＋</button></div>'}
            <div class="wb-decor-hint">${p.banner ? '横幅背景' : '点＋上传横幅背景（蓝色区域）'}</div>
            <label class="wb-decor-source">简介<input data-pd-text="bio" value="${esc(p.bio)}" placeholder="暂无简介" maxlength="40"></label>
            <div class="wb-decor-nums">
                <label>在线<input data-pd-check="online" type="checkbox" ${p.online ? 'checked' : ''}></label>
            </div>
            <div class="wb-decor-sub">页面背景（整页铺底）</div>
            ${p.pageBg
                ? `<div class="wb-decor-media">
                        <span class="wb-ph"><img src="${esc(p.pageBg)}" alt=""></span>
                        <div class="wb-decor-media-actions">
                            <button class="wb-decor-media-btn" data-pd="pagebg">更换</button>
                            <button class="wb-decor-media-btn is-danger" data-pd="delpagebg">删除</button>
                        </div>
                   </div>`
                : '<div class="wb-decor-grid"><button class="wb-decor-add" data-pd="pagebg">＋</button></div>'}
            <div class="wb-decor-hint">${p.pageBg ? '页面背景' : '点＋上传页面背景，不设就是纯白'}</div>
            <div class="wb-decor-nums">
                <label>微博<input data-pd-num="posts" type="number" inputmode="numeric" value="${p.stats.posts ?? ''}" placeholder="自动"></label>
                <label>关注<input data-pd-num="follows" type="number" inputmode="numeric" value="${p.stats.follows ?? ''}" placeholder="自动"></label>
                <label>粉丝<input data-pd-num="fans" type="number" inputmode="numeric" value="${p.stats.fans ?? ''}" placeholder="0"></label>
                <label>访客<input data-pd-num="visitors" type="number" inputmode="numeric" value="${p.stats.visitors ?? ''}" placeholder="0"></label>
            </div>
            <div class="wb-decor-actions">
                <button class="wb-sheet-row is-cancel" data-pd="cancel">取消</button>
                <button class="wb-sheet-row" data-pd="save">保存</button>
            </div>
        </div>`;
    document.body.appendChild(box);

    /** 单字段修改：先改内存并等原生保存确认，失败就恢复旧值 */
    const persistField = async (field, next) => {
        const prev = p[field] || '';
        p[field] = next;
        if (field === 'banner' || field === 'pageBg') warmProfileDecorImages();
        const saved = await saveSettingsConfirmed();
        if (!saved) {
            p[field] = prev;
            if (field === 'banner' || field === 'pageBg') warmProfileDecorImages();
        }
        return saved;
    };
    const refreshProfilePage = () => {
        // 主界面在弹层后面：上传/删除后必须同步重画，不然取消弹层还看到旧图
        if (state.view === 'menu') setView('menu');
    };
    const finishFieldChange = () => {
        refreshProfilePage();
        box.remove();
        openProfileDecor();
    };
    let busy = false;
    box.addEventListener('click', async event => {
        const action = event.target.closest('[data-pd]')?.dataset.pd;
        if (busy) return;
        if (action === 'cancel') {
            box.remove();
            return;
        }
        // 删除改成显式按钮，点图片本身是「重新上传」
        if (action === 'delbanner' || action === 'delpagebg') {
            busy = true;
            const field = action === 'delbanner' ? 'banner' : 'pageBg';
            try {
                const label = field === 'banner' ? '主页横幅' : '页面背景';
                if (!(await confirmSheet(`确定删除${label}？<br>删除后不可恢复。`, '删除'))) return;
                const oldUrl = p[field] || '';
                const saved = await persistField(field, '');
                if (!saved) {
                    toast('保存失败，请重试');
                    return;
                }
                finishFieldChange();
                if (oldUrl) queueDeletedImages(oldUrl);
                toast('已删除');
            } finally {
                busy = false;
            }
            return;
        }
        if (action === 'banner') {
            busy = true;
            try {
                const file = await pickImageFile();
                if (!file) return;
                const cropped = await cropImageFile(file, 6.5, '裁剪横幅背景');
                if (!cropped) return;
                toast('上传中…');
                const oldUrl = p.banner || '';
                const url = await uploadImage(cropped);
                const saved = await persistField('banner', url);
                if (!saved) {
                    if (url) queueDeletedImages(url, { trusted: true });
                    toast('保存失败，请重试');
                    return;
                }
                finishFieldChange();
                if (oldUrl && oldUrl !== url) queueDeletedImages(oldUrl);
                toast('已更新');
            } catch (error) {
                console.warn('[WB] 背景上传失败', error);
                toast(uploadFailMessage(error));
            } finally {
                busy = false;
            }
            return;
        }
        if (action === 'pagebg') {
            busy = true;
            try {
                const file = await pickImageFile();
                if (!file) return;
                const aspect = window.innerWidth / Math.max(1, window.innerHeight);
                const cropped = await cropImageFile(file, aspect, '裁剪页面背景');
                if (!cropped) return;
                toast('上传中…');
                const oldUrl = p.pageBg || '';
                const url = await uploadImage(cropped);
                const saved = await persistField('pageBg', url);
                if (!saved) {
                    if (url) queueDeletedImages(url, { trusted: true });
                    toast('保存失败，请重试');
                    return;
                }
                finishFieldChange();
                if (oldUrl && oldUrl !== url) queueDeletedImages(oldUrl);
                toast('已更新');
            } catch (error) {
                console.warn('[WB] 页面背景上传失败', error);
                toast(uploadFailMessage(error));
            } finally {
                busy = false;
            }
            return;
        }
        if (action === 'save') {
            busy = true;
            const prev = {
                bio: p.bio,
                online: p.online,
                stats: JSON.parse(JSON.stringify(p.stats || {})),
            };
            for (const input of box.querySelectorAll('[data-pd-text]')) {
                p[input.dataset.pdText] = input.value.trim();
            }
            for (const input of box.querySelectorAll('[data-pd-num]')) {
                const field = input.dataset.pdNum;
                const raw = input.value.trim();
                if (raw === '') delete p.stats[field];
                else p.stats[field] = Math.max(0, Math.round(Number(raw) || 0));
            }
            p.online = Boolean(box.querySelector('[data-pd-check="online"]')?.checked);
            let saved = false;
            try {
                saved = await saveSettingsConfirmed();
            } catch (error) {
                console.warn('[WB] 保存主页装饰失败', error);
            } finally {
                busy = false;
            }
            if (!saved) {
                p.bio = prev.bio;
                p.online = prev.online;
                p.stats = prev.stats;
                toast('保存失败，已恢复原设置');
                return;
            }
            box.remove();
            setView('menu');
            toast('已保存');
        }
    });
}

/** 最近聊过的角色（按 date_last_chat 倒序） */
function recentCharacters(limit = 4) {
    const chars = ctx().characters || [];
    return chars
        .map((char, index) => ({ char, index }))
        .sort((a, b) => (Number(b.char.date_last_chat) || 0) - (Number(a.char.date_last_chat) || 0))
        .slice(0, limit);
}

function charAvatarUrl(avatar) {
    return `/thumbnail?type=avatar&file=${encodeURIComponent(avatar || '')}`;
}

/** 推荐访问行：头像上的认证 + 名字后面的会员标，跟角色列表同一份装饰数据 */
function visitRow({ char }) {
    const fav = Boolean(char.fav);
    const rawTag = (char.tags || []).map(t => String(t).trim()).find(t => t && t !== ',');
    const tag = rawTag || '角色';
    const initial = esc((char.name || '?').slice(0, 1));
    const deco = charDeco(char.avatar);
    // 只有「关注」按钮可点：整行/头像都不跳转，避免误触
    return `<div class="wb-visit-row">
        <span class="wb-visit-avatar"><img src="${esc(charAvatarUrl(char.avatar))}" alt="" loading="lazy" onerror="this.remove()"><span class="wb-visit-ph">${initial}</span>${verifyBadge(deco.verify)}</span>
        <span class="wb-visit-main">
            <span class="wb-visit-name"><span class="${deco.level ? 'wb-vip-name' : ''}">${esc(char.name || '未命名')}</span>${vipBadge(deco.level, deco.vipStyle)}</span>
            <span class="wb-visit-tag">${esc(tag)}</span>
        </span>
        <button class="wb-visit-follow ${fav ? 'is-on' : ''}" data-fav-char="${esc(char.avatar)}">${fav ? '已关注' : '＋关注'}</button>
    </div>`;
}

function viewMenu() {
    const p = profileStore();
    const stats = profileStats();
    // 头部认证/会员直接读当前 persona 在用户列表里设的那份（菜单里不再单独设）
    const meId = currentPersonaId();
    const meDeco = meId ? charDeco(meId) : { verify: '', level: 0, vipStyle: 'gold' };
    const meVerify = meDeco.verify;
    const meLevel = meDeco.level;
    const meVipStyle = meDeco.vipStyle;
    const pageBg = p.pageBg || '';
    const cells = MENU_ITEMS.map(([label, id, icon]) =>
        `<button class="wb-menu-cell" data-drawer="${id}" data-label="${label}"><span class="wb-menu-ico"><i class="fa-solid ${icon}"></i></span><span>${label}</span></button>`).join('');
    const banner = profileBanner();
    const rows = recentCharacters(4).map(visitRow).join('')
        || '<div class="wb-empty" style="padding:20px 0">还没有聊过的角色</div>';

    return `<div class="wb-page wb-me${pageBg ? ' has-pagebg' : ''}"${pageBg ? ` style="background-image:linear-gradient(rgba(255,255,255,.8),rgba(255,255,255,.8)),url('${esc(pageBg)}')"` : ''}>
        <header class="wb-me-bar">
            <span class="wb-back" data-act="back-feed">‹</span>
            <span class="wb-me-actions">
                <span class="wb-gear" data-act="look" aria-label="外观" title="外观">${ICON.look}</span>
                <span class="wb-gear" data-act="profile-decor" aria-label="装饰">⚙</span>
            </span>
        </header>

        <section class="wb-me-top">
            <div class="wb-me-head">
                <span class="wb-me-avatar${meDeco.frame ? ' has-frame' : ''}">${profileAvatar()
                    ? `<img src="${esc(profileAvatar())}" alt="" onerror="this.remove()"><span class="wb-avatar-ph">${esc(profileName().slice(0, 1))}</span>`
                    : `<span class="wb-avatar-ph">${esc(profileName().slice(0, 1))}</span>`}${frameHtml(meDeco)}${verifyBadge(meVerify)}</span>
                <div class="wb-me-id">
                    <div class="wb-me-name"><span class="${meLevel ? 'wb-vip-name' : ''}">${esc(profileName())}</span>${vipBadge(meLevel, meVipStyle)}</div>
                    <div class="wb-me-bio">简介：${esc(profileBio())}</div>
                    <span class="wb-me-online ${p.online ? 'is-on' : ''}">${p.online ? '在线 ›' : '离线 ›'}</span>
                </div>
            </div>
            <div class="wb-me-banner ${banner ? 'has-img' : ''}" data-act="profile-decor"${banner ? ` style="background-image:url('${esc(banner)}')"` : ''}></div>
            <div class="wb-me-stats">
                <div><b>${stats.posts}</b><span>微博</span></div>
                <div><b>${stats.follows}</b><span>关注</span></div>
                <div><b>${stats.fans}</b><span>粉丝</span></div>
                <div><b>${stats.visitors}</b><span>访客</span></div>
            </div>
        </section>

        <section class="wb-menu-grid">${cells}</section>

        <section class="wb-me-visit">
            <header class="wb-me-visit-head">
                <span>推荐访问</span>
                <span class="wb-me-all" data-act="all-chars">查看全部 ›</span>
            </header>
            ${rows}
            <div class="wb-me-end">已经到底了~</div>
        </section>
    </div>`;
}

// ---------------------------------------------------------------- 用户列表（照 srBook manage.js 的用户页）
//
// 行 = persona（用户设定里的人），和 srBook 一致：
//   头像 / 名字（+会员标）/ 「链接至: 角色·xxx」/ 关注 / ⋯ 菜单（装饰收在 ⋯ 里）

function peopleStore() {
    const s = wbSettings();
    if (!s.people || typeof s.people !== 'object') s.people = {};
    const p = s.people;
    if (!['all', 'following', 'featured', 'group'].includes(p.tab)) p.tab = 'all';
    if (!['recent', 'oldest', 'name', 'name-desc'].includes(p.sort)) p.sort = 'recent';
    if (!p.lastUsed || typeof p.lastUsed !== 'object') p.lastUsed = {};
    if (!Array.isArray(p.folders)) p.folders = [];
    if (!p.assign || typeof p.assign !== 'object') p.assign = {};
    if (!p.following || typeof p.following !== 'object') p.following = {};
    if (typeof p.query !== 'string') p.query = '';
    if (typeof p.group !== 'string') p.group = '';
    return p;
}

function personaList() {
    const c = ctx();
    const pu = c.powerUserSettings || {};
    const personas = pu.personas || {};
    const desc = pu.persona_descriptions || {};
    const current = currentPersonaId();
    const store = peopleStore();
    return Object.keys(personas).map(id => ({
        id,
        name: String(personas[id] || id),
        thumb: `/thumbnail?type=persona&file=${encodeURIComponent(id)}`,
        connections: desc[id]?.connections || [],
        isCurrent: id === current,
        folder: store.assign[id] || '',
        following: Boolean(store.following[id]),
        lastUsed: Number(store.lastUsed[id]) || 0,
    }));
}

/** 「链接至」：酒馆的 connections 是数组（[{type,id}]），不是对象 */
function connectionText(connections) {
    const c = ctx();
    if (!Array.isArray(connections) || !connections.length) return '—';
    const first = connections[0] || {};
    const more = connections.length > 1 ? ` +${connections.length - 1}` : '';
    if (first.type === 'character') {
        const character = (c.characters || []).find(item => item.avatar === first.id);
        return `角色 · ${character?.name || first.id}${more}`;
    }
    if (first.type === 'group') {
        const group = (c.groups || []).find(item => item.id === first.id);
        return `群组 · ${group?.name || first.id}${more}`;
    }
    if (first.type === 'chat') return `聊天 · ${first.id}${more}`;
    if (first.type === 'default') return `默认${more}`;
    return '—';
}

function peopleRows() {
    const store = peopleStore();
    let rows = personaList();
    if (store.tab === 'following') rows = rows.filter(row => row.following);
    // 分组 tab：''=全部（不筛选）、'none'=未分组、其它=具体分组
    if (store.tab === 'group') {
        if (store.group === 'none') rows = rows.filter(row => !row.folder);
        else if (store.group) rows = rows.filter(row => row.folder === store.group);
    }
    const query = store.query.trim().toLowerCase();
    if (query) rows = rows.filter(row => row.name.toLowerCase().includes(query));
    const byName = (a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN');
    switch (store.sort) {
        case 'name': rows.sort(byName); break;
        case 'name-desc': rows.sort((a, b) => byName(b, a)); break;
        case 'oldest': rows.sort((a, b) => (a.lastUsed - b.lastUsed) || byName(a, b)); break;
        default: rows.sort((a, b) => (b.lastUsed - a.lastUsed) || byName(a, b));
    }
    return rows;
}

/** 分组 tab = 分节列表：每个分组一条灰条，下面跟各自的用户 */
function peopleSections() {
    const store = peopleStore();
    if (store.tab !== 'group') return null;
    const base = peopleRows();
    if (store.group === 'none') return [{ label: '未分组', rows: base }];
    if (store.group) return [{ label: store.group, rows: base }];
    const sections = store.folders.map(name => ({
        label: name,
        rows: base.filter(row => row.folder === name),
    }));
    sections.push({ label: '未分组', rows: base.filter(row => !row.folder) });
    return sections;
}

let peopleSelectMode = false;
const peopleSelected = new Set();

function peopleRow(row) {
    const deco = charDeco(row.id);
    const selected = peopleSelectMode && peopleSelected.has(row.id);
    return `<div class="wb-p-row ${row.isCurrent ? 'is-current' : ''}${peopleSelectMode ? ' is-selectable' : ''}${selected ? ' is-selected' : ''}" data-people-id="${esc(row.id)}">
        ${peopleSelectMode ? `<span class="wb-p-check" aria-hidden="true">${selected ? '✓' : ''}</span>` : ''}
        <span class="wb-p-avatar${deco.frame ? ' has-frame' : ''}"><img src="${esc(row.thumb)}" alt="" loading="lazy" onerror="this.remove()">${frameHtml(deco)}${verifyBadge(deco.verify)}</span>
        <div class="wb-p-main">
            <div class="wb-p-name"><span class="wb-p-nametext ${deco.level ? 'wb-vip-name' : ''}">${esc(row.name)}</span>${vipBadge(deco.level, deco.vipStyle)}${row.isCurrent ? '<span class="wb-p-cur">当前</span>' : ''}</div>
            <div class="wb-p-sub">链接至: ${esc(connectionText(row.connections))}</div>
        </div>
        ${peopleSelectMode ? '' : `<button class="wb-p-follow ${row.following ? 'is-on' : ''}" data-people-follow="${esc(row.id)}">${row.following ? '✓已关注' : '+关注'}</button>
        <button class="wb-p-more" data-people-menu="${esc(row.id)}" title="更多"><i class="fa-solid fa-ellipsis"></i></button>`}
    </div>`;
}

function resetPeopleSelection() {
    peopleSelectMode = false;
    peopleSelected.clear();
}

function syncPeopleSelectionBar() {
    const bar = app()?.querySelector('.wb-p-selectbar');
    if (!bar) return;
    const count = bar.querySelector('[data-people-selected-count]');
    if (count) count.textContent = String(peopleSelected.size);
    const move = bar.querySelector('[data-act="people-select-move"]');
    if (move) move.disabled = peopleSelected.size === 0;
}

function paintPeopleSelection(rowEl, on) {
    if (!rowEl) return;
    rowEl.classList.toggle('is-selected', on);
    const check = rowEl.querySelector('.wb-p-check');
    if (check) check.textContent = on ? '✓' : '';
}

function togglePeopleSelection(id) {
    if (!peopleSelectMode || !id) return;
    if (peopleSelected.has(id)) peopleSelected.delete(id);
    else peopleSelected.add(id);
    paintPeopleSelection(app()?.querySelector(`.wb-p-row[data-people-id="${CSS.escape(id)}"]`), peopleSelected.has(id));
    syncPeopleSelectionBar();
}

function selectAllPeople() {
    if (!peopleSelectMode) return;
    for (const row of peopleRows()) peopleSelected.add(row.id);
    for (const rowEl of app()?.querySelectorAll('.wb-p-row[data-people-id]') || []) {
        paintPeopleSelection(rowEl, peopleSelected.has(rowEl.dataset.peopleId));
    }
    syncPeopleSelectionBar();
}

function openPeopleMovePicker() {
    const ids = [...peopleSelected];
    if (!ids.length) return;
    const store = peopleStore();
    const rows = store.folders.map(name =>
        `<button class="wb-sheet-row is-left" data-pick="m:${esc(name)}">${esc(name)}</button>`).join('');
    showSheet(`
        <div class="wb-sheet-title">移动 ${ids.length} 个用户到</div>
        <button class="wb-sheet-row is-left" data-pick="m:">未分组</button>
        ${rows}
        <button class="wb-sheet-row is-cancel" data-pick="cancel">取消</button>
    `, pick => {
        closeSheet();
        if (!pick.startsWith('m:')) return;
        const folder = pick.slice(2);
        for (const id of ids) {
            if (folder) store.assign[id] = folder;
            else delete store.assign[id];
        }
        try { ctx().saveSettingsDebounced?.(); } catch { /* 忽略 */ }
        toast(`已移动 ${ids.length} 个用户${folder ? `到「${folder}」` : '到未分组'}`);
        resetPeopleSelection();
        setView('people');
    });
}

// ---------------------------------------------------------------- 懒加载（两个列表共用）

const PAGE_SIZE = 40;
const lazyLists = { people: { items: [], shown: 0 }, chars: { items: [], shown: 0 } };
const listSnapshots = { people: '', chars: '' };

function listItemsSnapshot(items) {
    return JSON.stringify(items.map(entry => entry.kind === 'bar'
        ? ['bar', entry.label, entry.count]
        : ['row', entry.row]));
}

function listItems(view) {
    const sections = view === 'people' ? peopleSections() : charSections();
    if (sections) {
        return sections.flatMap(section => [
            { kind: 'bar', label: section.label, count: section.rows.length },
            ...section.rows.map(row => ({ kind: 'row', row })),
        ]);
    }
    const rows = view === 'people' ? peopleRows() : charRows();
    return rows.map(row => ({ kind: 'row', row }));
}

function listItemHtml(view, item) {
    if (item.kind === 'bar') {
        return `<div class="wb-p-groupbar"><span>${esc(item.label)}</span><span class="wb-p-groupcount">（${item.count}）</span></div>`;
    }
    return view === 'people' ? peopleRow(item.row) : charRow(item.row);
}

/** 重画列表（顺带把懒加载计数归零） */
function listHtml(view) {
    const items = listItems(view);
    lazyLists[view] = { items, shown: Math.min(PAGE_SIZE, items.length) };
    listSnapshots[view] = listItemsSnapshot(items);
    if (!items.length) return '';
    const html = items.slice(0, lazyLists[view].shown).map(item => listItemHtml(view, item)).join('');
    return html + (lazyLists[view].shown < items.length ? '<div class="wb-p-more-hint">继续下滑加载更多</div>' : '');
}

function listAppend(view) {
    const bucket = lazyLists[view];
    if (!bucket || bucket.shown >= bucket.items.length) return;
    const list = app()?.querySelector('.wb-p-rows');
    if (!list) return;
    list.querySelector('.wb-p-more-hint')?.remove();
    const from = bucket.shown;
    const to = Math.min(from + PAGE_SIZE, bucket.items.length);
    list.insertAdjacentHTML('beforeend', bucket.items.slice(from, to).map(item => listItemHtml(view, item)).join(''));
    bucket.shown = to;
    if (to < bucket.items.length) {
        list.insertAdjacentHTML('beforeend', '<div class="wb-p-more-hint">继续下滑加载更多</div>');
    }
}

/** 原生侧导入/新建/编辑后，在事件里对齐数据快照；只有可见内容真的变了才重画行 */
function syncVisibleListWithData() {
    if (document.hidden) return;
    const view = state.view;
    if (view !== 'people' && view !== 'chars') return;
    if (!app()?.querySelector('.wb-people')) return;
    if (listItemsSnapshot(listItems(view)) === listSnapshots[view]) return;
    if (view === 'people') refreshPeopleRows();
    else refreshCharRows();
}

function peopleEmptyHtml() {
    const store = peopleStore();
    return `<div class="wb-p-empty">${store.tab === 'following' ? '还没有关注过用户~' : (store.query.trim() ? '没有找到这个人~' : '还没有用户~')}</div>`;
}

function charEmptyHtml() {
    const store = charListStore();
    return `<div class="wb-p-empty">${store.tab === 'following' ? '还没有关注过角色~' : (store.query.trim() ? '没有找到角色~' : '还没有角色~')}</div>`;
}

function viewPeople() {
    const store = peopleStore();
    const list = listHtml('people') || peopleEmptyHtml();
    const selecting = peopleSelectMode;
    return `<div class="wb-page wb-people">
        <header class="wb-p-head">
            <span class="wb-back" data-act="back">‹</span>
            <strong class="wb-p-title">${selecting ? '选择用户' : '用户'}</strong>
            ${selecting ? '' : `<span class="wb-p-icon" data-act="people-more" title="更多"><i class="fa-solid fa-ellipsis"></i></span>
            <span class="wb-p-icon" data-act="people-new" title="新建用户"><i class="fa-solid fa-plus"></i></span>`}
        </header>
        <div class="wb-p-search">
            <i class="fa-solid fa-magnifying-glass"></i>
            <input data-people-search type="search" placeholder="搜索用户" autocomplete="off" enterkeyhint="search" value="${esc(store.query)}">
        </div>
        ${selecting ? `<div class="wb-p-selectbar">
            <span class="wb-p-select-count">已选 <b data-people-selected-count>${peopleSelected.size}</b> 人</span>
            <button type="button" data-act="people-select-all">全选</button>
            <button type="button" data-act="people-select-cancel">取消</button>
            <button type="button" class="wb-p-select-move" data-act="people-select-move"${peopleSelected.size ? '' : ' disabled'}>移动到分组</button>
        </div>` : `<div class="wb-p-tabs">
            ${[['all', '全部'], ['following', '关注'], ['featured', '精选'], ['group', '分组']].map(([key, label]) =>
                `<button class="wb-p-tab ${store.tab === key ? 'is-on' : ''}" data-people-tab="${key}">${label}</button>`).join('')}
        </div>`}
        <div class="wb-p-rows">${list}</div>
        <div class="wb-p-end">已经到底了~</div>
    </div>`;
}

// ---------------------------------------------------------------- 角色列表（自己的，不再跳原生）

function charListStore() {
    const s = wbSettings();
    if (!s.charList || typeof s.charList !== 'object') s.charList = {};
    const p = s.charList;
    if (!['all', 'following', 'featured', 'group', 'groups'].includes(p.tab)) p.tab = 'all';
    if (!['recent', 'oldest', 'name', 'name-desc'].includes(p.sort)) p.sort = 'recent';
    if (typeof p.query !== 'string') p.query = '';
    if (typeof p.tag !== 'string') p.tag = '';
    return p;
}

function charRows() {
    const store = charListStore();
    // 群组：ST 的 groups（不是角色的 tags 分组）
    if (store.tab === 'groups') {
        return (ctx().groups || []).map(group => ({
            id: group.id,
            name: group.name || '群组',
            thumb: /^(\/|http)/.test(group.avatar_url || '') ? group.avatar_url : '',
            isGroup: true,
            members: (group.members || []).length,
            chats: (group.chats || []).length,
            last: Number(group.date_last_chat) || 0,
        })).sort((a, b) => b.last - a.last);
    }
    let rows = (ctx().characters || []).map((char, index) => ({
        index,
        id: char.avatar,
        name: char.name || '未命名',
        thumb: charAvatarUrl(char.avatar),
        fav: Boolean(char.fav),
        tags: tagNamesFor(char.avatar),
        last: Number(char.date_last_chat) || 0,
    }));
    if (store.tab === 'following') rows = rows.filter(row => row.fav);
    if (store.tab === 'group') {
        // '' = 全部（不筛选）、'none' = 没有标签、其它 = 具体标签
        if (store.tag === 'none') rows = rows.filter(row => !row.tags.length);
        else if (store.tag) rows = rows.filter(row => row.tags.includes(store.tag));
    }
    const query = store.query.trim().toLowerCase();
    if (query) rows = rows.filter(row => row.name.toLowerCase().includes(query));
    const byName = (a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN');
    switch (store.sort) {
        case 'name': rows.sort(byName); break;
        case 'name-desc': rows.sort((a, b) => byName(b, a)); break;
        case 'oldest': rows.sort((a, b) => (a.last - b.last) || byName(a, b)); break;
        default: rows.sort((a, b) => (b.last - a.last) || byName(a, b));
    }
    return rows;
}

/** 角色列表的分组：读角色卡的 tags，点「分组」弹选择面板 */
/** 角色的分组 = 标签，同样分节：每个标签一条灰条 + 下面跟角色 */
function charSections() {
    const store = charListStore();
    if (store.tab !== 'group') return null;
    const base = charRows();
    if (store.tag === 'none') return [{ label: '未分组', rows: base }];
    if (store.tag) return [{ label: store.tag, rows: base }];
    const tags = charTags();
    const sections = tags.map(tag => ({ label: tag, rows: base.filter(row => row.tags.includes(tag)) }));
    sections.push({ label: '未分组', rows: base.filter(row => !row.tags.length) });
    return sections;
}

/** 1.19 的标签在 ctx().tagMap（avatar → 标签 id 数组）+ ctx().tags（id → 名字），不在角色卡上 */
function tagNamesFor(avatar) {
    const c = ctx();
    const map = c.tagMap;
    if (!map) return [];
    const ids = (map.characters && map.characters[avatar]) || map[avatar] || [];
    const defs = c.tags || [];
    return (Array.isArray(ids) ? ids : []).map(id => defs.find(tag => tag.id === id)?.name).filter(Boolean);
}

function charTags() {
    const names = new Set();
    for (const char of ctx().characters || []) {
        for (const name of tagNamesFor(char.avatar)) names.add(name);
    }
    return [...names];
}

function openCharTagPicker() {
    const store = charListStore();
    const tags = charTags();
    showSheet(`
        <div class="wb-sheet-title">分组（角色标签）</div>
        <button class="wb-sheet-row is-left ${store.tag ? '' : 'is-on'}" data-pick="t:">全部</button>
        <button class="wb-sheet-row is-left ${store.tag === 'none' ? 'is-on' : ''}" data-pick="t:none">未分组</button>
        ${tags.map(tag => `<button class="wb-sheet-row is-left ${store.tag === tag ? 'is-on' : ''}" data-pick="t:${esc(tag)}">${esc(tag)}</button>`).join('')}
        <button class="wb-sheet-row is-left" data-pick="manage">⚙ 设置标签</button>
        <button class="wb-sheet-row is-cancel" data-pick="cancel">取消</button>
    `, pick => {
        if (pick === 'manage') {
            closeSheet();
            // 接原生标签管理：它把入口挂在 .tags_view 上（document 代理，元素隐藏也能触发）
            document.querySelector('.tags_view')?.click();
            return;
        }
        if (pick === 'cancel') {
            closeSheet();
            return;
        }
        if (!pick.startsWith('t:')) return;
        charListStore().tag = pick.slice(2);
        charListStore().tab = 'group';
        // 弹层不关（方便连续切换）：把当前选中项的高亮立刻挪到被点的标签上
        document.querySelectorAll('#wb-sheet [data-pick^="t:"]').forEach(btn => {
            btn.classList.toggle('is-on', btn.dataset.pick === pick);
        });
        setView('chars');
    });
}

function charRow(row) {
    if (row.isGroup) {
        const initial = esc((row.name || '群').slice(0, 1));
        return `<div class="wb-p-row" data-group-open="${esc(row.id)}">
            <span class="wb-p-avatar">${row.thumb ? `<img src="${esc(row.thumb)}" alt="" loading="lazy" onerror="this.remove()">` : `<span class="wb-p-ph">${initial}</span>`}${verifyBadge('blue')}</span>
            <div class="wb-p-main">
                <div class="wb-p-name">${esc(row.name)}</div>
                <div class="wb-p-sub">${row.members} 个角色 · ${row.chats} 个对话</div>
            </div>
            <button class="wb-p-follow is-on" data-group-open="${esc(row.id)}">打开</button>
            <button class="wb-p-more" data-group-menu="${esc(row.id)}" title="更多"><i class="fa-solid fa-ellipsis"></i></button>
        </div>`;
    }
    const deco = charDeco(row.id);
    const when = row.last ? new Date(row.last).toLocaleDateString('zh-CN') : '';
    return `<div class="wb-p-row" data-char-id="${esc(row.id)}">
        <span class="wb-p-avatar${deco.frame ? ' has-frame' : ''}">${row.thumb ? `<img src="${esc(row.thumb)}" alt="" loading="lazy" onerror="this.remove()">` : ''}${frameHtml(deco)}${verifyBadge(deco.verify)}</span>
        <div class="wb-p-main">
            <div class="wb-p-name"><span class="wb-p-nametext ${deco.level ? 'wb-vip-name' : ''}">${esc(row.name)}</span>${vipBadge(deco.level, deco.vipStyle)}</div>
            <div class="wb-p-sub">${row.tags.length ? esc(row.tags.join(' · ')) : (when ? `最近聊过 · ${esc(when)}` : '还没聊过')}</div>
        </div>
        <button class="wb-p-follow ${row.fav ? 'is-on' : ''}" data-char-follow="${esc(row.id)}">${row.fav ? '✓已关注' : '+关注'}</button>
        <button class="wb-p-more" data-char-menu="${esc(row.id)}" title="更多"><i class="fa-solid fa-ellipsis"></i></button>
    </div>`;
}

function viewChars() {
    const store = charListStore();
    const list = listHtml('chars') || charEmptyHtml();
    return `<div class="wb-page wb-people">
        <header class="wb-p-head">
            <span class="wb-back" data-act="back">‹</span>
            <strong class="wb-p-title">角色</strong>
            <span class="wb-p-icon" data-act="chars-more" title="更多"><i class="fa-solid fa-ellipsis"></i></span>
            <span class="wb-p-icon" data-act="chars-new" title="新建角色"><i class="fa-solid fa-plus"></i></span>
        </header>
        <div class="wb-p-search">
            <i class="fa-solid fa-magnifying-glass"></i>
            <input data-char-search type="search" placeholder="搜索角色" autocomplete="off" enterkeyhint="search" value="${esc(store.query)}">
        </div>
        <div class="wb-p-tabs">
            ${[['all', '全部'], ['following', '关注'], ['featured', '精选'], ['group', '分组'], ['groups', '群组']].map(([key, label]) =>
                `<button class="wb-p-tab ${store.tab === key ? 'is-on' : ''}" data-char-tab="${key}">${label}</button>`).join('')}
        </div>
        <div class="wb-p-rows">${list}</div>
        <div class="wb-p-end">已经到底了~</div>
    </div>`;
}

function togglePersonaFollow(id) {
    const store = peopleStore();
    if (store.following[id]) delete store.following[id];
    else store.following[id] = true;
    try { ctx().saveSettingsDebounced(); } catch { /* 忽略 */ }
    setView('people');
}

/** 简易输入弹层：一个输入框 + 取消/确定 */
function askName(title, placeholder, callback, options = {}) {
    document.getElementById('wb-ask')?.remove();
    const box = document.createElement('div');
    box.id = 'wb-ask';
    const initialValue = options.value != null ? String(options.value) : '';
    const maxLength = Number(options.maxlength) > 0 ? Math.round(Number(options.maxlength)) : 20;
    box.innerHTML = `
        <div class="wb-sheet-mask" data-ask="cancel"></div>
        <div class="wb-sheet-panel">
            <div class="wb-sheet-title">${esc(title)}</div>
            <label class="wb-decor-source"><input data-ask-input maxlength="${maxLength}" placeholder="${esc(placeholder)}" value="${esc(initialValue)}"></label>
            <div class="wb-decor-actions">
                <button class="wb-sheet-row is-cancel" data-ask="cancel">取消</button>
                <button class="wb-sheet-row" data-ask="ok">确定</button>
            </div>
        </div>`;
    document.body.appendChild(box);
    const input = box.querySelector('[data-ask-input]');
    requestAnimationFrame(() => {
        input?.focus();
        if (options.select) input?.select();
    });
    box.addEventListener('click', event => {
        const action = event.target.closest('[data-ask]')?.dataset.ask;
        if (action === 'cancel') {
            box.remove();
            return;
        }
        if (action === 'ok') {
            const value = input?.value?.trim() || '';
            box.remove();
            if (value) callback(value);
        }
    });
    input?.addEventListener('keydown', event => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        box.querySelector('[data-ask="ok"]')?.click();
    });
}

function newPeopleGroup() {
    askName('新建分组', '分组名', name => {
        const store = peopleStore();
        if (!store.folders.includes(name)) store.folders.push(name);
        store.group = name;
        try { ctx().saveSettingsDebounced(); } catch { /* 忽略 */ }
        setView('people');
    });
}

// ---------------------------------------------------------------- 菜单动作（照 srBook manage.js 抄）

/** 自绘确认弹层：跟别的弹层长一样，不用原生 popup */
function confirmSheet(text, okLabel = '删除') {
    return new Promise(resolve => {
        showSheet(`
            <div class="wb-sheet-title">确认</div>
            <div class="wb-sheet-text">${text}</div>
            <button class="wb-sheet-row is-danger" data-pick="yes">${esc(okLabel)}</button>
            <button class="wb-sheet-row is-cancel" data-pick="no">取消</button>
        `, pick => {
            closeSheet();
            resolve(pick === 'yes');
        }, '', () => resolve(false));
        // 确认框也可能从 #wb-decor / #wb-crop 等更高层级的面板里弹出，必须压在它们上面
        const sheet = document.getElementById('wb-sheet');
        if (sheet) sheet.style.zIndex = '2147483650';
    });
}

function charOf(id) {
    return (ctx().characters || []).find(char => char.avatar === id) || null;
}

/** 原生编辑页收起前，把它上面的收藏 ★ / 名字同步回**这次打开的角色**。
 *  按 avatar 找对象，不用数组下标（下标会因删除/重排变化，旧下标会写到别人身上）。 */
function syncEditorStateToLocal(avatar) {
    const form = document.getElementById('rm_ch_create_block');
    if (!form || getComputedStyle(form).display === 'none') return;
    const char = charOf(avatar);
    if (!char) return;
    const fav = document.getElementById('favorite_button');
    if (fav) char.fav = fav.classList.contains('fav_on');
    const name = document.getElementById('character_name_pole');
    if (name?.value) char.name = name.value;
}

function enterCharEdit(id, { keepSheet = false } = {}) {
    const index = (ctx().characters || []).findIndex(char => char.avatar === id);
    if (index < 0) {
        toast('找不到这个角色');
        return;
    }
    // 我们的界面继续盖着，等编辑表单切好了再一起露出来（否则中间会看到原生背景）
    const handle = openDrawerFromMenu('rightNavHolder', charOf(id)?.name || '角色编辑', {
        deferHide: true,
        // 进来时 ⋯ 菜单还开着，等面板露出来再收菜单，别让列表先冒一下
        onRevealed: keepSheet ? () => closeSheet() : null,
        onBeforeRestore: () => syncEditorStateToLocal(id),
    });
    if (!handle) return;

    // 别死等：先立刻试着切表单，没切好就每 90ms 重试，切好马上露（原来固定 420ms 太慢）
    const started = performance.now();
    let tries = 0;
    const attempt = () => {
        if (!handle.isActive()) return;
        tries += 1;
        try {
            select_selected_character(index);
        } catch (error) {
            console.warn('[WB] 切到编辑表单失败', error);
        }
        requestAnimationFrame(() => {
            if (!handle.isActive()) return;
            const form = document.getElementById('rm_ch_create_block');
            const ready = form && getComputedStyle(form).display !== 'none';
            if (ready || tries >= 6 || performance.now() - started > 1500) {
                requestAnimationFrame(() => { if (handle.isActive()) handle.reveal(); });
            } else {
                setTimeout(attempt, 90);
            }
        });
    };
    attempt();
}

/** 用户编辑：开面板 → 选中这个人 → 切好之后才隐藏左列（只留编辑表单）。
 *  注意别在开面板前调 getUserAvatars：那样原生打开面板时会显示空白（踩过） */
async function enterPersonaEdit(id) {
    // 名字已经在原生「当前人设」那一行里了，顶栏不再重复，只留 ✕
    const handle = openDrawerFromMenu('persona-management-button', '', {
        deferHide: true,
        onRevealed: () => closeSheet(),
    });
    if (!handle) return;

    const started = performance.now();
    let tries = 0;
    const attempt = async () => {
        if (!handle.isActive()) return;
        tries += 1;
        const node = document.querySelector(`#user_avatar_block .avatar-container[data-avatar-id="${CSS.escape(id)}"]`);
        if (node) {
            node.click();
        } else {
            // 原生人设列表分页，不在当前页就点不到 —— 直接用它自己的 setUserAvatar
            try { await setUserAvatar(id, { navigateToCurrent: false }); } catch { /* 忽略 */ }
        }
        if (!handle.isActive()) return;
        requestAnimationFrame(() => {
            if (!handle.isActive()) return;
            const form = document.querySelector('#PersonaManagement .persona_management_current_persona');
            const ready = form && form.offsetHeight > 40 && form.innerText.trim().length > 0;
            if (ready || tries >= 8 || performance.now() - started > 2000) {
                // 左列藏起来这一步必须放在「人设已渲染」之后，
                // 提前藏会让原生渲染不出右列表单
                document.body.classList.add('wb-persona-edit');
                stripPersonaChrome();
                // 只留「当前人设」往下：标题行/统计按钮/版本号/返回列表全部不抄
                requestAnimationFrame(() => { if (handle.isActive()) handle.reveal(); });
            } else {
                setTimeout(attempt, 90);
            }
        });
    };
    void attempt();
}

async function renameChar(id) {
    const char = charOf(id);
    if (!char) return;
    askName('重命名角色', char.name || '', async name => {
        if (!name || name === char.name) return;
        try {
            const response = await fetch('/api/characters/rename', {
                method: 'POST',
                headers: ctx().getRequestHeaders(),
                body: JSON.stringify({ avatar_url: id, new_name: name }),
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            await ctx().getCharacters?.();
            setView('chars');
            toast('已重命名');
        } catch (error) {
            console.warn('[WB] 重命名角色失败', error);
            toast('重命名失败，请用原生面板');
        }
    });
}

async function duplicateChar(id) {
    try {
        const response = await fetch('/api/characters/duplicate', {
            method: 'POST',
            headers: ctx().getRequestHeaders(),
            body: JSON.stringify({ avatar_url: id }),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        await ctx().getCharacters?.();
        setView('chars');
        toast('已复制一份');
    } catch (error) {
        console.warn('[WB] 复制角色失败', error);
        toast('复制失败，请用原生面板');
    }
}

function exportFileName(id, format) {
    const char = charOf(id);
    const base = String(char?.name || id || '角色').replace(/[\\/:*?"<>|]/g, '_').replace(/\.png$/i, '') || '角色';
    return `${base}.${format}`;
}

async function downloadCharacterCard(id, format) {
    try {
        const response = await fetch('/api/characters/export', {
            method: 'POST',
            headers: ctx().getRequestHeaders(),
            body: JSON.stringify({ avatar_url: id, format }),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = exportFileName(id, format);
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        toast('已导出');
    } catch (error) {
        console.warn('[WB] 导出角色失败', error);
        toast('导出失败');
    }
}

function exportChar(id) {
    if (!charOf(id)) return;
    showSheet(`
        <div class="wb-sheet-title">导出角色</div>
        <button class="wb-sheet-row" data-pick="png">PNG 角色卡</button>
        <button class="wb-sheet-row" data-pick="json">JSON 数据</button>
        <button class="wb-sheet-row is-cancel" data-pick="cancel">取消</button>
    `, pick => {
        closeSheet();
        if (pick === 'png' || pick === 'json') void downloadCharacterCard(id, pick);
    });
}

function editedCharacterAvatar() {
    const form = document.getElementById('form_create');
    if (!form || form.getAttribute('actiontype') !== 'editcharacter') return '';
    return String(document.getElementById('avatar_url_pole')?.value || '');
}

async function saveAndExportEditedCharacter(id, format) {
    // 和原生导出一样先保存当前编辑内容，再请求导出的角色卡文件
    try {
        await createOrEditCharacter();
    } catch (error) {
        console.warn('[WB] 导出前保存角色失败', error);
    }
    await downloadCharacterCard(id, format);
}

function openEditExportSheet() {
    const id = editedCharacterAvatar();
    if (!id) return false;
    showSheet(`
        <div class="wb-sheet-title">导出角色</div>
        <button class="wb-sheet-row" data-pick="png">PNG 角色卡</button>
        <button class="wb-sheet-row" data-pick="json">JSON 数据</button>
        <button class="wb-sheet-row is-cancel" data-pick="cancel">取消</button>
    `, pick => {
        closeSheet();
        if (pick === 'png' || pick === 'json') void saveAndExportEditedCharacter(id, pick);
    });
    return true;
}

function installEditExportIntercept() {
    if (globalThis.__wbEditExportIntercept) return;
    globalThis.__wbEditExportIntercept = true;
    // 编辑页的原生导出弹层 z-index 很低，会被二级页面板压住；直接在捕获阶段改成自己的格式选择。
    document.addEventListener('click', event => {
        const target = event.target instanceof Element ? event.target : null;
        const button = target?.closest('#rm_ch_create_block #export_button');
        if (!button || !editedCharacterAvatar()) return;
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        openEditExportSheet();
    }, true);
}

let deleteModeObserver = null;

/** 原生删除选择模式：给 body 挂类，收起态也能露出底部删除/取消条，并暂停评论栏占用。 */
function syncDeleteMode() {
    const bar = document.getElementById('dialogue_del_mes');
    const on = Boolean(bar) && getComputedStyle(bar).display !== 'none';
    const body = document.body;
    if (!body) return;
    if (body.classList.contains('wb-delete-mode') !== on) {
        body.classList.toggle('wb-delete-mode', on);
    }
}

function installDeleteModeSync() {
    if (deleteModeObserver) return;
    const bar = document.getElementById('dialogue_del_mes');
    if (!bar) return;
    deleteModeObserver = new MutationObserver(syncDeleteMode);
    deleteModeObserver.observe(bar, { attributes: true, attributeFilter: ['style', 'class'] });
    syncDeleteMode();
}

async function deleteChar(id) {
    const char = charOf(id);
    if (!(await confirmSheet(`确定删除「${esc(char?.name || '角色')}」？<br>角色卡文件会被删掉，聊天记录保留。`, '删除'))) return;
    try {
        const response = await fetch('/api/characters/delete', {
            method: 'POST',
            headers: ctx().getRequestHeaders(),
            body: JSON.stringify({ avatar_url: id, delete_chats: false }),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const arr = ctx().characters || [];
        const index = arr.findIndex(item => item.avatar === id);
        if (index >= 0) arr.splice(index, 1);
        // 清掉只属于这个角色的扩展数据；按 chat key 的收藏/卡片装饰也随之失效
        const wb = wbSettings();
        const removedCards = Object.entries(wb.cards || {})
            .filter(([key]) => key.startsWith(`c:${id}::`))
            .map(([, value]) => value);
        const oldImages = collectUploadedImageUrls([wb.chars?.[id], removedCards]);
        if (wb.chars) delete wb.chars[id];
        purgeChatDecorKeys(wb, key => key.startsWith(`c:${id}::`));
        const saved = await saveSettingsConfirmed();
        // 只有设置确认落盘后才回收；否则服务器里还保存着旧引用，误删文件会变成坏图
        if (saved) queueDeletedImages(oldImages);
        setView('chars');
        toast('已删除');
    } catch (error) {
        console.warn('[WB] 删除角色失败', error);
        toast('删除失败，请用原生面板');
    }
}

function enterCharChat(id) {
    const index = (ctx().characters || []).findIndex(char => char.avatar === id);
    if (index < 0) return;
    void ctx().selectCharacterById?.(index);
}

// ---- persona ----

function personaName(id) {
    return String((ctx().powerUserSettings?.personas || {})[id] || id);
}

function selectPersona(id) {
    const node = document.querySelector(`#user_avatar_block .avatar-container[data-avatar-id="${CSS.escape(id)}"]`);
    if (node) node.click();
    else {
        try { ctx().executeSlashCommandsWithOptions?.(`/persona-set mode=lookup "${id}"`); }
        catch { toast('切换失败，请用原生用户设定面板'); return; }
    }
    // 不更新 lastUsed、也不整列重排：选完这一行原地微微变色就行，别飞上去
    markCurrentPersona(id);
    toast(`已切换到 ${personaName(id)}`);
}

/** 用户编辑页只保留「当前人设」往下：把 #persona-management-block 之前的所有兄弟
 *  （用户设定管理标题、使用统计/备份/恢复、版本号、返回列表…）统统藏掉，
 *  这样不管原生/插件怎么改结构，起点都是「当前人设」那一行 */
function stripPersonaChrome() {
    const block = document.getElementById('persona-management-block');
    if (!block) return;
    let sibling = block.previousElementSibling;
    while (sibling) {
        sibling.style.display = 'none';
        sibling = sibling.previousElementSibling;
    }
}

/** 只改行的「当前」标记，不动顺序 */
function markCurrentPersona(id) {
    const page = app()?.querySelector('.wb-people');
    if (!page) return;
    for (const row of page.querySelectorAll('.wb-p-row')) {
        const on = row.dataset.peopleId === id;
        row.classList.toggle('is-current', on);
        const nameBox = row.querySelector('.wb-p-name');
        const chip = nameBox?.querySelector('.wb-p-cur');
        if (on && nameBox && !chip) nameBox.insertAdjacentHTML('beforeend', '<span class="wb-p-cur">当前</span>');
        if (!on && chip) chip.remove();
    }
}

async function renamePersona(id) {
    const name = personaName(id);
    askName('重命名用户', name, async next => {
        if (!next || next === name) return;
        const c = ctx();
        if (!c.powerUserSettings.personas) c.powerUserSettings.personas = {};
        const wasCurrent = String(c.user_avatar || '') === String(id);
        c.powerUserSettings.personas[id] = next;
        // 当前用户改名时，酒馆的 name1 不会自己从 personas 映射更新；走原生 setUserName
        if (wasCurrent) setUserName(next, { toastPersonaNameChange: false });
        const saved = await saveSettingsConfirmed();
        if (!saved) {
            c.powerUserSettings.personas[id] = name;
            if (wasCurrent) setUserName(name, { toastPersonaNameChange: false });
            toast('重命名失败');
            return;
        }
        try {
            const renamedEvent = c.eventTypes?.PERSONA_RENAMED || c.event_types?.PERSONA_RENAMED;
            if (renamedEvent) await c.eventSource.emit(renamedEvent, { avatarId: id, oldName: name, newName: next });
        } catch { /* 其它监听者失败不影响已保存的改名 */ }
        try { await getUserAvatars(true, id); } catch { /* 原生面板没开时渲染失败可忽略 */ }
        setView('people');
        toast('已重命名');
    });
}

async function duplicatePersona(id) {
    const c = ctx();
    const name = personaName(id);
    try {
        const response = await fetch(`/thumbnail?type=persona&file=${encodeURIComponent(id)}`, { cache: 'no-cache' });
        if (!response.ok) throw new Error('读取头像失败');
        const blob = await response.blob();
        const newId = `${Date.now()}.png`;
        const form = new FormData();
        form.append('avatar', new File([blob], 'avatar.png', { type: blob.type || 'image/png' }));
        form.append('overwrite_name', newId);
        const upload = await fetch('/api/avatars/upload', {
            method: 'POST',
            headers: c.getRequestHeaders({ omitContentType: true }),
            body: form,
        });
        if (!upload.ok) throw new Error('上传失败');
        const copyName = `${name}（副本）`;
        c.powerUserSettings.personas[newId] = copyName;
        const desc = c.powerUserSettings.persona_descriptions;
        if (desc && desc[id]) c.powerUserSettings.persona_descriptions[newId] = JSON.parse(JSON.stringify(desc[id]));
        const store = peopleStore();
        if (store.assign[id]) store.assign[newId] = store.assign[id];
        if (store.following[id]) store.following[newId] = store.following[id];
        const saved = await saveSettingsConfirmed();
        if (!saved) {
            // 设置没落盘：撤销内存条目并删掉刚上传的头像，别留下没有主人的文件/僵尸用户
            delete c.powerUserSettings.personas[newId];
            if (desc) delete c.powerUserSettings.persona_descriptions[newId];
            delete store.assign[newId];
            delete store.following[newId];
            try {
                await fetch('/api/avatars/delete', {
                    method: 'POST',
                    headers: c.getRequestHeaders(),
                    body: JSON.stringify({ avatar: newId }),
                });
            } catch { /* 清理失败不覆盖原始错误提示 */ }
            toast('复制失败');
            return;
        }
        try {
            const createdEvent = c.eventTypes?.PERSONA_CREATED || c.event_types?.PERSONA_CREATED;
            if (createdEvent) {
                await c.eventSource.emit(createdEvent, {
                    avatarId: newId,
                    name: copyName,
                    description: c.powerUserSettings.persona_descriptions?.[newId]?.description || '',
                    title: c.powerUserSettings.persona_descriptions?.[newId]?.title || '',
                    duplicatedFromAvatarId: id,
                });
            }
        } catch { /* 忽略其它监听者异常 */ }
        try { await getUserAvatars(true, newId); } catch { /* 原生面板没开可忽略 */ }
        setView('people');
        toast('已复制一份');
    } catch (error) {
        console.warn('[WB] 复制用户失败', error);
        toast('复制失败，请用原生面板');
    }
}

async function deletePersona(id) {
    const name = personaName(id);
    if (!(await confirmSheet(`确定删除「${esc(name)}」？<br>头像文件会一起删掉。`, '删除'))) return;
    const c = ctx();
    const pu = c.powerUserSettings || {};
    const wasCurrent = String(c.user_avatar || '') === String(id);
    let configCommitted = false;
    const wb = wbSettings();
    const people = peopleStore();
    const chatMeta = c.chatMetadata;
    const snapshot = {
        persona: pu.personas?.[id],
        hadPersona: Boolean(pu.personas && Object.prototype.hasOwnProperty.call(pu.personas, id)),
        description: pu.persona_descriptions?.[id],
        hadDescription: Boolean(pu.persona_descriptions && Object.prototype.hasOwnProperty.call(pu.persona_descriptions, id)),
        hadDefault: Object.prototype.hasOwnProperty.call(pu, 'default_persona'),
        defaultPersona: pu.default_persona,
        hadChatPersona: Boolean(chatMeta && Object.prototype.hasOwnProperty.call(chatMeta, 'persona')),
        chatPersona: chatMeta?.persona,
        hadWbChar: Boolean(wb.chars && Object.prototype.hasOwnProperty.call(wb.chars, id)),
        wbChar: wb.chars?.[id],
        hadAssign: Object.prototype.hasOwnProperty.call(people.assign, id),
        assign: people.assign[id],
        hadFollowing: Object.prototype.hasOwnProperty.call(people.following, id),
        following: people.following[id],
        hadLastUsed: Object.prototype.hasOwnProperty.call(people.lastUsed, id),
        lastUsed: people.lastUsed[id],
    };
    const restoreConfig = () => {
        if (!pu.personas) pu.personas = {};
        if (snapshot.hadPersona) pu.personas[id] = snapshot.persona;
        else delete pu.personas[id];
        if (snapshot.hadDescription) {
            if (!pu.persona_descriptions) pu.persona_descriptions = {};
            pu.persona_descriptions[id] = snapshot.description;
        } else if (pu.persona_descriptions) delete pu.persona_descriptions[id];
        if (snapshot.hadDefault) pu.default_persona = snapshot.defaultPersona;
        else delete pu.default_persona;
        if (chatMeta) {
            if (snapshot.hadChatPersona) chatMeta.persona = snapshot.chatPersona;
            else delete chatMeta.persona;
        }
        if (!wb.chars) wb.chars = {};
        if (snapshot.hadWbChar) wb.chars[id] = snapshot.wbChar;
        else delete wb.chars[id];
        for (const [field, hadKey, value] of [
            ['assign', 'hadAssign', 'assign'],
            ['following', 'hadFollowing', 'following'],
            ['lastUsed', 'hadLastUsed', 'lastUsed'],
        ]) {
            if (snapshot[hadKey]) people[field][id] = snapshot[value];
            else delete people[field][id];
        }
    };
    try {
        // 先移除配置并确认落盘，成功了才动不可恢复的头像文件。
        // 反序在设置保存失败时会留下“服务器还记着用户、头像却已删”的幽灵用户。
        delete pu.personas[id];
        if (pu.persona_descriptions) delete pu.persona_descriptions[id];
        if (pu.default_persona === id) pu.default_persona = null;
        if (c.chatMetadata?.persona === id) delete c.chatMetadata.persona;
        // 清掉扩展里只属于这个用户的装饰/分组/关注/排序记录
        const oldImages = collectUploadedImageUrls(wb.chars?.[id]);
        if (wb.chars) delete wb.chars[id];
        delete people.assign[id];
        delete people.following[id];
        delete people.lastUsed[id];
        // 本地状态已删：先把用户列表重画，界面立刻消失，不等后面的网络保存/原生列表刷新
        setView('people');
        // 删除的是当前用户：像原生一样立刻选一个替代用户，别让 user_avatar/name1 继续指向已删文件
        let replacement = '';
        if (wasCurrent) {
            const remaining = Object.keys(pu.personas || {});
            if (pu.default_persona && pu.personas?.[pu.default_persona]) replacement = pu.default_persona;
            else replacement = remaining[0] || '';
            if (replacement) {
                try {
                    await setUserAvatar(replacement, { toastPersonaNameChange: false, navigateToCurrent: false });
                } catch (error) {
                    console.warn('[WB] 切换替代用户失败', error);
                    setUserName(personaName(replacement), { toastPersonaNameChange: false });
                }
            }
        }
        const saved = await saveSettingsConfirmed();
        if (!saved) {
            restoreConfig();
            if (wasCurrent) {
                try {
                    await setUserAvatar(id, { toastPersonaNameChange: false, navigateToCurrent: false });
                } catch (error) {
                    console.warn('[WB] 恢复当前用户失败', error);
                    setUserName(name, { toastPersonaNameChange: false });
                }
            }
            setView('people');
            try { ctx().saveSettingsDebounced(); } catch { /* 内存已恢复，交给下一次原生保存 */ }
            toast('删除失败，已恢复用户');
            return false;
        }
        configCommitted = true;
        let avatarDeleted = false;
        try {
            const response = await fetch('/api/avatars/delete', {
                method: 'POST',
                headers: c.getRequestHeaders(),
                body: JSON.stringify({ avatar: id }),
            });
            if (response.ok || response.status === 404) avatarDeleted = true;
        } catch (error) {
            console.warn('[WB] 删除用户头像请求失败', error);
        }
        if (!avatarDeleted) {
            // 网络中断时请求可能已在服务器成功：回读头像列表再决定是否回滚配置。
            try {
                const list = await getUserAvatars(false);
                if (Array.isArray(list)) avatarDeleted = !list.includes(id);
            } catch { /* 查不到状态就按未删除回滚，保住可继续使用的用户 */ }
        }
        if (!avatarDeleted) {
            restoreConfig();
            if (wasCurrent) {
                try {
                    await setUserAvatar(id, { toastPersonaNameChange: false, navigateToCurrent: false });
                } catch (error) {
                    console.warn('[WB] 恢复当前用户失败', error);
                    setUserName(name, { toastPersonaNameChange: false });
                }
            }
            setView('people');
            const restored = await saveSettingsConfirmed();
            toast(restored ? '删除失败，已恢复用户' : '删除失败，且恢复设置未保存');
            return false;
        }
        queueDeletedImages(oldImages);
        try {
            const deletedEvent = c.eventTypes?.PERSONA_DELETED || c.event_types?.PERSONA_DELETED;
            if (deletedEvent) await c.eventSource.emit(deletedEvent, { avatarId: id, name });
        } catch { /* 忽略其它监听者异常 */ }
        try { await getUserAvatars(true); } catch { /* 原生面板没开可忽略 */ }
        toast('已删除');
        return true;
    } catch (error) {
        console.warn('[WB] 删除用户失败', error);
        if (!configCommitted) {
            restoreConfig();
            setView('people');
            toast('删除失败，请用原生面板');
        } else {
            toast('用户配置已移除，但后续清理未完成');
        }
        return false;
    }
}

function movePersonaToFolder(id) {
    const store = peopleStore();
    const folders = store.folders;
    showSheet(`
        <div class="wb-sheet-title">移动至分组</div>
        ${folders.map(name => `<button class="wb-sheet-row" data-pick="f:${esc(name)}">${esc(name)}${store.assign[id] === name ? ' ✓' : ''}</button>`).join('')}
        <button class="wb-sheet-row" data-pick="f:none">未分组</button>
        <button class="wb-sheet-row is-cancel" data-pick="cancel">取消</button>
    `, pick => {
        closeSheet();
        if (pick === 'cancel') return;
        if (pick.startsWith('f:')) {
            const name = pick.slice(2);
            if (name === 'none') delete store.assign[id];
            else store.assign[id] = name;
            try { ctx().saveSettingsDebounced(); } catch { /* 忽略 */ }
            setView('people');
        }
    });
}

/** 连接至当前角色：往 persona_descriptions[id].connections 里塞一条 */
function connectPersonaToCurrentChar(id) {
    const c = ctx();
    // ST 1.19 关闭对话时会清掉 characterId。用户列表只能从菜单页进，
    // 所以从聊天页点 ＋ 过来时，用记下的那个对话所属角色作为「当前角色」。
    const back = state.menuReturnChat;
    const char = (c.characters || [])[c.characterId]
        || (back && !back.isGroup ? (c.characters || []).find(item => item.avatar === back.avatar) : null);
    if (!char) {
        toast('当前没有选中的角色');
        return;
    }
    const pu = c.powerUserSettings || {};
    if (!pu.persona_descriptions) pu.persona_descriptions = {};
    if (!pu.persona_descriptions[id] || typeof pu.persona_descriptions[id] !== 'object') pu.persona_descriptions[id] = {};
    const desc = pu.persona_descriptions[id];
    if (!Array.isArray(desc.connections)) desc.connections = [];
    if (desc.connections.some(item => item?.type === 'character' && item?.id === char.avatar)) {
        toast('已经连过了');
        return;
    }
    desc.connections.push({ type: 'character', id: char.avatar });
    try { c.saveSettingsDebounced?.(); } catch { /* 忽略 */ }
    setView('people');
    toast(`已连接至 ${char.name}`);
}

function openPersonaMenu(id) {
    const row = personaList().find(item => item.id === id);
    if (!row) return;
    const items = [
        ['decor', '装饰（认证 / 会员）'],
        ['edit', '进入编辑'],
        ['select', '选择当前设定'],
        ['rename', '重命名'],
        ['copy', '复制'],
        ['export', '导出此设定'],
        ['move', '移动至分组'],
        ['delete', '删除'],
        ['connect', '连接至当前角色'],
    ];
    showSheet(`
        <div class="wb-sheet-title">${esc(row.name)}</div>
        ${items.map(([key, label]) => `<button class="wb-sheet-row ${key === 'delete' ? 'is-danger' : ''} ${key === 'select' && row.isCurrent ? 'is-disabled' : ''}" data-pick="${key}">${label}</button>`).join('')}
        <button class="wb-sheet-row is-cancel" data-pick="cancel">取消</button>
    `, pick => {
        // 「进入编辑」要等面板露出来再收菜单，否则中间会先看到列表（看着像闪一下）
        const keepSheet = pick === 'edit';
        if (!keepSheet) closeSheet();
        if (pick === 'decor') openCharDecor(id, row.name);
        if (pick === 'edit') void enterPersonaEdit(id);
        if (pick === 'select' && !row.isCurrent) selectPersona(id);
        if (pick === 'rename') renamePersona(id);
        if (pick === 'copy') void duplicatePersona(id);
        if (pick === 'export') exportPersona(id);
        if (pick === 'move') movePersonaToFolder(id);
        if (pick === 'connect') connectPersonaToCurrentChar(id);
        if (pick === 'delete') void deletePersona(id);
    });
}

function openGroupChatNow(id) {
    const group = (ctx().groups || []).find(item => item.id === id);
    if (!group) return;
    const chatId = group.chat_id || group.chats?.[0];
    if (!chatId) {
        toast('这个群组还没有对话');
        return;
    }
    // ST 的 ctx.openGroupChat 只会载入群聊，不会选中群组（selected_group 仍为空）。
    // 必须走原生 openGroupById，它才会把群设为当前群并载入 chat_id。
    if (!group.chat_id) group.chat_id = chatId;
    void openGroupById(String(group.id));
}

// ---------------------------------------------------------------- 设置世界书（照 srBook）

let worldDraft = null;

function worldKeyOf(id) {
    return String(id).replace(/\.[^.]+$/, '');
}

function openWorldSheet(id) {
    const char = charOf(id);
    const key = worldKeyOf(id);
    const extras = world_info?.charLore?.find(entry => entry.name === key)?.extraBooks || [];
    worldDraft = {
        id,
        key,
        primary: char?.data?.extensions?.world || '',
        extras: new Set(Array.isArray(extras) ? extras : []),
    };
    const names = ctx().getWorldInfoNames?.() || [];
    showSheet(`
        <div class="wb-sheet-title">设置世界书</div>
        <div class="wb-world-field">主要世界书</div>
        <div class="wb-world-list">
            <label class="wb-world-choice"><input type="radio" name="wb-world-primary" value="" ${worldDraft.primary ? '' : 'checked'}><span class="wb-world-mark"></span><span>不绑定</span></label>
            ${names.map(name => `<label class="wb-world-choice"><input type="radio" name="wb-world-primary" value="${esc(name)}" ${worldDraft.primary === name ? 'checked' : ''}><span class="wb-world-mark"></span><span>${esc(name)}</span></label>`).join('')}
        </div>
        <div class="wb-world-field">附加世界书</div>
        <div class="wb-world-list">
            ${names.map(name => `<label class="wb-world-choice"><input type="checkbox" name="wb-world-extra" value="${esc(name)}" ${worldDraft.extras.has(name) ? 'checked' : ''}><span class="wb-world-mark"></span><span>${esc(name)}</span></label>`).join('')}
        </div>
        <button class="wb-sheet-row" data-pick="save">确定</button>
        <button class="wb-sheet-row is-cancel" data-pick="cancel">取消</button>
    `, pick => {
        if (pick === 'cancel') {
            worldDraft = null;
            closeSheet();
            return;
        }
        if (pick === 'save') void saveWorldSheet();
    }, 'wb-world-panel');
}

async function saveWorldSheet() {
    const draft = worldDraft;
    if (!draft) return;
    const primary = document.querySelector('#wb-sheet input[name="wb-world-primary"]:checked')?.value || '';
    const extras = [...document.querySelectorAll('#wb-sheet input[name="wb-world-extra"]:checked')].map(node => node.value);
    worldDraft = null;
    closeSheet();
    // 主要世界书没保存成功时不要继续写附加世界书，否则会出现一半新一半旧却提示「已保存」
    const primarySaved = await applyPrimaryWorld(draft.id, primary);
    if (!primarySaved) return;
    const extrasSaved = await applyAuxWorlds(draft.key, extras);
    if (extrasSaved) toast('已保存');
}

async function applyPrimaryWorld(id, world) {
    try {
        const response = await fetch('/api/characters/merge-attributes', {
            method: 'POST',
            headers: ctx().getRequestHeaders(),
            // 用单角色模式：失败会返回非 2xx。批量模式哪怕卡片校验失败也返回 200 + failed:[id]，
            // 只看 response.ok 会把失败当成功写入内存，刷新后又回到旧值。
            body: JSON.stringify({ avatar: id, data: { extensions: { world } } }),
        });
        if (!response.ok) {
            let detail = '';
            try { detail = (await response.json())?.message || ''; } catch { /* 非 JSON 响应 */ }
            throw new Error(detail || `HTTP ${response.status}`);
        }
        const char = charOf(id);
        if (char) {
            char.data = char.data || {};
            char.data.extensions = char.data.extensions || {};
            char.data.extensions.world = world;
        }
        return true;
    } catch (error) {
        console.warn('[WB] 设置主要世界书失败', error);
        toast('设置主要世界书失败');
        return false;
    }
}

/** 附加世界书也等设置真正落盘；失败时恢复原生 charLore，不能先报「已保存」。
 *  不走原生 charSetAuxWorlds：它在 menu_type === 'create' 时会写到 create_save.extra_books，
 *  从现有角色列表进来时如果原生状态残留 create，会静默写错地方。 */
async function applyAuxWorlds(key, books) {
    if (!key) {
        toast('附加世界书保存失败');
        return false;
    }
    const prev = Array.isArray(world_info.charLore)
        ? JSON.parse(JSON.stringify(world_info.charLore))
        : null;
    const charLore = Array.isArray(world_info.charLore) ? world_info.charLore : [];
    const idx = charLore.findIndex(entry => entry.name === key);
    const next = [...new Set((Array.isArray(books) ? books : []).filter(Boolean).map(String))];
    if (next.length === 0) {
        if (idx !== -1) charLore.splice(idx, 1);
    } else if (idx === -1) {
        charLore.push({ name: key, extraBooks: next });
    } else {
        charLore[idx] = { ...charLore[idx], extraBooks: next };
    }
    world_info.charLore = charLore;
    const saved = await saveSettingsConfirmed();
    if (!saved) {
        if (prev === null) delete world_info.charLore;
        else world_info.charLore = prev;
        toast('附加世界书保存失败');
        return false;
    }
    // 关联世界书属于世界书设置。补发原生的 WORLDINFO_SETTINGS_UPDATED，
    // 让预设 token 刷新走它的快速路径（80ms 调度），而不是只靠 SETTINGS_UPDATED 的 250ms 调度。
    try {
        const c = ctx();
        const type = c.eventTypes?.WORLDINFO_SETTINGS_UPDATED;
        if (type && typeof c.eventSource?.emit === 'function') void c.eventSource.emit(type);
    } catch { /* 通知失败不影响已经落盘的设置 */ }
    return true;
}

// ---------------------------------------------------------------- 群组

function groupOf(id) {
    return (ctx().groups || []).find(item => String(item.id) === String(id)) || null;
}

/** 进入群组编辑：开右面板后用原生 openGroupById 选中群组，等 menuType 变成 group_edit */
function enterGroupEdit(id) {
    const group = groupOf(id);
    if (!group) return;
    const handle = openDrawerFromMenu('rightNavHolder', String(group.name || '群组'), { deferHide: true });
    if (!handle) return;
    const started = performance.now();
    let tries = 0;
    const attempt = () => {
        if (!handle.isActive()) return;
        tries += 1;
        try {
            void openGroupById(String(id));
        } catch (error) {
            console.warn('[WB] 打开群组编辑失败', error);
        }
        requestAnimationFrame(() => {
            if (!handle.isActive()) return;
            const type = document.getElementById('right-nav-panel')?.dataset?.menuType;
            if (type === 'group_edit' || tries >= 8 || performance.now() - started > 2000) {
                requestAnimationFrame(() => { if (handle.isActive()) handle.reveal(); });
            } else {
                setTimeout(attempt, 120);
            }
        });
    };
    attempt();
}

function newGroup() {
    const handle = openDrawerFromMenu('rightNavHolder', '新建群组', { deferHide: true });
    if (!handle) return;
    const started = performance.now();
    let tries = 0;
    const attempt = () => {
        if (!handle.isActive()) return;
        tries += 1;
        for (const node of document.querySelectorAll('[id="rm_button_group_chats"]')) node.click();
        requestAnimationFrame(() => {
            if (!handle.isActive()) return;
            const type = document.getElementById('right-nav-panel')?.dataset?.menuType;
            if (type === 'group_create' || type === 'group_edit' || tries >= 8 || performance.now() - started > 2000) {
                requestAnimationFrame(() => { if (handle.isActive()) handle.reveal(); });
            } else {
                setTimeout(attempt, 120);
            }
        });
    };
    attempt();
}

function renameGroupById(id) {
    const group = groupOf(id);
    if (!group) return;
    askName('重命名群组', String(group.name || ''), async next => {
        if (!next || next === group.name) return;
        try {
            const response = await fetch('/api/groups/edit', {
                method: 'POST',
                headers: ctx().getRequestHeaders(),
                body: JSON.stringify({ ...group, name: next }),
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            group.name = next;
            setView('chars');
            toast('已重命名');
        } catch (error) {
            console.warn('[WB] 重命名群组失败', error);
            toast('重命名失败，请用原生面板');
        }
    });
}

async function deleteGroupById(id) {
    const group = groupOf(id);
    if (!group) return;
    if (!(await confirmSheet(`确定删除群组「${esc(String(group.name || ''))}」？<br>群组里的聊天文件会一起删掉。`, '删除'))) return;
    try {
        // 群聊文件会被原生一起删掉：先读出里面的装饰图引用，删除成功后再走全库核对回收
        const chatIds = [...new Set([...(Array.isArray(group.chats) ? group.chats : []), group.chat_id]
            .filter(Boolean).map(String))];
        const chatImages = [];
        await fetchPool(chatIds, 4, async chatId => {
            chatImages.push(...await collectChatImagesBeforeDelete({ isGroup: true, chatId }));
        });
        const response = await fetch('/api/groups/delete', {
            method: 'POST',
            headers: ctx().getRequestHeaders(),
            body: JSON.stringify({ id }),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const arr = ctx().groups || [];
        const index = arr.findIndex(item => String(item.id) === String(id));
        if (index >= 0) arr.splice(index, 1);
        const wb = wbSettings();
        const removedCards = Object.entries(wb.cards || {})
            .filter(([key]) => key.startsWith(`g:${id}::`))
            .map(([, value]) => value);
        const settingsImages = collectUploadedImageUrls([wb.chars?.[String(id)], removedCards]);
        if (wb.chars) delete wb.chars[String(id)];
        if (wb.groupFollowing) delete wb.groupFollowing[String(id)];
        purgeChatDecorKeys(wb, key => key.startsWith(`g:${id}::`));
        const saved = await saveSettingsConfirmed();
        if (saved) {
            queueDeletedImages([...new Set(chatImages)], { scanChats: true });
            queueDeletedImages(settingsImages);
        }
        setView('chars');
        toast('已删除');
    } catch (error) {
        console.warn('[WB] 删除群组失败', error);
        toast('删除失败，请用原生面板');
    }
}

function currentCharacterPrimaryWorld() {
    const c = ctx();
    if (c.groupId) return '';
    const char = (c.characters || [])[c.characterId];
    return String(char?.data?.extensions?.world || '');
}

function selectCharacterPrimaryWorldInEditor() {
    const worldName = currentCharacterPrimaryWorld();
    if (!worldName) return false;
    const names = ctx().getWorldInfoNames?.();
    if (Array.isArray(names) && names.length && !names.includes(worldName)) return false;
    try {
        openWorldInfoEditor(worldName);
        return true;
    } catch (error) {
        console.warn('[WB] 定位角色主要世界书失败', error);
        return false;
    }
}

/** 开世界书面板：全局世界书用原生多选（选完由 wireEvents 的 change 监听立刻 blur 去掉焦点高亮） */
function openWorldPanel({ fromChat = false } = {}) {
    const handle = openDrawerFromMenu('WI-SP-button', '世界书', { fromChat });
    if (fromChat && handle) {
        // 抽屉刚打开、还没完成这一帧布局时 jQuery :visible 可能为 false，等下一帧再选中角色主要世界书
        requestAnimationFrame(() => {
            if (handle.isActive()) selectCharacterPrimaryWorldInEditor();
        });
    }
}

function openGroupMenu(id) {
    const group = (ctx().groups || []).find(item => item.id === id);
    if (!group) return;
    showSheet(`
        <div class="wb-sheet-title">${esc(group.name || '群组')}</div>
        <button class="wb-sheet-row" data-pick="decor">装饰（认证 / 会员）</button>
        <button class="wb-sheet-row" data-pick="open">进入聊天</button>
        <button class="wb-sheet-row" data-pick="edit">进入编辑</button>
        <button class="wb-sheet-row" data-pick="rename">重命名</button>
        <button class="wb-sheet-row is-danger" data-pick="delete">删除</button>
        <button class="wb-sheet-row is-cancel" data-pick="cancel">取消</button>
    `, pick => {
        closeSheet();
        if (pick === 'decor') openCharDecor(id, String(group.name || '群组'));
        if (pick === 'open') openGroupChatNow(id);
        if (pick === 'edit') enterGroupEdit(id);
        if (pick === 'rename') renameGroupById(id);
        if (pick === 'delete') void deleteGroupById(id);
    });
}

/** 角色列表右上「⋯」：低频功能一律转发原生（照 srBook） */
function openCharMore() {
    showSheet(`
        <div class="wb-sheet-title">更多</div>
        <button class="wb-sheet-row" data-pick="import">导入角色</button>
        <button class="wb-sheet-row" data-pick="export">导出全部角色</button>
        <button class="wb-sheet-row" data-pick="manage">角色管理（批量）</button>
        <button class="wb-sheet-row" data-pick="tags">设置标签</button>
        <button class="wb-sheet-row is-cancel" data-pick="cancel">取消</button>
    `, pick => {
        closeSheet();
        if (pick === 'import') document.getElementById('character_import_button')?.click();
        if (pick === 'export') document.querySelector('#export_button, [data-i18n="Export"]')?.click();
        if (pick === 'manage') document.getElementById('rm_button_characters')?.click();
        if (pick === 'tags') document.querySelector('.tags_view')?.click();
    });
}

/** 新建角色：照 srBook —— 开原生右面板 → 点原生 #rm_button_create → 盯表单关闭后收抽屉回列表 */
async function newCharacter() {
    const drawer = document.getElementById('rightNavHolder');
    const content = drawer?.querySelector('.drawer-content');
    if (!content) {
        toast('找不到角色面板');
        return;
    }
    const handle = content.classList.contains('openDrawer')
        ? null
        : openDrawerFromMenu('rightNavHolder', '新建角色', { deferHide: true });
    const alive = () => (handle ? handle.isActive() : content.classList.contains('openDrawer'));

    // 同上：先立刻点原生「新建」，页面没出来再重试，出来就露
    const started = performance.now();
    let tries = 0;
    const attempt = () => {
        if (!alive()) return;
        tries += 1;
        const nodes = [...document.querySelectorAll('[id="rm_button_create"]')];
        for (const node of nodes) node.click();
        if (!nodes.length) {
            if (alive()) handle?.reveal();
            toast('找不到新建角色按钮');
            return;
        }
        requestAnimationFrame(() => {
            if (!alive()) return;
            const form = document.getElementById('rm_ch_create_block');
            const ready = form && getComputedStyle(form).display !== 'none';
            if (ready || tries >= 6 || performance.now() - started > 1500) {
                requestAnimationFrame(() => { if (alive()) handle?.reveal(); });
                watchCreateDone();
            } else {
                setTimeout(attempt, 90);
            }
        });
    };
    attempt();
}

/** 新建/编辑页收起（保存成功或取消）后，把原生抽屉关掉，回到我们的角色列表；
 *  不然原生只是把表单 display:none，抽屉还开着、menuType 停在 create */
function watchCreateDone() {
    const form = document.getElementById('rm_ch_create_block');
    if (!form || form.dataset.wbCreateWatch) return;
    form.dataset.wbCreateWatch = '1';

    let done = false;
    let formObserver = null;
    let drawerObserver = null;
    const finish = () => {
        if (done) return;
        done = true;
        formObserver?.disconnect();
        drawerObserver?.disconnect();
        delete form.dataset.wbCreateWatch;

        const next = document.querySelector('#rightNavHolder .drawer-content');
        if (next?.classList.contains('openDrawer')) {
            document.querySelector('#rightNavHolder .drawer-toggle')?.click();
        }
        setView('chars');
    };

    formObserver = new MutationObserver(() => {
        if (getComputedStyle(form).display === 'none') finish();
    });
    formObserver.observe(form, { attributes: true, attributeFilter: ['style', 'class'] });

    const content = document.querySelector('#rightNavHolder .drawer-content');
    if (content) {
        drawerObserver = new MutationObserver(() => {
            if (!content.classList.contains('openDrawer')) finish();
        });
        drawerObserver.observe(content, { attributes: true, attributeFilter: ['class'] });
    }
}

// ---------------------------------------------------------------- 标签

function nativeTagsList() {
    return (ctx().tags || []).filter(tag => tag && tag.id !== undefined);
}

function tagMapOf() {
    const map = ctx().tagMap || {};
    return map.characters || map;
}

function tagIdsOf(id) {
    const ids = tagMapOf()[id];
    return Array.isArray(ids) ? ids.map(String) : [];
}

/** 标签选择：点一下即时写进原生 tag_map，不关弹层 */
function tagPickRows(id) {
    const tags = nativeTagsList();
    const assigned = tagIdsOf(id);
    if (!tags.length) return '<div class="wb-p-empty">还没有标签，点下面「管理标签」去建</div>';
    return tags.map(tag => {
        const on = assigned.includes(String(tag.id));
        return `<button class="wb-sheet-row is-left wb-tagrow ${on ? 'is-on' : ''}" data-pick="t:${esc(String(tag.id))}">
            <span class="wb-tagdot" style="background:${esc(tag.color || '#d9d9d9')}"></span>
            <span class="wb-tagname">${esc(tag.name)}</span>
            <i class="fa-solid fa-check wb-tagcheck"></i>
        </button>`;
    }).join('');
}

function openTagPick(id) {
    const name = charOf(id)?.name || '角色';
    showSheet(`
        <div class="wb-sheet-title">${esc(name)} 的标签</div>
        ${tagPickRows(id)}
        <button class="wb-sheet-row" data-pick="manage">⚙ 管理标签</button>
        <button class="wb-sheet-row is-cancel" data-pick="done">完成</button>
    `, pick => {
        if (pick === 'manage') {
            closeSheet();
            document.querySelector('.tags_view')?.click();
            return;
        }
        if (pick === 'done') {
            closeSheet();
            setView('chars');
            return;
        }
        if (pick.startsWith('t:')) toggleCharacterTag(id, pick.slice(2));
    });
}

function toggleCharacterTag(id, tagId) {
    const tag = nativeTagsList().find(item => String(item.id) === String(tagId));
    if (!tag) return;
    const on = tagIdsOf(id).includes(String(tagId));
    try {
        if (on) removeTagFromEntity(tag, id);
        else addTagsToEntity(tag, id);
    } catch (error) {
        console.warn('[WB] 改标签失败', error);
        toast('改标签失败，请用原生面板');
        return;
    }
    const row = document.querySelector(`#wb-sheet .wb-tagrow[data-pick="t:${CSS.escape(String(tagId))}"]`);
    row?.classList.toggle('is-on', !on);
}

function openCharMenu(id) {
    const char = charOf(id);
    const group = (ctx().groups || []).find(item => item.id === id);
    if (!char && !group) return;
    if (group) {
        openGroupMenu(id);
        return;
    }
    const items = [
        ['decor', '装饰（认证 / 会员）'],
        ['edit', '进入编辑'],
        ['tags', '选择标签'],
        ['rename', '重命名'],
        ['copy', '复制'],
        ['export', '导出此设定'],
        ['world', '设置世界书'],
        ['switch', '进入聊天'],
        ['delete', '删除'],
    ];
    showSheet(`
        <div class="wb-sheet-title">${esc(char.name || '角色')}</div>
        ${items.map(([key, label]) => `<button class="wb-sheet-row ${key === 'delete' ? 'is-danger' : ''}" data-pick="${key}">${label}</button>`).join('')}
        <button class="wb-sheet-row is-cancel" data-pick="cancel">取消</button>
    `, pick => {
        const keepSheet = pick === 'edit';
        if (!keepSheet) closeSheet();
        if (pick === 'decor') openCharDecor(id, char.name || '');
        if (pick === 'edit') enterCharEdit(id, { keepSheet: true });
        if (pick === 'tags') openTagPick(id);
        if (pick === 'world') openWorldSheet(id);
        if (pick === 'rename') void renameChar(id);
        if (pick === 'copy') void duplicateChar(id);
        if (pick === 'export') void exportChar(id);
        if (pick === 'switch') enterCharChat(id);
        if (pick === 'delete') void deleteChar(id);
    });
}

/** 角色列表只重画行（搜索时不丢焦点） */
function refreshCharRows() {
    const page = app()?.querySelector('.wb-people');
    if (!page) return;
    const list = page.querySelector('.wb-p-rows');
    if (!list) return;
    list.innerHTML = listHtml('chars') || charEmptyHtml();
}

const SORT_MODES = [
    ['recent', '最近使用（新 → 旧）'],
    ['oldest', '最近使用（旧 → 新）'],
    ['name', '名字 A → Z'],
    ['name-desc', '名字 Z → A'],
];

/** 用户列表的「精选」：弹窗选排序 */
function openPeopleSort() {
    const store = peopleStore();
    showSheet(`
        <div class="wb-sheet-title">排序</div>
        ${SORT_MODES.map(([key, label]) =>
            `<button class="wb-sheet-row" data-pick="s:${key}">${label}${store.sort === key ? ' ✓' : ''}</button>`).join('')}
        <button class="wb-sheet-row is-cancel" data-pick="cancel">取消</button>
    `, pick => {
        closeSheet();
        if (!pick.startsWith('s:')) return;
        const current = peopleStore();
        current.sort = pick.slice(2);
        current.tab = 'featured';
        setView('people');
    });
}

/** 角色列表的「精选」：同一个弹窗 */
function openCharSort() {
    const store = charListStore();
    showSheet(`
        <div class="wb-sheet-title">排序</div>
        ${SORT_MODES.map(([key, label]) =>
            `<button class="wb-sheet-row" data-pick="s:${key}">${label}${store.sort === key ? ' ✓' : ''}</button>`).join('')}
        <button class="wb-sheet-row is-cancel" data-pick="cancel">取消</button>
    `, pick => {
        closeSheet();
        if (!pick.startsWith('s:')) return;
        const current = charListStore();
        current.sort = pick.slice(2);
        current.tab = 'featured';
        setView('chars');
    });
}

/** 新建用户：点原生那个「新建人设」按钮（srBook 也是这么干的），没有就走 slash 命令 */
function createPersona() {
    const c = ctx();
    const refresh = () => setView('people');
    try {
        c.eventSource?.on?.(c.event_types?.PERSONA_CREATED, refresh);
        setTimeout(() => c.eventSource?.removeListener?.(c.event_types?.PERSONA_CREATED, refresh), 60000);
    } catch { /* 忽略 */ }

    const nodes = [...document.querySelectorAll('[id="create_dummy_persona"]')];
    if (nodes.length) {
        for (const node of nodes) node.click();
        return;
    }
    try {
        c.executeSlashCommandsWithOptions?.('/persona-set mode=create');
    } catch {
        toast('请用原生用户设定面板新建');
    }
}

/** 导出用户设定：跟 srBook 一样只导出这一个 persona 的 JSON */
function exportPersona(id) {
    const pu = ctx().powerUserSettings || {};
    const name = personaName(id);
    const payload = {
        personas: { [id]: pu.personas?.[id] ?? '' },
        persona_descriptions: { [id]: pu.persona_descriptions?.[id] ?? {} },
    };
    if (pu.default_persona === id) payload.default_persona = id;
    try {
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `persona_${String(name).replace(/[\\/:*?"<>|]/g, '_')}.json`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        toast('已导出');
    } catch (error) {
        console.warn('[WB] 导出用户失败', error);
        toast('导出失败');
    }
}

function openPeopleMore() {
    // 跟 srBook 一样：这里放酒馆原生的三个用户功能，排序交给「精选」
    showSheet(`
        <div class="wb-sheet-title">更多</div>
        <button class="wb-sheet-row" data-pick="select">多选用户</button>
        <button class="wb-sheet-row" data-pick="stats">使用统计</button>
        <button class="wb-sheet-row" data-pick="backup">备份</button>
        <button class="wb-sheet-row" data-pick="restore">恢复</button>
        <button class="wb-sheet-row is-cancel" data-pick="cancel">取消</button>
    `, pick => {
        closeSheet();
        if (pick === 'select') {
            peopleSelectMode = true;
            peopleSelected.clear();
            setView('people');
            return;
        }
        if (pick === 'stats') document.querySelector('.user_stats_button')?.click();
        if (pick === 'backup') document.getElementById('personas_backup')?.click();
        if (pick === 'restore') document.getElementById('personas_restore')?.click();
    });
}

/** 点「分组」弹出来的选择面板（不浮在列表上，跟 srBook 的文件夹弹层一样） */
function openGroupPicker() {
    const store = peopleStore();
    const rows = store.folders.map(name => `<div class="wb-folder-line">
        <button class="wb-sheet-row ${store.group === name ? 'is-danger' : ''}" data-pick="g:${esc(name)}">${esc(name)}</button>
        <button class="wb-sheet-row wb-folder-ico" data-pick="r:${esc(name)}" title="重命名"><i class="fa-solid fa-pen"></i></button>
        <button class="wb-sheet-row wb-folder-ico is-danger" data-pick="d:${esc(name)}" title="删除"><i class="fa-solid fa-trash"></i></button>
      </div>`).join('');
    showSheet(`
        <div class="wb-sheet-title">分组</div>
        <button class="wb-sheet-row is-left ${store.group ? '' : 'is-danger'}" data-pick="g:">全部</button>
        <button class="wb-sheet-row is-left ${store.group === 'none' ? 'is-danger' : ''}" data-pick="g:none">未分组</button>
        ${rows}
        <button class="wb-sheet-row is-left" data-pick="new">＋ 新建分组</button>
        <button class="wb-sheet-row is-cancel" data-pick="cancel">取消</button>
    `, pick => {
        closeSheet();
        if (pick === 'new') {
            newPeopleGroup();
            return;
        }
        if (pick === 'g:') {
            peopleStore().group = '';
            peopleStore().tab = 'group';
            setView('people');
            return;
        }
        if (pick.startsWith('g:')) {
            peopleStore().group = pick.slice(2);
            peopleStore().tab = 'group';
            setView('people');
            return;
        }
        if (pick.startsWith('r:')) {
            renameGroup(pick.slice(2));
            return;
        }
        if (pick.startsWith('d:')) {
            void deleteGroup(pick.slice(2));
        }
    });
}

function renameGroup(old) {
    askName('重命名分组', old, name => {
        const current = peopleStore();
        current.folders = current.folders.map(folder => (folder === old ? name : folder));
        for (const [id, folder] of Object.entries(current.assign)) {
            if (folder === old) current.assign[id] = name;
        }
        if (current.group === old) current.group = name;
        try { ctx().saveSettingsDebounced(); } catch { /* 忽略 */ }
        setView('people');
    });
}

async function deleteGroup(name) {
    // 分组删除不可撤销：先把确认做掉；组内用户回到未分组，不删用户本身
    const confirmed = await confirmSheet(`确定删除分组「${esc(name)}」？<br>组内用户会回到「未分组」。`, '删除');
    if (!confirmed) return;
    const current = peopleStore();
    current.folders = current.folders.filter(folder => folder !== name);
    for (const [id, folder] of Object.entries(current.assign)) {
        if (folder === name) delete current.assign[id];
    }
    if (current.group === name) current.group = '';
    try { ctx().saveSettingsDebounced(); } catch { /* 忽略 */ }
    setView('people');
}

/** 只重画列表行，输入时不丢焦点 */
function refreshPeopleRows() {
    const page = app()?.querySelector('.wb-people');
    if (!page) return;
    const list = page.querySelector('.wb-p-rows');
    if (!list) return;
    list.innerHTML = listHtml('people') || peopleEmptyHtml();
}

function viewProfile() {
    return `<div class="wb-page"><div class="wb-empty">主页（M4 再做）</div></div>`;
}

const RENDER = { feed: viewFeed, menu: viewMenu, people: viewPeople, chars: viewChars, profile: viewProfile };

// ---------------------------------------------------------------- 原生抽屉转发

function drawerPart(drawerId, selector) {
    const drawer = document.getElementById(drawerId);
    if (!drawer) return null;
    if (drawer.matches(selector)) return drawer;
    return drawer.querySelector(`:scope > ${selector}`) || drawer.querySelector(selector);
}

/** 原生是 toggle：只负责打开，已经开着就不要再点 */
function openNativeDrawer(drawerId) {
    const hit = document.getElementById(drawerId);
    if (!hit) return false;

    // 正常是 #<drawer> > .drawer-content；少数 id（#left-nav-panel）自己就是 .drawer-content
    const content = hit.matches('.drawer-content') ? hit : drawerPart(drawerId, '.drawer-content');
    if (!content) return false;
    if (content.classList.contains('openDrawer')) return true;

    // toggle 一定挂在 .drawer 上，可能和 content 不是同一个 id 的节点
    const owner = content.closest('.drawer') || hit;
    const toggle = owner.querySelector(':scope > .drawer-toggle') || owner.querySelector('.drawer-toggle');
    if (!toggle) return false;
    toggle.click();
    return true;
}

/** 当前开着的原生抽屉内容 */
function openDrawerContent() {
    return document.querySelector('#top-settings-holder .drawer-content.openDrawer')
        || document.querySelector('.drawer-content.openDrawer');
}

/**
 * 提示词预设的编辑弹层（#completion_prompt_manager_popup）靠 inline display:block 显示。
 * ST 点空白/按左上角 ✕ 时，全局 mousedown 自动关抽屉只切 openDrawer/closedDrawer，
 * 不会调用 PromptManager.hidePopup()，inline display 还在就会变成无主弹层盖住后来打开的页面。
 * 用 PromptManager 自己的关闭按钮走正常收尾（清空未保存表单），再把残留的 display 立刻收掉。
 */
function dismissPromptManagerPopup() {
    const popup = document.getElementById('completion_prompt_manager_popup');
    if (!popup || getComputedStyle(popup).display === 'none') return false;
    const closeButton = document.getElementById('completion_prompt_manager_popup_close_button');
    if (closeButton) {
        // 退出抽屉时吞点击窗口正开着，直接 .click() 会被我们自己的 document 捕获监听吞掉；
        // 临时让开一次，让 PromptManager 的关闭处理真正跑到，再恢复吞点击窗口。
        const pendingSwallow = swallowClickUntil;
        swallowClickUntil = 0;
        closeButton.click();
        swallowClickUntil = pendingSwallow;
    }
    popup.classList.remove('openDrawer', 'closedDrawer');
    popup.style.display = 'none';
    return true;
}

/** 关掉当前抽屉：优先点它自己的 toggle，跟原生行为一致 */
function closeNativeDrawer() {
    dismissPromptManagerPopup();
    const content = openDrawerContent();
    if (!content) return false;
    // 关抽屉的一瞬间先把我们自己的幕拉上，别让原生聊天页/首页露一帧
    showCurtain();
    const owner = content.closest('.drawer');
    const toggle = owner?.querySelector(':scope > .drawer-toggle') || owner?.querySelector('.drawer-toggle');
    if (toggle) {
        toggle.click();
        return true;
    }
    content.classList.remove('openDrawer');
    content.classList.add('closedDrawer');
    return true;
}

/** 抽屉二级页的顶栏：✕ + 面板标题（照 srBook 的 xhs-topbar 抽屉态搬过来） */
// ✕ 在屏幕最左上角：手指按下去时 ST 在 mousedown 就把抽屉关了，我们的界面立刻回来，
// 等 click 派发时同一个坐标上已经是我们自己的 ‹ 返回键 —— 这一下会把页面带回去。
// 所以按下 ✕ 的瞬间开一个「吞掉下一次点击」的窗口。
let swallowClickUntil = 0;

function panelBar() {
    let bar = document.getElementById('wb-panelbar');
    if (bar) return bar;
    bar = document.createElement('header');
    bar.id = 'wb-panelbar';
    bar.innerHTML = `<button type="button" class="wb-pb-side" data-act="close-panel" aria-label="关闭">✕</button>
        <span class="wb-page-title"></span>
        <span class="wb-pb-pad"></span>`;
    document.body.appendChild(bar);
    const side = bar.querySelector('.wb-pb-side');
    for (const type of ['pointerdown', 'touchstart', 'mousedown']) {
        side.addEventListener(type, () => { swallowClickUntil = Date.now() + 600; }, { passive: true });
    }
    bar.addEventListener('click', event => {
        if (event.target.closest('[data-act="close-panel"]')) closeNativeDrawer();
    });
    return bar;
}

document.addEventListener('click', event => {
    if (Date.now() >= swallowClickUntil) return;
    swallowClickUntil = 0;
    event.preventDefault();
    event.stopPropagation();
}, true);

let drawerFlowSeq = 0;

function drawerContentLabel(content) {
    const labels = {
        WorldInfo: '世界书',
        'right-nav-panel': '角色面板',
        'left-nav-panel': '预设',
        rm_api_block: 'API 连接',
        'user-settings-block': '用户设置',
        Backgrounds: '背景',
        rm_extensions_block: '扩展',
        PersonaManagement: '用户面板',
        AdvancedFormatting: '格式化',
    };
    return labels[content?.id] || '';
}

/** 打开原生抽屉期间先把自己的界面藏起来，关掉抽屉再露出来 */
/**
 * 打开原生抽屉期间先把自己的界面藏起来，关掉抽屉再露出来。
 * deferHide：抽屉先开、我们的界面继续盖在上面，等调用方把面板内容准备好再一起切换
 *   （用在「进入编辑 / 新建角色」这种开抽屉后还要点一下原生按钮才显示对的页面，
 *    否则中间会露出原生背景，时间比直接闪一下还长）。
 * 返回 { reveal, isActive }：调用方准备好后调 reveal；抽屉关掉或又开了别的抽屉后 isActive() 变 false，
 * 轮询/重试流程必须立刻停下，不能再操作原生状态或改 #wb-app 的显示。
 * onBeforeRestore 只给「关抽屉前需要把原生表单状态同步回来」的调用方使用。
 */
function openDrawerFromMenu(drawerId, label = '', { deferHide = false, onRevealed = null, fromChat = false, onBeforeRestore = null } = {}) {
    const root = app();
    statusBar?.closeHome();
    dismissPromptManagerPopup();

    if (!openNativeDrawer(drawerId)) {
        toast('这个面板不存在');
        return null;
    }

    const token = ++drawerFlowSeq;
    let closed = false;
    let revealTimer = 0;
    const bar = panelBar();
    let currentLabel = label;
    const panelTitle = bar.querySelector('.wb-page-title');
    panelTitle.textContent = currentLabel;
    bar.classList.toggle('is-pending', deferHide);
    document.body.classList.add('wb-panel-open');
    let revealed = !deferHide;
    if (!deferHide && root) root.style.display = 'none';

    let revealedNotified = false;
    const notifyRevealed = () => {
        if (revealedNotified) return;
        revealedNotified = true;
        try { onRevealed?.(); } catch (error) { console.warn('[WB] reveal 回调失败', error); }
    };
    const isActive = () => !closed && token === drawerFlowSeq;
    const reveal = () => {
        if (revealed || !isActive()) return;
        revealed = true;
        bar.classList.remove('is-pending');
        document.getElementById('right-nav-panel')?.classList.remove('wb-panel-pending');
        if (!root) return;
        // 直接 display:none 在手机上偶发一帧空白（60Hz 下很难复现，17fps 录屏抓不到），
        // 改成 120ms 淡出，面板已经在下面画好，视觉上没有断层
        root.classList.add('wb-reveal');
        revealTimer = setTimeout(() => {
            revealTimer = 0;
            if (!isActive()) return;
            root.style.display = 'none';
            root.classList.remove('wb-reveal');
            // 弹层（比如角色 ⋯ 菜单）等面板真的露出来后再收，避免中间露出列表
            notifyRevealed();
        }, 120);
    };

    const viewBefore = state.view;
    const restore = () => {
        closed = true;
        dismissPromptManagerPopup();
        if (token === drawerFlowSeq) drawerFlowSeq += 1;
        if (revealTimer) {
            clearTimeout(revealTimer);
            revealTimer = 0;
        }
        // 还没淡出完用户就把抽屉关了：取消定时器，否则它到点后会把刚恢复的 #wb-app 再设成 display:none
        root?.classList.remove('wb-reveal');
        // 淡出没走完就被关：调用方托付在 reveal 后收掉的弹层也要收尾，不能把 ⋯ 菜单留在恢复后的列表上
        notifyRevealed();
        // 只在调用方确实是「角色原生编辑」时，才把编辑页上的收藏/名字同步回对应的角色
        try { onBeforeRestore?.(); } catch (error) { console.warn('[WB] 关闭前同步失败', error); }
        document.body.classList.remove('wb-panel-open', 'wb-persona-edit');
        updateMode();
        // 从聊天页打开的抽屉：关掉就回聊天，别把首页/菜单页放出来
        if (fromChat) return;
        // 面板只可能从首页/菜单开，关掉就回进面板前那一页，
        // 别让 updateMode 的聊天态判断把界面藏起来（那会露出原生聊天页）
        if (root) root.style.display = '';
        if (viewBefore !== 'feed') {
            document.body.classList.add('wb-home');
            document.body.classList.remove('wb-chat');
        }
        if (state.view !== viewBefore) setView(viewBefore);
        // 编辑页上的改动已经同步到本地对象了，直接重画，不用等服务器
        if (viewBefore === 'chars' && state.view === 'chars') setView('chars');
        if (viewBefore === 'people' && state.view === 'people') refreshPeopleRows();
    };

    // 抽屉一关就得立刻恢复界面：原来靠 200ms 轮询，中间会露出原生首页（手机录屏里能看到 3 帧）。
    // 改成 MutationObserver 盯 openDrawer 这个 class，ST 摘掉的同时就把界面放回来；轮询只当兜底。
    let done = false;
    let opened = null;
    let mo = null;
    let timer = 0;
    const observeOpened = () => {
        mo?.disconnect();
        if (!opened) return;
        mo = new MutationObserver(() => { if (!opened.isConnected || !opened.classList.contains('openDrawer')) finish(); });
        mo.observe(opened, { attributes: true, attributeFilter: ['class'] });
        // 万一 ST 是直接把节点换掉/删掉而不是摘 class，也立刻收尾
        if (opened.parentElement) mo.observe(opened.parentElement, { childList: true });
    };
    const finish = () => {
        if (done) return;
        // 原生按钮（如角色编辑里的世界书按钮）会关掉当前抽屉并直接打开另一个；
        // 这时是「换页」不是「关闭」，继续压住我们的界面并盯住新抽屉，别退回聊天/列表。
        const next = openDrawerContent();
        if (next && next !== opened) {
            opened = next;
            const nextLabel = drawerContentLabel(next);
            if (nextLabel) {
                currentLabel = nextLabel;
                panelTitle.textContent = nextLabel;
            }
            observeOpened();
            return;
        }
        done = true;
        clearInterval(timer);
        mo?.disconnect();
        // 面板关掉后界面立刻回来，这一下「抬手」的 click 会落到同一坐标上的我们自己的元素
        swallowClickUntil = Math.max(swallowClickUntil, Date.now() + 500);
        restore();
    };

    opened = openDrawerContent();
    if (opened) {
        observeOpened();
    }
    // MutationObserver 已经盯着抽屉；只有拿不到 openDrawer 节点时才用轮询兜底
    if (!mo) timer = setInterval(() => { if (!openDrawerContent()) finish(); }, 120);
    return { reveal, isActive };
}


// ---------------------------------------------------------------- 装饰（图片 / 数字）

function wbMeta() {
    const md = ctx().chatMetadata;
    if (!md) return null;
    if (!md.wb || typeof md.wb !== 'object') md.wb = { cards: {}, page: {} };
    if (!md.wb.cards || typeof md.wb.cards !== 'object') md.wb.cards = {};
    return md.wb;
}

function cardDeco(key, store = wbSettings()) {
    // 首页卡片装饰存在 extension_settings.wb.cards（跟着卡片走，不跟某个对话文件）
    let deco = store.cards[key];
    if (!deco) {
        // 迁移：老数据存在 chat_metadata.wb.cards 里，当前对话开着的话搬到设置里
        const legacy = wbMeta()?.cards?.[key];
        if (legacy && typeof legacy === 'object') {
            deco = store.cards[key] = legacy;
            delete wbMeta().cards[key];
            try { ctx().saveSettingsDebounced(); } catch { /* 忽略 */ }
        }
    }
    if (!deco || typeof deco !== 'object') deco = store.cards[key] = { images: [], stats: {} };
    if (!Array.isArray(deco.images)) deco.images = [];
    if (!deco.stats || typeof deco.stats !== 'object') deco.stats = {};
    if (typeof deco.source !== 'string') deco.source = '';
    if (typeof deco.bg !== 'string') deco.bg = '';
    return deco;
}

function messageDeco(mesid, chat = ctx().chat) {
    const message = chat?.[mesid];
    if (!message) return null;
    if (!message.extra || typeof message.extra !== 'object') message.extra = {};
    if (!message.extra.wb || typeof message.extra.wb !== 'object') message.extra.wb = { images: [], stats: {} };
    const deco = message.extra.wb;
    if (!Array.isArray(deco.images)) deco.images = [];
    if (!deco.stats || typeof deco.stats !== 'object') deco.stats = {};
    if (typeof deco.bg !== 'string') deco.bg = '';
    return deco;
}

/** 这条楼层是谁发的：群聊里用消息自带的 original_avatar，普通聊天回落到当前角色 */
function messageSenderAvatar(mes, message, fallback = '') {
    if (mes.getAttribute('is_user') === 'true') return '';
    if (message?.original_avatar) return message.original_avatar;
    if (fallback) return fallback;
    const name = mes.getAttribute('ch_name') || '';
    return (ctx().characters || []).find(char => char.name === name)?.avatar || '';
}

function persistDeco(scope = 'message') {
    if (scope === 'card') {
        try { ctx().saveSettingsDebounced(); } catch { /* 忽略 */ }
        return;
    }
    try { ctx().saveMetadata?.(); } catch { /* 忽略 */ }
    try { saveChatConditional(); } catch { /* 忽略 */ }
}

/** 立即保存设置并等原生 SETTINGS_UPDATED 确认；失败时返回 false。
 *  认证/会员装饰不能再走 saveSettingsDebounced：它有 1s 防抖，点保存马上刷新会丢。 */
async function saveSettingsConfirmed(timeout = 5000) {
    const c = ctx();
    const source = c.eventSource;
    const type = c.eventTypes?.SETTINGS_UPDATED;
    if (!source || !type || typeof source.on !== 'function') {
        try { await saveSettings(); return true; } catch (error) { console.warn('[WB] 保存设置失败', error); return false; }
    }
    return new Promise(resolve => {
        let done = false;
        let timer = null;
        const finish = ok => {
            if (done) return;
            done = true;
            if (timer) clearTimeout(timer);
            source.removeListener?.(type, onSaved);
            resolve(ok);
        };
        const onSaved = () => finish(true);
        source.on(type, onSaved);
        timer = setTimeout(() => finish(false), timeout);
        (async () => {
            try { await saveSettings(); } catch (error) { console.warn('[WB] 保存设置失败', error); finish(false); }
        })();
    });
}

function pickImageFile() {
    return new Promise(resolve => {
        // 不能用 display:none 的 input，Android 会忽略 click（srBook §6.13）
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        input.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0';
        document.body.appendChild(input);
        let settled = false;
        const finish = file => {
            if (settled) return;
            settled = true;
            input.remove();
            resolve(file);
        };
        input.addEventListener('change', () => finish(input.files?.[0] || null));
        // 取消只认 input 自己的 cancel 事件。不能再监听 window blur/focus 延时兜底：
        // 安卓上打开/返回选图器时 focus 的时机和 change 不固定，用户在图库挑图超过延时
        // 就会被提前当成取消并移除 input，表现就是所有上传入口都「选了图没反应」。
        input.addEventListener('cancel', () => finish(null));
        input.click();
    });
}

async function uploadImage(file) {
    if (!(file instanceof Blob)) throw new Error('没有拿到图片文件');
    const objectUrl = URL.createObjectURL(file);
    try {
        const image = await new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('图片解码失败'));
            img.src = objectUrl;
        });
        const max = 720;
        const scale = Math.min(1, max / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/webp', 0.82);
        const base64 = dataUrl.split(',')[1];
        if (!base64) throw new Error('图片转码失败');
        const name = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const c = ctx();
        const char = (c.characters ?? [])[c.characterId];
        const savedUrl = await saveBase64AsFile(base64, char?.name || 'weBlog', name, 'webp');
        if (!savedUrl) throw new Error('服务器没有返回图片地址');
        // 回收登记只是附带功能，绝不能让它的异常反过来把已经上传成功的图片报成失败。
        try { registerUploadedImage(savedUrl); } catch (error) {
            console.warn('[WB] 登记已上传图片失败（文件已保存）', error);
        }
        return savedUrl;
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
}

/** 上传失败时把具体阶段/服务端原因带出来，避免所有异常都只显示泛泛的「上传失败」 */
function uploadFailMessage(error) {
    const text = String(error?.message || error || '').replace(/\s+/g, ' ').trim();
    return text ? `上传失败：${text.slice(0, 80)}` : '上传失败';
}

// ---------------------------------------------------------------- 上传图片回收
//
// 装饰图片被替换/删除时只清引用，不直接按 URL 删文件：
// 文件可能还被别的楼层、其它对话或聊天克隆引用。待回收 URL 先记到
// extension_settings.wb.orphanImages，延迟到聊天/设置落盘后再统一核对：
//   1. 扩展设置（除回收站自己）和当前内存里的聊天/元数据里还有 → 不是孤儿，移出队列；
//   2. 来自消息/聊天级装饰的图，再扫描服务器上的全部角色聊天、群聊文件；其它对话仍在用 → 移出队列；
//   3. 确认无引用后调用 /api/images/delete，404 也视为已清理；失败保留到下次启动重试。
const WEBLOG_UPLOAD_RE = /^\/user\/images\/[^/]+\/\d{13}_[a-z0-9]{6}\.webp$/i;
const WEBLOG_FALLBACK_FOLDER_RE = /^\/user\/images\/weBlog\//i;
const imageGcAttempts = new Map();
let imageCleanupTimer = 0;
let imageCleanupDue = 0;
let imageCleanupRunning = false;
let imageCleanupAgain = false;

function isWeblogUpload(url) {
    return WEBLOG_UPLOAD_RE.test(String(url || ''));
}

/** 只有本扩展登记过的上传（旧文件按 weBlog 固定目录兜底）才允许进入回收流程 */
function isManagedUpload(url, store = wbSettings()) {
    if (!isWeblogUpload(url)) return false;
    return Boolean(store.uploadedImages?.[url]) || WEBLOG_FALLBACK_FOLDER_RE.test(String(url));
}

function registerUploadedImage(url) {
    if (!isWeblogUpload(url)) return;
    const store = wbSettings();
    if (!store.uploadedImages || typeof store.uploadedImages !== 'object' || Array.isArray(store.uploadedImages)) {
        store.uploadedImages = {};
    }
    const changed = !store.uploadedImages[url];
    store.uploadedImages[url] = Date.now();
    // 只登记「这是 weBlog 自己上传的」，不要一上传就放进孤儿回收队列。
    // 正常使用中的新图不应被后台清理扫描碰到；保存失败/删除时由调用方明确 queueDeletedImages(url)。
    if (changed) {
        try { ctx().saveSettingsDebounced(); } catch { /* 忽略 */ }
    }
}

/** 从任意设置片段/消息对象里收集 weBlog 上传过的图片 URL */
function collectUploadedImageUrls(value) {
    const found = new Set();
    const seen = new Set();
    const walk = node => {
        if (typeof node === 'string') {
            if (isWeblogUpload(node)) found.add(node);
            return;
        }
        if (!node || typeof node !== 'object' || seen.has(node)) return;
        seen.add(node);
        if (Array.isArray(node)) {
            for (const item of node) walk(item);
        } else {
            for (const item of Object.values(node)) walk(item);
        }
    };
    walk(value);
    return [...found];
}

/** 从服务器聊天文件文本中收集 weBlog 上传过的图片 URL（聊天克隆会共享这些 URL） */
function collectUploadedImageUrlsFromText(text) {
    const raw = String(text || '');
    const found = new Set();
    const re = /\/user\/images\/[^"\\\r\n]+\/\d{13}_[a-z0-9]{6}\.webp/gi;
    for (const match of raw.matchAll(re)) {
        const url = match[0];
        if (isWeblogUpload(url)) found.add(url);
    }
    return [...found];
}

/** 删除聊天文件前先把其中引用过的上传图记下来，删成功后再交给带全库引用核对的回收流程 */
async function collectChatImagesBeforeDelete(item) {
    try {
        const c = ctx();
        const response = item.isGroup
            ? await fetch('/api/chats/group/get', {
                method: 'POST',
                headers: c.getRequestHeaders(),
                body: JSON.stringify({ id: item.chatId }),
            })
            : await fetch('/api/chats/get', {
                method: 'POST',
                headers: c.getRequestHeaders(),
                body: JSON.stringify({ avatar_url: item.avatar, file_name: item.chatId }),
            });
        if (!response.ok) return [];
        return collectUploadedImageUrlsFromText(await response.text());
    } catch (error) {
        console.warn('[WB] 读取待删除对话的图片引用失败', error);
        return [];
    }
}

function orphanImagesMap(store = wbSettings()) {
    if (!store.orphanImages || typeof store.orphanImages !== 'object' || Array.isArray(store.orphanImages)) {
        store.orphanImages = {};
    }
    return store.orphanImages;
}

/** 把刚被取消引用的装饰图放进回收站；扫描聊天只在消息/聊天级装饰需要（设置级图片不会被聊天克隆带走） */
function queueDeletedImages(urls, { scanChats = false, trusted = false } = {}) {
    const store = wbSettings();
    const list = (Array.isArray(urls) ? urls : [urls])
        .filter(url => isWeblogUpload(url) && (trusted || isManagedUpload(url, store)));
    if (!list.length) return;
    const map = orphanImagesMap(store);
    let changed = false;
    for (const url of list) {
        const old = map[url];
        const entry = old && typeof old === 'object' ? old : { at: Date.now(), scanChats: false };
        if (!old || typeof old !== 'object') changed = true;
        if (scanChats && entry.scanChats !== true) {
            entry.scanChats = true;
            changed = true;
        }
        if (!old || typeof old !== 'object' || map[url] !== entry) {
            map[url] = entry;
            imageGcAttempts.delete(url);
        }
    }
    if (changed) {
        try { ctx().saveSettingsDebounced(); } catch { /* 忽略 */ }
    }
    scheduleImageCleanup(1800);
}

function scheduleImageCleanup(delay = 1800) {
    const due = Date.now() + delay;
    if (imageCleanupTimer) {
        if (due <= imageCleanupDue) return;
        clearTimeout(imageCleanupTimer);
    }
    imageCleanupDue = due;
    imageCleanupTimer = setTimeout(() => {
        imageCleanupTimer = 0;
        imageCleanupDue = 0;
        void runImageCleanup();
    }, Math.max(0, due - Date.now()));
}

function isImageReferencedLocally(url) {
    const store = wbSettings();
    for (const key of Object.keys(store)) {
        if (key === 'orphanImages' || key === 'uploadedImages') continue;
        try {
            if (JSON.stringify(store[key]).includes(url)) return true;
        } catch { /* 忽略坏数据 */ }
    }
    const c = ctx();
    for (const value of [c.chat, c.chatMetadata]) {
        try {
            if (JSON.stringify(value || null).includes(url)) return true;
        } catch { /* 忽略 */ }
    }
    return false;
}

async function fetchPool(items, limit, worker) {
    let cursor = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (cursor < items.length) {
            const index = cursor++;
            await worker(items[index]);
        }
    });
    await Promise.all(workers);
}

/** 扫描服务器上的全部角色聊天与群聊，返回哪些 URL 还出现在其它对话/当前对话的磁盘文件里 */
async function scanChatReferences(urls) {
    const c = ctx();
    const headers = c.getRequestHeaders();
    const setting = { method: 'POST', headers, body: '' };
    const descriptors = [];
    let listingComplete = true;

    const currentAvatar = String(c.characters?.[c.characterId]?.avatar || '');
    const currentGroup = String(c.groupId || '');
    const currentChatId = String(c.getCurrentChatId?.() || c.chatId || '');

    await fetchPool(c.characters || [], 4, async char => {
        if (!listingComplete || !char?.avatar) return;
        try {
            const response = await fetch('/api/characters/chats', {
                ...setting,
                body: JSON.stringify({ avatar_url: char.avatar, simple: true }),
            });
            if (!response.ok) { listingComplete = false; return; }
            let list = await response.json();
            if (list && !Array.isArray(list) && list.error) list = [];
            if (!Array.isArray(list)) { listingComplete = false; return; }
            for (const item of list) {
                const id = String(item?.file_id || '').replace(/\.jsonl$/i, '');
                if (!id) continue;
                descriptors.push({
                    type: 'character',
                    avatar: char.avatar,
                    id,
                    current: !currentGroup && char.avatar === currentAvatar && id === currentChatId,
                });
            }
        } catch { listingComplete = false; }
    });

    for (const group of c.groups || []) {
        const ids = new Set([...(Array.isArray(group?.chats) ? group.chats : []), group?.chat_id]
            .filter(Boolean).map(String));
        for (const id of ids) {
            descriptors.push({
                type: 'group',
                id,
                current: Boolean(currentGroup) && String(group.id) === currentGroup && id === currentChatId,
            });
        }
    }

    if (!listingComplete) return { complete: false, other: new Set(), current: new Set() };

    const unresolved = new Set(urls);
    const foundOther = new Set();
    const foundCurrent = new Set();
    let scanComplete = true;

    await fetchPool(descriptors, 4, async desc => {
        if (!scanComplete || !unresolved.size) return;
        try {
            const response = desc.type === 'group'
                ? await fetch('/api/chats/group/get', { ...setting, body: JSON.stringify({ id: desc.id }) })
                : await fetch('/api/chats/get', {
                    ...setting,
                    body: JSON.stringify({ avatar_url: desc.avatar, file_name: desc.id }),
                });
            if (!response.ok) { scanComplete = false; return; }
            const text = await response.text();
            for (const url of [...unresolved]) {
                if (!text.includes(url)) continue;
                if (desc.current) foundCurrent.add(url);
                else {
                    foundOther.add(url);
                    unresolved.delete(url);
                }
            }
        } catch { scanComplete = false; }
    });

    return { complete: scanComplete, other: foundOther, current: foundCurrent };
}

async function deleteUploadedImage(url) {
    try {
        const response = await fetch('/api/images/delete', {
            method: 'POST',
            headers: ctx().getRequestHeaders(),
            body: JSON.stringify({ path: url }),
        });
        // 404 = 文件已经不在了，同样是想要的结果
        return response.ok || response.status === 404;
    } catch (error) {
        console.warn('[WB] 删除上传图片失败', error);
        return false;
    }
}

async function runImageCleanup() {
    if (imageCleanupRunning) {
        imageCleanupAgain = true;
        return;
    }
    imageCleanupRunning = true;
    let retryAt = 0;
    let changed = false;
    try {
        const store = wbSettings();
        const map = orphanImagesMap(store);
        const pending = Object.keys(map);
        if (!pending.length) return;

        const candidates = [];
        for (const url of pending) {
            const raw = map[url];
            const entry = raw && typeof raw === 'object' ? raw : { at: Date.now(), scanChats: true };
            if (!isWeblogUpload(url)) {
                delete map[url];
                changed = true;
                continue;
            }
            if (isImageReferencedLocally(url)) {
                delete map[url];
                imageGcAttempts.delete(url);
                changed = true;
                continue;
            }
            candidates.push({ url, entry });
        }
        if (!candidates.length) return;

        const chatUrls = candidates.filter(item => item.entry.scanChats === true).map(item => item.url);
        const scan = chatUrls.length
            ? await scanChatReferences(chatUrls)
            : { complete: true, other: new Set(), current: new Set() };

        for (const { url } of candidates) {
            if (scan.other.has(url)) {
                // 其它对话还在引用（例如克隆出来的聊天）：不是孤儿，取消回收
                delete map[url];
                imageGcAttempts.delete(url);
                changed = true;
                continue;
            }
            if (!scan.complete) {
                // 扫描不完整时不能证明无引用：保留队列，有限重试；一直失败就留到下次启动
                const attempts = (imageGcAttempts.get(url) || 0) + 1;
                imageGcAttempts.set(url, attempts);
                if (attempts < 3) retryAt = Math.max(retryAt, 4000);
                continue;
            }
            if (scan.current.has(url)) {
                // 当前对话的磁盘文件仍引用，多半是保存还没落盘，稍后重查
                const attempts = (imageGcAttempts.get(url) || 0) + 1;
                imageGcAttempts.set(url, attempts);
                if (attempts >= 3) {
                    delete map[url];
                    imageGcAttempts.delete(url);
                    changed = true;
                } else {
                    retryAt = Math.max(retryAt, 2500);
                }
                continue;
            }
            const removed = await deleteUploadedImage(url);
            if (removed) {
                delete map[url];
                delete store.uploadedImages?.[url];
                imageGcAttempts.delete(url);
                changed = true;
            } else {
                const attempts = (imageGcAttempts.get(url) || 0) + 1;
                imageGcAttempts.set(url, attempts);
                if (attempts < 3) retryAt = Math.max(retryAt, 4000);
            }
        }
    } catch (error) {
        console.warn('[WB] 回收装饰图片失败', error);
        retryAt = 4000;
    } finally {
        imageCleanupRunning = false;
        if (changed) {
            try { ctx().saveSettingsDebounced(); } catch { /* 忽略 */ }
        }
        if (imageCleanupAgain) {
            imageCleanupAgain = false;
            scheduleImageCleanup(300);
        } else if (retryAt) {
            scheduleImageCleanup(retryAt);
        }
    }
}

/** 裁剪图片：返回裁剪后的 File（取消返回 null）
 *  aspect = 宽 / 高。整张图铺在固定窗口下面，拖动移动、滚轮/滑块缩放，确定时按窗口取景 */
function cropImageFile(file, aspect, title = '裁剪') {
    return new Promise(resolve => {
        const url = URL.createObjectURL(file);
        const image = new Image();
        image.onload = () => {
            const box = document.createElement('div');
            box.id = 'wb-crop';
            box.innerHTML = `
                <div class="wb-sheet-mask"></div>
                <div class="wb-sheet-panel">
                    <div class="wb-sheet-title">${esc(title)}</div>
                    <div class="wb-crop-stage"><img class="wb-crop-img" src="${url}" alt="" draggable="false"></div>
                    <div class="wb-crop-zoom">
                        <i class="fa-solid fa-magnifying-glass-minus"></i>
                        <input type="range" min="1" max="3" step="0.01" value="1">
                        <i class="fa-solid fa-magnifying-glass-plus"></i>
                    </div>
                    <div class="wb-decor-actions">
                        <button class="wb-sheet-row is-cancel" data-crop="cancel">取消</button>
                        <button class="wb-sheet-row" data-crop="ok">确定</button>
                    </div>
                </div>`;
            document.body.appendChild(box);

            const stage = box.querySelector('.wb-crop-stage');
            const view = box.querySelector('.wb-crop-img');
            const zoom = box.querySelector('.wb-crop-zoom input');
            // 同时受宽度和高度限制（页面背景是竖图，只按宽度算会超出屏幕）
            let stageW = Math.min(window.innerWidth * 0.86, 420);
            let stageH = stageW / aspect;
            const maxH = window.innerHeight * 0.52;
            if (stageH > maxH) {
                stageH = maxH;
                stageW = stageH * aspect;
            }
            stage.style.width = `${stageW}px`;
            stage.style.height = `${stageH}px`;

            const base = Math.max(stageW / image.naturalWidth, stageH / image.naturalHeight);
            let scale = base;
            let offX = 0;
            let offY = 0;

            const apply = () => {
                const maxX = Math.max(0, (image.naturalWidth * scale - stageW) / 2);
                const maxY = Math.max(0, (image.naturalHeight * scale - stageH) / 2);
                offX = Math.min(maxX, Math.max(-maxX, offX));
                offY = Math.min(maxY, Math.max(-maxY, offY));
                view.style.width = `${image.naturalWidth * scale}px`;
                view.style.height = `${image.naturalHeight * scale}px`;
                view.style.transform = `translate(-50%, -50%) translate(${offX}px, ${offY}px)`;
            };
            apply();

            zoom.addEventListener('input', () => {
                scale = base * Number(zoom.value);
                apply();
            });

            let drag = null;
            stage.addEventListener('pointerdown', event => {
                drag = { x: event.clientX, y: event.clientY, ox: offX, oy: offY };
                stage.setPointerCapture?.(event.pointerId);
            });
            stage.addEventListener('pointermove', event => {
                if (!drag) return;
                offX = drag.ox + (event.clientX - drag.x);
                offY = drag.oy + (event.clientY - drag.y);
                apply();
            });
            const endDrag = () => { drag = null; };
            stage.addEventListener('pointerup', endDrag);
            stage.addEventListener('pointercancel', endDrag);
            stage.addEventListener('wheel', event => {
                event.preventDefault();
                const next = Math.min(3, Math.max(1, Number(zoom.value) - event.deltaY * 0.001));
                zoom.value = String(next);
                scale = base * next;
                apply();
            }, { passive: false });

            const finish = blob => {
                URL.revokeObjectURL(url);
                box.remove();
                resolve(blob ? new File([blob], `crop_${Date.now()}.webp`, { type: 'image/webp' }) : null);
            };

            box.addEventListener('click', event => {
                const action = event.target.closest('[data-crop]')?.dataset.crop;
                if (!action) return;
                if (action === 'cancel') {
                    finish(null);
                    return;
                }
                const canvasW2 = Math.min(1400, Math.round(image.naturalWidth));
                const canvasH = Math.max(1, Math.round(canvasW2 / aspect));
                const canvas = document.createElement('canvas');
                canvas.width = canvasW2;
                canvas.height = canvasH;
                const srcW = stageW / scale;
                const srcH = stageH / scale;
                const srcX = image.naturalWidth / 2 - (stageW / 2 + offX) / scale;
                const srcY = image.naturalHeight / 2 - (stageH / 2 + offY) / scale;
                canvas.getContext('2d').drawImage(image, srcX, srcY, srcW, srcH, 0, 0, canvasW2, canvasH);
                canvas.toBlob(blob => finish(blob), 'image/webp', 0.9);
            });
        };
        image.onerror = () => {
            URL.revokeObjectURL(url);
            toast('图片读不出来');
            resolve(null);
        };
        image.src = url;
    });
}

/** 【备用】框选式裁剪：像截屏一样拖框 + 四角调整（用户觉得比拖图难用，当前不用）
 *  aspect > 0 时初始选框按这个比例居中，之后可以随便改 */
function cropImageFileRect(file, aspect, title = '裁剪') {
    return new Promise(resolve => {
        const url = URL.createObjectURL(file);
        const image = new Image();
        image.onload = () => {
            const box = document.createElement('div');
            box.id = 'wb-crop';
            box.innerHTML = `
                <div class="wb-sheet-mask"></div>
                <div class="wb-sheet-panel">
                    <div class="wb-sheet-title">${esc(title)}</div>
                    <div class="wb-crop-tip">在图上拖动框选，拖四角调整</div>
                    <div class="wb-crop-stage">
                        <img class="wb-crop-img" src="${url}" alt="" draggable="false">
                        <div class="wb-crop-sel">
                            <span class="wb-crop-handle" data-corner="nw"></span>
                            <span class="wb-crop-handle" data-corner="ne"></span>
                            <span class="wb-crop-handle" data-corner="sw"></span>
                            <span class="wb-crop-handle" data-corner="se"></span>
                        </div>
                    </div>
                    <div class="wb-decor-actions">
                        <button class="wb-sheet-row is-cancel" data-crop="cancel">取消</button>
                        <button class="wb-sheet-row" data-crop="ok">确定</button>
                    </div>
                </div>`;
            document.body.appendChild(box);

            const stage = box.querySelector('.wb-crop-stage');
            const sel = box.querySelector('.wb-crop-sel');
            const fit = Math.min(
                Math.min(window.innerWidth * 0.88, 460) / image.naturalWidth,
                (window.innerHeight * 0.5) / image.naturalHeight,
            );
            const dispW = Math.round(image.naturalWidth * fit);
            const dispH = Math.round(image.naturalHeight * fit);
            stage.style.width = `${dispW}px`;
            stage.style.height = `${dispH}px`;

            const MIN = 24;
            let rect = { x: 0, y: 0, w: dispW, h: dispH };

            const clampRect = () => {
                rect.w = Math.max(MIN, Math.min(dispW, rect.w));
                rect.h = Math.max(MIN, Math.min(dispH, rect.h));
                rect.x = Math.max(0, Math.min(dispW - rect.w, rect.x));
                rect.y = Math.max(0, Math.min(dispH - rect.h, rect.y));
            };
            const render = () => {
                clampRect();
                sel.style.left = `${rect.x}px`;
                sel.style.top = `${rect.y}px`;
                sel.style.width = `${rect.w}px`;
                sel.style.height = `${rect.h}px`;
            };

            const reset = () => {
                let w = dispW;
                let h = dispH;
                if (aspect > 0) {
                    if (w / h > aspect) w = h * aspect;
                    else h = w / aspect;
                }
                rect = { x: (dispW - w) / 2, y: (dispH - h) / 2, w, h };
                render();
            };
            reset();

            let drag = null;
            const pointOf = event => {
                const r = stage.getBoundingClientRect();
                return { x: event.clientX - r.left, y: event.clientY - r.top };
            };

            stage.addEventListener('pointerdown', event => {
                const corner = event.target.closest('[data-corner]')?.dataset.corner;
                const p = pointOf(event);
                if (corner) {
                    drag = { mode: 'corner', corner, start: p, base: { ...rect } };
                } else if (event.target.closest('.wb-crop-sel')) {
                    drag = { mode: 'move', start: p, base: { ...rect } };
                } else {
                    drag = { mode: 'new', start: p };
                    rect = { x: p.x, y: p.y, w: MIN, h: MIN };
                    render();
                }
                stage.setPointerCapture?.(event.pointerId);
                event.preventDefault();
            });

            stage.addEventListener('pointermove', event => {
                if (!drag) return;
                const p = pointOf(event);
                if (drag.mode === 'new') {
                    rect.x = Math.min(drag.start.x, p.x);
                    rect.y = Math.min(drag.start.y, p.y);
                    rect.w = Math.abs(p.x - drag.start.x);
                    rect.h = Math.abs(p.y - drag.start.y);
                } else if (drag.mode === 'move') {
                    rect.x = drag.base.x + (p.x - drag.start.x);
                    rect.y = drag.base.y + (p.y - drag.start.y);
                } else {
                    const b = drag.base;
                    let left = b.x;
                    let top = b.y;
                    let right = b.x + b.w;
                    let bottom = b.y + b.h;
                    if (drag.corner.includes('w')) left = p.x;
                    if (drag.corner.includes('e')) right = p.x;
                    if (drag.corner.includes('n')) top = p.y;
                    if (drag.corner.includes('s')) bottom = p.y;
                    rect.x = Math.min(left, right);
                    rect.y = Math.min(top, bottom);
                    rect.w = Math.abs(right - left);
                    rect.h = Math.abs(bottom - top);
                }
                render();
            });

            const endDrag = () => { drag = null; };
            stage.addEventListener('pointerup', endDrag);
            stage.addEventListener('pointercancel', endDrag);

            const finish = blob => {
                URL.revokeObjectURL(url);
                box.remove();
                resolve(blob ? new File([blob], `crop_${Date.now()}.webp`, { type: 'image/webp' }) : null);
            };

            box.addEventListener('click', event => {
                const action = event.target.closest('[data-crop]')?.dataset.crop;
                if (!action) return;
                if (action === 'cancel') {
                    finish(null);
                    return;
                }
                const canvasW = Math.max(1, Math.min(1600, Math.round(rect.w / fit)));
                const canvasH = Math.max(1, Math.min(1600, Math.round(rect.h / fit)));
                const canvas = document.createElement('canvas');
                canvas.width = canvasW;
                canvas.height = canvasH;
                canvas.getContext('2d').drawImage(
                    image,
                    rect.x / fit, rect.y / fit, rect.w / fit, rect.h / fit,
                    0, 0, canvasW, canvasH,
                );
                canvas.toBlob(blob => finish(blob), 'image/webp', 0.9);
            });
        };
        image.onerror = () => {
            URL.revokeObjectURL(url);
            toast('图片读不出来');
            resolve(null);
        };
        image.src = url;
    });
}

function gridMarkup(images) {
    if (!images?.length) return '';
    const count = Math.min(9, images.length);
    const cells = images.slice(0, 9).map(src =>
        `<span class="wb-ph"><img src="${esc(src)}" alt="" loading="lazy"></span>`).join('');
    return `<div class="wb-grid n${count}">${cells}</div>`;
}

function closeSheet() {
    document.getElementById('wb-sheet')?.remove();
}

function showSheet(html, onPick, panelClass = '', onMaskDismiss = null) {
    closeSheet();
    const sheet = document.createElement('div');
    sheet.id = 'wb-sheet';
    sheet.innerHTML = `<div class="wb-sheet-mask"></div><div class="wb-sheet-panel${panelClass ? ` ${panelClass}` : ''}">${html}</div>`;
    document.body.appendChild(sheet);
    sheet.addEventListener('click', event => {
        if (event.target.classList.contains('wb-sheet-mask')) {
            closeSheet();
            try { onMaskDismiss?.(); } catch (error) { console.warn('[WB] 弹层关闭回调失败', error); }
            return;
        }
        const row = event.target.closest('[data-pick]');
        if (row && !row.disabled) onPick(row.dataset.pick);
    });
}

function openCardMenu(item) {
    const fav = isFav(item);
    showSheet(`
        <div class="wb-sheet-title">${esc(item.chatName)}</div>
        <button class="wb-sheet-row" data-pick="open">打开对话</button>
        <button class="wb-sheet-row" data-pick="rename-chat">对话重命名</button>
        <button class="wb-sheet-row" data-pick="fav">${fav ? '取消收藏' : '收藏对话'}</button>
        <button class="wb-sheet-row" data-pick="decor">装饰对话卡片</button>
        <button class="wb-sheet-row is-danger" data-pick="delete">删除对话</button>
        <button class="wb-sheet-row is-cancel" data-pick="cancel">取消</button>
    `, pick => {
        if (pick === 'cancel') {
            closeSheet();
        } else if (pick === 'open') {
            closeSheet();
            void openChat(item);
        } else if (pick === 'rename-chat') {
            closeSheet();
            renameChatTarget(item);
        } else if (pick === 'fav') {
            toggleFav(item);
            closeSheet();
            renderFeed();
        } else if (pick === 'decor') {
            closeSheet();
            openDecor({ scope: 'card', key: item.key });
        } else if (pick === 'delete') {
            closeSheet();
            void (async () => {
                const name = String(item.chatName || '这个对话');
                if (!(await confirmSheet(`确定删除对话「${esc(name)}」？<br>聊天文件会被删掉，无法恢复。`, '删除'))) return;
                await deleteChat(item);
            })();
        }
    });
}

function migrateChatKey(oldKey, newKey) {
    if (!oldKey || !newKey || oldKey === newKey) return false;
    const store = wbSettings();
    let moved = false;
    if (Object.prototype.hasOwnProperty.call(store.favorites, oldKey)) {
        store.favorites[newKey] = store.favorites[oldKey];
        delete store.favorites[oldKey];
        moved = true;
    }
    if (Object.prototype.hasOwnProperty.call(store.cards, oldKey)) {
        store.cards[newKey] = store.cards[oldKey];
        delete store.cards[oldKey];
        moved = true;
    }
    if (moved) {
        try { ctx().saveSettingsDebounced(); } catch { /* 忽略 */ }
    }
    return moved;
}

/**
 * 只重命名当前对话的文件和指针，不调用原生 renameGroupOrCharacterChat。
 * 原生改名后会 reloadCurrentChat()：整个 #chat 清空再重画，肉眼就是「下面的内容闪一下」。
 * 这里只改文件、角色/群组的 chat 指针，并补一个 CHAT_RENAMED 事件，聊天 DOM 完全不动。
 */
async function rollbackRenamedChatFile(c, body, finalName) {
    try {
        const response = await fetch('/api/chats/rename', {
            method: 'POST',
            headers: c.getRequestHeaders(),
            body: JSON.stringify({
                is_group: body.is_group,
                avatar_url: body.avatar_url,
                original_file: `${finalName}.jsonl`,
                renamed_file: body.original_file,
            }),
        });
        if (!response.ok) return false;
        const data = await response.json();
        return !data?.error;
    } catch {
        return false;
    }
}

async function renameCurrentChatFile(item, oldId, next) {
    const c = ctx();
    const body = {
        is_group: Boolean(item.isGroup),
        avatar_url: item.avatar,
        original_file: `${oldId}.jsonl`,
        renamed_file: `${next}.jsonl`,
    };
    if (body.original_file === body.renamed_file) return oldId;

    const response = await fetch('/api/chats/rename', {
        method: 'POST',
        headers: c.getRequestHeaders(),
        body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error('rename failed');
    const data = await response.json();
    if (data.error) throw new Error('rename error');
    const finalName = String(data.sanitizedFileName || next).replace(/\.jsonl$/i, '');

    // 文件已经改名。之后的指针没写成功时必须把文件改回原名，并明确报失败，
    // 否则页面看着成功，重进却还是旧指针。指针本身等写盘成功后再改内存。
    let character = null;
    let pointerSaved = true;
    let pointerError = '';
    try {
        if (item.isGroup) {
            const group = (c.groups || []).find(x => String(x.id) === String(item.group));
            if (!group || !Array.isArray(group.chats) || !group.chats.includes(oldId)) {
                pointerSaved = false;
                pointerError = '群组不存在或已不包含该对话';
            } else {
                const nextGroup = { ...group };
                if (nextGroup.chat_id === oldId) nextGroup.chat_id = finalName;
                nextGroup.chats = group.chats.filter(id => id !== oldId).concat(finalName);
                const response = await fetch('/api/groups/edit', {
                    method: 'POST',
                    headers: c.getRequestHeaders(),
                    body: JSON.stringify(nextGroup),
                });
                if (!response.ok) {
                    pointerSaved = false;
                    pointerError = `HTTP ${response.status}`;
                } else {
                    group.chat_id = nextGroup.chat_id;
                    group.chats = nextGroup.chats;
                }
            }
        } else {
            character = (c.characters || []).find(x => x.avatar === item.avatar) || null;
            if (character && character.chat === oldId) {
                const response = await fetch('/api/characters/merge-attributes', {
                    method: 'POST',
                    headers: c.getRequestHeaders(),
                    body: JSON.stringify({ avatar: character.avatar, chat: finalName }),
                });
                if (!response.ok) {
                    pointerSaved = false;
                    pointerError = `HTTP ${response.status}`;
                } else {
                    character.chat = finalName;
                    const pole = document.getElementById('selected_chat_pole');
                    if (pole) pole.value = finalName;
                }
            }
        }
    } catch (error) {
        pointerSaved = false;
        pointerError = error?.message || String(error);
    }
    if (!pointerSaved) {
        const rolledBack = await rollbackRenamedChatFile(c, body, finalName);
        const error = new Error(rolledBack
            ? `对话指针保存失败，已撤销文件改名：${pointerError}`
            : `对话指针保存失败，且文件改名未能撤销：${pointerError}`);
        error.wbRenamePartial = !rolledBack;
        throw error;
    }

    try {
        // 原生这条路径会先 reloadCurrentChat（会发 CHAT_CHANGED）再发 CHAT_RENAMED；
        // 我们不 reload，但把事件补上，免得别的扩展手里还是旧 chatId。
        if (c.eventTypes?.CHAT_CHANGED) await c.eventSource.emit(c.eventTypes.CHAT_CHANGED, finalName);
    } catch { /* 忽略 */ }
    try {
        if (c.eventTypes?.CHAT_RENAMED) {
            await c.eventSource.emit(c.eventTypes.CHAT_RENAMED, {
                avatarId: body.avatar_url,
                groupId: item.isGroup ? item.group : undefined,
                oldFileName: body.original_file,
                newFileName: `${finalName}.jsonl`,
            });
        }
    } catch { /* 事件发不出去也不影响改名 */ }
    return finalName;
}

function renameChatTarget(item) {
    const oldId = String(item.chatId || '');
    if (!oldId) return;
    askName('重命名对话', oldId, async raw => {
        const next = String(raw || '').trim().replace(/\.jsonl$/i, '');
        if (!next || next === oldId) return;
        const c = ctx();
        const currentId = String(c.chatId || c.getCurrentChatId?.() || '');
        // 当前打开的对话：自己改名（不调原生 → 不 reloadCurrentChat → 聊天区不闪）
        const isCurrent = Boolean(currentId) && currentId === oldId;
        const oldKey = item.key;
        const beforeKeys = new Set(state.chats.map(chat => chat.key));
        try {
            let finalName = next;
            if (isCurrent) {
                finalName = await renameCurrentChatFile(item, oldId, next);
            } else if (item.isGroup) {
                await renameGroupOrCharacterChat({ groupId: item.group, oldFileName: oldId, newFileName: next });
            } else {
                const characterId = (c.characters || []).findIndex(x => x.avatar === item.avatar);
                if (characterId === -1) {
                    toast('找不到角色');
                    return;
                }
                await renameGroupOrCharacterChat({ characterId, oldFileName: oldId, newFileName: next });
            }
            await refresh(true);
            const owner = item.isGroup ? `g:${item.group}` : `c:${item.avatar}`;
            const prefix = `${owner}::`;
            const candidates = state.chats.filter(chat => chat.key.startsWith(prefix) && !beforeKeys.has(chat.key));
            const renamed = candidates.find(chat => chat.chatId === finalName)
                || candidates.find(chat => chat.chatName === prettyName(finalName))
                || (candidates.length === 1 ? candidates[0] : null);
            if (!renamed) return;
            migrateChatKey(oldKey, renamed.key);
            if (!item.isGroup) {
                // ST 只更新“当前选中角色”的 chat 指针；改的不是当前角色时顺手保持一致
                const character = (ctx().characters || []).find(x => x.avatar === item.avatar);
                if (character && character.chat === oldId) character.chat = renamed.chatId;
            }
            renderFeed();
            if (document.body.classList.contains('wb-chat')) syncChatbar();
            toast('已重命名');
        } catch (error) {
            console.warn('[WB] 重命名对话失败', error);
            toast(error?.wbRenamePartial ? '重命名部分失败，请用原生面板检查' : '重命名失败');
        }
    }, { value: oldId, maxlength: 80, select: true });
}

function renameCurrentChat() {
    const c = ctx();
    const chatId = String(c.chatId || c.getCurrentChatId?.() || '');
    if (!chatId) return;
    const isGroup = Boolean(c.groupId);
    const group = isGroup ? String(c.groupId) : '';
    const avatar = isGroup ? '' : (c.characters?.[c.characterId]?.avatar || '');
    renameChatTarget({
        chatId,
        chatName: prettyName(chatId),
        isGroup,
        group,
        avatar,
        key: chatKey({ avatar, group, chatId }),
    });
}

async function deleteChat(item) {
    const c = ctx();
    let metadataStaged = false;
    let hadFav = false;
    let previousFav;
    let hadCard = false;
    let previousCard;
    let chatImages = [];
    let cardImages = [];
    const wb = wbSettings();
    const restoreMetadata = () => {
        if (hadFav) wb.favorites[item.key] = previousFav;
        else delete wb.favorites[item.key];
        if (hadCard) wb.cards[item.key] = previousCard;
        else delete wb.cards[item.key];
    };
    try {
        // 删文件前先读出它里面所有装饰图引用
        chatImages = await collectChatImagesBeforeDelete(item);
        // 先清收藏/卡片装饰并确认落盘，再删不可恢复的聊天文件。
        // 顺序反过来时，设置保存失败会让服务器长期留着指向已删对话的收藏/装饰。
        hadFav = Object.prototype.hasOwnProperty.call(wb.favorites, item.key);
        previousFav = wb.favorites[item.key];
        hadCard = Object.prototype.hasOwnProperty.call(wb.cards, item.key);
        previousCard = wb.cards[item.key];
        cardImages = collectUploadedImageUrls(previousCard);
        if (hadFav || hadCard) {
            delete wb.favorites[item.key];
            delete wb.cards[item.key];
            metadataStaged = true;
            const saved = await saveSettingsConfirmed();
            if (!saved) {
                restoreMetadata();
                metadataStaged = false;
                toast('删除失败：收藏和装饰设置未保存');
                return false;
            }
        }
        const url = item.isGroup ? '/api/chats/group/delete' : '/api/chats/delete';
        const body = item.isGroup
            ? { id: item.chatId }
            : {
                // /api/chats/recent 返回的角色 avatar 已经带 .png，别再拼一次
                avatar_url: /\.png$/i.test(String(item.avatar || '')) ? item.avatar : `${item.avatar}.png`,
                chatfile: item.file,
            };
        const response = await fetch(url, {
            method: 'POST',
            headers: c.getRequestHeaders(),
            body: JSON.stringify(body),
        });
        if (!response.ok) throw new Error(`${response.status}`);
        queueDeletedImages(chatImages, { scanChats: true });
        queueDeletedImages(cardImages);
        await refresh(true);
        toast('已删除');
        return true;
    } catch (error) {
        if (metadataStaged) {
            restoreMetadata();
            const restored = await saveSettingsConfirmed();
            if (!restored) console.warn('[WB] 删除对话失败后恢复收藏/装饰设置失败');
        }
        console.warn('[WB] 删除对话失败', error);
        toast('删除失败');
        return false;
    }
}

function openSearch() {
    showSheet(`
        <div class="wb-sheet-title">搜索对话</div>
        <input class="wb-sheet-input" placeholder="角色名 / 正文关键词" autocomplete="off">
        <div class="wb-sheet-list"></div>
    `, pick => {
        const item = state.chats.find(x => x.key === pick);
        if (!item) return;
        closeSheet();
        void openChat(item);
    });
    const input = document.querySelector('#wb-sheet .wb-sheet-input');
    const list = document.querySelector('#wb-sheet .wb-sheet-list');
    const render = () => {
        const query = input.value.trim().toLowerCase();
        const rows = state.chats
            .filter(x => !query || x.name.toLowerCase().includes(query) || x.preview.toLowerCase().includes(query))
            .slice(0, 20);
        list.innerHTML = rows.length
            ? rows.map(x => `<button class="wb-sheet-row" data-pick="${esc(x.key)}">
                    <b>${esc(x.name)}</b><span>${esc(x.preview.slice(0, 40))}</span>
                </button>`).join('')
            : '<div class="wb-sheet-empty">没有匹配的对话</div>';
    };
    input.addEventListener('input', render);
    render();
    setTimeout(() => input.focus(), 60);
}

function refreshMessage(mesid) {
    const mes = document.querySelector(`#chat .mes[mesid="${mesid}"]`);
    if (!mes) return;
    mes.querySelectorAll('.wb-msg-head, .wb-msg-media, .wb-card-foot, .wb-verline').forEach(node => node.remove());
    mes.classList.remove('wb-system', 'wb-hidden');
    delete mes.dataset.wb;
    decorateMessages();
}

/** 隐藏/显示消息后同步卡片上的「已隐藏」标记（普通楼层的菜单和卡片结构保留） */
function isHiddenChatMessage(mes) {
    if (mes.getAttribute('is_system') !== 'true') return false;
    const name = mes.getAttribute('ch_name') || '';
    const type = mes.getAttribute('type') || '';
    // 原生系统消息、评论（/comment 的 Note）和原生小系统消息不算隐藏楼层
    if (name === NATIVE_SYSTEM_NAME || type === 'comment' || mes.classList.contains('smallSysMes')) return false;
    return true;
}

function syncHiddenMarker(mes) {
    if (!mes) return;
    const hidden = isHiddenChatMessage(mes);
    mes.classList.toggle('wb-hidden', hidden);
    const metaRow = mes.querySelector('.wb-meta-row');
    if (!metaRow) return;
    let tag = metaRow.querySelector('.wb-hidden-tag');
    if (hidden && !tag) {
        tag = document.createElement('span');
        tag.className = 'wb-hidden-tag';
        tag.textContent = '已隐藏';
        metaRow.insertBefore(tag, metaRow.querySelector('.wb-card-meta') || null);
    } else if (!hidden && tag) {
        tag.remove();
    }
}

function openDecor(options) {
    const { scope, key, mesid } = options;
    document.getElementById('wb-decor')?.remove();
    const deco = scope === 'card' ? cardDeco(key) : messageDeco(Number(mesid));
    if (!deco) return;

    const message = scope === 'message' ? ctx().chat?.[Number(mesid)] : null;
    const isUser = Boolean(message?.is_user);
    const locked = scope === 'message' && !isUser;
    const autoCm = message ? (Array.isArray(message.swipes) ? message.swipes.length : 1) : '';
    const cardOwner = scope === 'card' ? String(key || '').split('::')[0] : '';
    const cardSourceD = cardOwner.startsWith('c:') || cardOwner.startsWith('g:')
        ? charDeco(cardOwner.slice(2))
        : null;
    const inheritedSource = String(cardSourceD?.source || '').trim() || DEFAULT_SOURCE;

    const box = document.createElement('div');
    box.id = 'wb-decor';
    box.innerHTML = `
        <div class="wb-sheet-mask" data-decor="cancel"></div>
        <div class="wb-sheet-panel">
            <div class="wb-sheet-title">装饰卡片</div>
            <div class="wb-decor-grid">
                ${deco.images.map((src, index) => `<span class="wb-ph" data-rm="${index}"><img src="${esc(src)}" alt=""></span>`).join('')}
                ${deco.images.length < 9 ? '<button class="wb-decor-add" data-decor="add">＋</button>' : ''}
            </div>
            <div class="wb-decor-hint">最多 9 张 · 点图可删除</div>
            <div class="wb-decor-sub">卡片背景</div>
            ${deco.bg
                ? `<div class="wb-decor-media">
                        <span class="wb-ph"><img src="${esc(deco.bg)}" alt=""></span>
                        <div class="wb-decor-media-actions">
                            <button class="wb-decor-media-btn" data-decor="bgchange">更换</button>
                            <button class="wb-decor-media-btn is-danger" data-decor="bgdel">删除</button>
                        </div>
                   </div>`
                : '<div class="wb-decor-grid"><button class="wb-decor-add" data-decor="bgadd">＋</button></div>'}
            <div class="wb-decor-hint">${deco.bg ? '卡片背景' : '点＋给这张卡片换背景'}</div>
            ${scope === 'card' ? `<label class="wb-decor-source">来自<input data-text="source" value="${esc(deco.source || '')}" placeholder="${esc(inheritedSource)}" maxlength="20"></label>
            <div class="wb-decor-hint">留空跟随角色装饰里的「来自」；现在是「${esc(inheritedSource)}」</div>` : ''}
            <div class="wb-decor-nums">
                <label>转发<input data-num="re" type="number" inputmode="numeric" value="${deco.stats.re ?? ''}" placeholder="0"></label>
                <label>评论<input data-num="cm" value="${locked ? autoCm : (deco.stats.cm ?? '')}" ${locked ? 'readonly' : ''} placeholder="0"></label>
                <label>赞<input data-num="like" value="${locked ? '' : (deco.stats.like ?? '')}" ${locked ? 'readonly' : ''} placeholder="${locked ? '自动' : '0'}"></label>
            </div>
            <div class="wb-decor-actions">
                <button class="wb-sheet-row is-cancel" data-decor="cancel">取消</button>
                <button class="wb-sheet-row" data-decor="save">保存</button>
            </div>
        </div>`;
    document.body.appendChild(box);

    let busy = false;
    box.addEventListener('click', async event => {
        const action = event.target.closest('[data-decor]')?.dataset.decor;
        const removeIndex = event.target.closest('[data-rm]')?.dataset.rm;
        if (busy) return;

        if (removeIndex !== undefined) {
            busy = true;
            try {
                const url = deco.images[Number(removeIndex)];
                if (!url) return;
                if (!(await confirmSheet('确定删除这张图片？<br>删除后不可恢复。', '删除'))) return;
                const index = deco.images.indexOf(url);
                if (index < 0) return;
                deco.images.splice(index, 1);
                persistDeco(scope);
                if (scope === 'card') renderFeed();
                else refreshMessage(Number(mesid));
                box.remove();
                openDecor(options);
                queueDeletedImages(url, { scanChats: scope === 'message' });
                toast('已删除');
            } finally {
                busy = false;
            }
            return;
        }
        if (action === 'cancel') {
            box.remove();
            return;
        }
        if (action === 'bgadd' || action === 'bgchange') {
            busy = true;
            try {
                const file = await pickImageFile();
                if (!file) return;
                toast('上传中…');
                const oldUrl = deco.bg || '';
                const url = await uploadImage(file);
                deco.bg = url;
                persistDeco(scope);
                // 立刻刷到卡片上（不用等再点「保存」）
                if (scope === 'card') renderFeed();
                else refreshMessage(Number(mesid));
                box.remove();
                openDecor(options);
                if (oldUrl && oldUrl !== url) queueDeletedImages(oldUrl, { scanChats: scope === 'message' });
                toast('已更新');
            } catch (error) {
                console.warn('[WB] 卡片背景上传失败', error);
                toast(uploadFailMessage(error));
            } finally {
                busy = false;
            }
            return;
        }
        if (action === 'bgdel') {
            busy = true;
            try {
                const oldUrl = deco.bg || '';
                if (!oldUrl) return;
                if (!(await confirmSheet('确定删除这张卡片背景？<br>删除后不可恢复。', '删除'))) return;
                deco.bg = '';
                persistDeco(scope);
                if (scope === 'card') renderFeed();
                else refreshMessage(Number(mesid));
                box.remove();
                openDecor(options);
                queueDeletedImages(oldUrl, { scanChats: scope === 'message' });
                toast('已删除');
            } finally {
                busy = false;
            }
            return;
        }
        if (action === 'add') {
            busy = true;
            try {
                const file = await pickImageFile();
                if (!file) return;
                toast('上传中…');
                const url = await uploadImage(file);
                deco.images.push(url);
                if (deco.images.length > 9) deco.images.length = 9;
                persistDeco(scope);
                if (scope === 'card') renderFeed();
                else refreshMessage(Number(mesid));
                box.remove();
                openDecor(options);
                toast('已添加');
            } catch (error) {
                console.warn('[WB] 图片上传失败', error);
                toast(uploadFailMessage(error));
            } finally {
                busy = false;
            }
            return;
        }
        if (action === 'save') {
            const sourceInput = box.querySelector('[data-text="source"]');
            if (sourceInput) deco.source = sourceInput.value.trim();
            for (const input of box.querySelectorAll('[data-num]')) {
                if (input.readOnly) continue;
                const field = input.dataset.num;
                const raw = input.value.trim();
                if (raw === '') delete deco.stats[field];
                else deco.stats[field] = Math.max(0, Math.round(Number(raw) || 0));
            }
            persistDeco(scope);
            box.remove();
            if (scope === 'card') renderFeed();
            else refreshMessage(Number(mesid));
            toast('已保存');
        }
    });
}


function openVersions(mesid) {
    const c = ctx();
    const message = c.chat?.[mesid];
    if (!message) return;
    const total = Array.isArray(message.swipes) ? message.swipes.length : 1;
    const current = Number(message.swipe_id ?? 0);
    const previews = (message.swipes || [message.mes]).map((text, index) => {
        const plain = String(text || '')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .replace(/[*_`>#]/g, '')
            .trim()
            .slice(0, 64);
        return `<button class="wb-ver-item${index === current ? ' is-current' : ''}" data-pick="v:${index}">
            <span class="wb-ver-index">版本 ${index + 1}${index === current ? ' · 当前' : ''}</span>
            <span class="wb-ver-text">${esc(plain || '（空）')}</span>
        </button>`;
    }).join('');
    showSheet(`
        <div class="wb-sheet-title">共 ${total} 个版本</div>
        <div class="wb-ver-list">${previews}</div>
        <button class="wb-sheet-row is-cancel" data-pick="cancel">取消</button>
    `, pick => {
        if (pick === 'cancel') {
            closeSheet();
            return;
        }
        if (pick.startsWith('v:')) {
            const index = Number(pick.slice(2));
            closeSheet();
            switchVersion(mesid, index);
            // 重画后这条消息是新节点，重新挂一次装饰
            setTimeout(() => decorateMessages(), 60);
        }
    });
}


// ---------------------------------------------------------------- 渲染 / 模式

function app() {
    return document.getElementById('wb-app');
}

function renderFeed() {
    if (state.view !== 'feed') return;
    const root = app();
    if (!root) return;
    const page = root.querySelector('.wb-page');
    const scrollTop = page ? page.scrollTop : 0;
    root.innerHTML = RENDER.feed();
    const next = root.querySelector('.wb-page');
    if (next) next.scrollTop = scrollTop;
    setupFeedCardBgs();
}

/** 首页卡片背景：只给视口附近的卡片真正挂 --wb-card-bg，其余等滚近再挂。
 *  过去直接写进 HTML 的 style，20 张卡片的 CSS 背景图会一次性全部请求。 */
let feedBgObserver = null;

function applyFeedCardBg(card) {
    const bg = card?.dataset.wbBg;
    if (!bg || card.classList.contains('has-card-bg')) return;
    card.style.setProperty('--wb-card-bg', `url('${bg}')`);
    card.classList.add('has-card-bg');
    delete card.dataset.wbBg;
}

function setupFeedCardBgs() {
    feedBgObserver?.disconnect();
    feedBgObserver = null;
    const root = app();
    const pending = [];
    const rootRect = root?.getBoundingClientRect();
    const rootVisible = Boolean(rootRect && rootRect.width > 0 && rootRect.height > 0);
    for (const card of root?.querySelectorAll('.wb-card[data-wb-bg]') || []) {
        const rect = card.getBoundingClientRect();
        if (rootVisible && rect.bottom >= -600 && rect.top <= window.innerHeight + 600) applyFeedCardBg(card);
        else pending.push(card);
    }
    if (!pending.length) return;
    if (typeof IntersectionObserver !== 'function') {
        pending.forEach(applyFeedCardBg);
        return;
    }
    feedBgObserver = new IntersectionObserver(entries => {
        if (state.view !== 'feed') return;
        for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            applyFeedCardBg(entry.target);
            feedBgObserver?.unobserve(entry.target);
        }
    }, { root: null, rootMargin: '600px 0px' });
    for (const card of pending) feedBgObserver.observe(card);
}

function setView(view) {
    // 从聊天页点 ＋ 进菜单后的 1 秒过渡期内，用户若已经点到别的页，就别再把他拉回菜单
    if (pendingMenuView && view !== 'menu') pendingMenuLeft = true;
    if (view !== 'people' && peopleSelectMode) resetPeopleSelection();
    state.view = view;
    if (view === 'feed') persistUiPage('feed');
    const root = app();
    if (root) root.innerHTML = (RENDER[view] || RENDER.feed)();
    if (view === 'feed') {
        setupFeedCardBgs();
        void refresh();
    } else {
        feedBgObserver?.disconnect();
        feedBgObserver = null;
    }
}

let openingChat = null;
let chatScrollSettledKey = '';

/** 进对话要等 ST 把角色/聊天文件和全部楼层画完（长对话约 0.9s），这期间先盖一层加载页，
 *  否则首页毫无反应，用户会以为没点进去。 */
function showChatOpening(item) {
    hideChatOpening();
    const box = document.createElement('div');
    box.id = 'wb-chat-opening';
    const name = item?.name || '对话';
    const sub = item?.chatName && item.chatName !== name ? item.chatName : '';
    box.innerHTML = `
        <div class="wb-co-dots"><i></i><i></i><i></i></div>
        <div class="wb-co-title">正在打开对话…</div>
        <div class="wb-co-name">${esc(name)}</div>
        ${sub ? `<div class="wb-co-sub">${esc(sub)}</div>` : ''}`;
    document.body.appendChild(box);
}

function hideChatOpening() {
    document.getElementById('wb-chat-opening')?.remove();
}

function chatOpenReady(opening) {
    const c = ctx();
    if (opening.isGroup) {
        if (String(c.groupId || '') !== String(opening.group)) return false;
    } else if (String(c.characterId ?? '') !== String(opening.characterIndex)) {
        return false;
    }
    if (String(c.chatId || '') !== String(opening.chatId || '')) return false;
    const total = Array.isArray(c.chat) ? c.chat.length : 0;
    if (total <= 0) return !document.querySelector('#chat .mes');
    // ST 的 printMessages 只画最后 chat_truncation 楼（默认 100）：拿总数等会一直等到超时
    const truncation = Number(c.powerUserSettings?.chat_truncation) || 0;
    const wanted = truncation > 0 ? Math.min(total, truncation) : total;
    if (document.querySelectorAll('#chat .mes').length < wanted) return false;
    // 最后一楼（mesid = total - 1）已经在 DOM 里，避免把上一场聊天的旧楼层当成打开完成
    return Boolean(document.querySelector(`#chat .mes[mesid="${total - 1}"]`));
}

function waitForChatOpen(opening, timeout = 8000) {
    return new Promise(resolve => {
        if (chatOpenReady(opening)) { resolve(true); return; }
        const chat = document.querySelector('#chat');
        if (!chat || typeof MutationObserver !== 'function') {
            // 极老环境没有 MutationObserver 才退回 25ms 轮询
            const started = performance.now();
            const tick = () => {
                if (chatOpenReady(opening)) { resolve(true); return; }
                if (performance.now() - started >= timeout) { resolve(false); return; }
                setTimeout(tick, 25);
            };
            tick();
            return;
        }
        let done = false;
        const finish = ok => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            observer.disconnect();
            resolve(ok);
        };
        const observer = new MutationObserver(() => {
            if (chatOpenReady(opening)) finish(true);
        });
        observer.observe(chat, { childList: true });
        const timer = setTimeout(() => finish(chatOpenReady(opening)), timeout);
    });
}

async function openChat(item) {
    if (openingChat) return;
    const c = ctx();
    const characterIndex = item.isGroup ? -1 : (c.characters ?? []).findIndex(x => x.avatar === item.avatar);
    if (!item.isGroup && characterIndex === -1) return;
    const opening = {
        chatId: String(item.chatId || ''),
        characterIndex,
        group: String(item.group || ''),
        isGroup: Boolean(item.isGroup),
    };
    openingChat = opening;
    chatScrollSettledKey = '';
    try {
        showChatOpening(item);
        if (item.isGroup) {
            // 同样是先选中群组；否则 selected_group 为空，群里点开任意聊天都没有群上下文。
            await openGroupById(String(item.group));
            if (item.chatId && String(c.getCurrentChatId?.() || c.chatId || '') !== String(item.chatId)) {
                await c.openGroupChat?.(String(item.group), item.chatId);
            }
        } else {
            const target = c.characters?.[characterIndex];
            // ST 的 selectCharacterById 会按角色记住的 chat 载入一次；先把它指到目标，
            // 避免先切到“上次打开的聊天”。即使 ST 仍然加载了旧聊天，下面的覆盖层也会挡住它。
            if (item.chatId && target && target.chat !== item.chatId) target.chat = item.chatId;
            await c.selectCharacterById(characterIndex);
            if (String(c.getCurrentChatId?.() || c.chatId || '') !== String(item.chatId)) {
                await c.openCharacterChat(item.chatId);
            }
        }
        await waitForChatOpen(opening);
        // 首页覆盖层还盖着：先把聊天页 decorate 完，再一次性露出。
        document.body.classList.add('wb-chat');
        document.body.classList.remove('wb-home');
        state.home = false;
        updateChat();
        openingChat = null;
        cancelLeavingChat();
        updateMode();
        if (document.body.classList.contains('wb-chat')) {
            const chatUi = currentChatUi();
            if (chatUi) persistUiPage('chat', { chat: chatUi });
        }
    } catch (error) {
        console.warn('[WB] 打开对话失败', error);
        openingChat = null;
        updateMode();
    } finally {
        if (openingChat === opening) openingChat = null;
        hideChatOpening();
    }
}

function updateMode() {
    if (openingChat) return;
    const c = ctx();
    const wasChat = document.body.classList.contains('wb-chat');
    // 关对话的瞬间 welcomePanel 还没画出来、chatId 也可能还没清，所以两条都要看
    const welcome = Boolean(document.querySelector('#chat .welcomePanel'));
    const emptyChat = welcome || (!c.chatId && !document.querySelector('#chat .mes'));
    state.home = emptyChat;
    if (emptyChat) chatScrollSettledKey = '';
    document.body.classList.toggle('wb-home', emptyChat);
    document.body.classList.toggle('wb-chat', !emptyChat);

    const root = app();
    // 正在从对话页退出（preShowFeed 之后、ST 还没清完）时别把它藏回去，否则会闪一下原生界面
    const showApp = emptyChat || leavingChat;
    if (emptyChat) cancelLeavingChat();
    // 原生面板开着的时候绝对不能把我们的界面放出来（会盖住面板 = 一帧列表/原生页）
    const panelOpen = document.body.classList.contains('wb-panel-open');
    if (root) {
        const display = (showApp && !panelOpen) ? '' : 'none';
        if (root.style.display !== display) root.style.display = display;
    }

    if (emptyChat) {
        document.body.classList.remove('wb-composer-open');
        document.getElementById('wb-inputbar')?.remove();
        // 从聊天页「打开菜单」过来时别先切回首页（会闪一下 feed）
        if (pendingMenuView) {
            if (!pendingMenuLeft && state.view !== 'menu') setView('menu');
        } else if (state.returningChat) {
            if (state.view !== 'menu') setView('menu');
        } else if (state.view === 'menu') {
            // 从聊天页 ＋ 进菜单后，酒馆真正关闭对话可能晚于 pendingMenuView 的 1s 兜底；
            // 用户当前明确停在菜单页，迟到的空对话状态不能把他踢回首页。
        } else if (state.view !== 'feed') {
            // 只有「刚刚从聊天页退出来」才强制回首页；用户本来就在菜单/用户/角色页时，
            // ST 的 CHAT_CHANGED 或 #chat 变动触发的 updateMode 不能把他踢回首页。
            if (wasChat) setView('feed');
        } else {
            void refresh();
        }
    } else {
        state.returningChat = false;
        // 进聊天页：等原生把 .mes 画出来再装饰
        scheduleChatSync();
    }

    if (!restoringUi) {
        if (emptyChat) {
            // 真正停在首页（推荐/精选）才记；菜单、人物列表不算
            if (state.view === 'feed' && !pendingMenuView && !state.returningChat) persistUiPage('feed');
        } else {
            const chat = currentChatUi();
            if (chat) persistUiPage('chat', { chat });
        }
    }
    statusBar?.sync();
}

let chatSyncTimer = 0;
let chatSyncRetry = 0;

/** 合并短时间内重复的 updateChat：同一轮只跑一次，并保留一次延迟补跑（ST 晚画 .mes 时兜底） */
function scheduleChatSync() {
    if (!chatSyncTimer) {
        chatSyncTimer = setTimeout(() => {
            chatSyncTimer = 0;
            if (!state.home) updateChat();
        }, 0);
    }
    clearTimeout(chatSyncRetry);
    chatSyncRetry = setTimeout(() => {
        chatSyncRetry = 0;
        if (state.home) return;
        // 只有确实还有没装饰的楼层才补跑（ST 晚画 .mes 的兜底）；已经全部画好就别再白跑一轮
        if (document.querySelector('#chat .mes:not([data-wb])')) updateChat();
    }, 450);
}

// ---------------------------------------------------------------- 聊天页

const CHATBAR_ID = 'wb-chatbar';
const INPUTBAR_ID = 'wb-inputbar';


const PLACEHOLDER_TEXT = '有话要说，快来评论';

/** 照 srBook：不改 DOM，只把原生输入框的 placeholder 换成我们的文案 */
function syncPlaceholder() {
    const textarea = document.getElementById('send_textarea');
    if (!textarea) return;
    if (textarea.getAttribute('connected_text') !== PLACEHOLDER_TEXT) {
        textarea.setAttribute('connected_text', PLACEHOLDER_TEXT);
    }
    if (textarea.getAttribute('no_connection_text') !== PLACEHOLDER_TEXT) {
        textarea.setAttribute('no_connection_text', PLACEHOLDER_TEXT);
    }
    if (textarea.placeholder !== PLACEHOLDER_TEXT) {
        textarea.placeholder = PLACEHOLDER_TEXT;
    }
}

/** 退出对话前先把我们的界面顶上来：否则 ST 关对话时会先露出原生首页（welcomePanel），闪一下 */
let leavingChat = false;
let leavingChatTimer = 0;

function isChatGenerationBusy() {
    // isSendPress 就是原生 closeCurrentChat 拒绝关闭时检查的那个标志；DOM 标志作为流式帧兜底
    return isSendPress === true || document.body.dataset.generating === 'true' || document.body.dataset.swiping === 'true';
}

function cancelLeavingChat() {
    leavingChat = false;
    if (leavingChatTimer) {
        clearTimeout(leavingChatTimer);
        leavingChatTimer = 0;
    }
}

/** 过渡期间的一块白幕：比 #wb-app 低一层、比原生界面高一层，保证中间永远不露原生像素 */
function showCurtain() {
    let el = document.getElementById('wb-cover');
    if (!el) {
        el = document.createElement('div');
        el.id = 'wb-cover';
        (document.getElementById('sheld') || document.body).appendChild(el);
    }
    el.classList.add('is-on');
    requestAnimationFrame(() => requestAnimationFrame(() => {
        setTimeout(() => el.classList.remove('is-on'), 160);
    }));
}

/**
 * 启动恢复聊天时先用一块幕盖住 #wb-app 和原生界面，等对话真正打开再揭开。
 * 不能像退出对话那样把 #wb-app 隐藏再用 #sheld 里的 #wb-cover：那样原生顶栏会从幕上面露出来。
 * 这块幕挂在 body、层级高于 #wb-app，盖住整个屏幕（含原生顶栏）。
 */
function showBootCover() {
    let el = document.getElementById('wb-boot-cover');
    if (!el) {
        el = document.createElement('div');
        el.id = 'wb-boot-cover';
        document.body.appendChild(el);
    }
    // 不能只给一块纯白：等 ST 初始化 + 拉长聊天期间用户会以为没加载出来
    el.innerHTML = `
        <div class="wb-co-dots"><i></i><i></i><i></i></div>
        <div class="wb-co-title">正在打开对话…</div>`;
    el.classList.add('is-on');
}

function hideBootCover() {
    document.getElementById('wb-boot-cover')?.remove();
}

/** 解除启动时的遮罩；该显示首页还是聊天交给 updateMode 判断 */
function releaseBootChatHold() {
    if (!bootChatHold) return;
    bootChatHold = false;
    hideBootCover();
    updateMode();
}

function preShowFeed() {
    leavingChat = true;
    clearTimeout(leavingChatTimer);
    leavingChatTimer = setTimeout(() => {
        leavingChatTimer = 0;
        leavingChat = false;
    }, 2000);
    showCurtain();
    const root = app();
    if (root) root.style.display = '';
    if (pendingMenuView) {
        if (!pendingMenuLeft && state.view !== 'menu') setView('menu');
    } else if (state.view === 'menu') {
        // 用户已经主动进了菜单页（或关闭对话比 1s 兜底慢）：这次是有意关聊天，不要把菜单页打回首页。
    } else if (state.view !== 'feed') setView('feed');
    else renderFeed();
    if (!pendingMenuView && state.view === 'feed') persistUiPage('feed');
}

/** 关闭当前对话。生成/滑动生成中原生 closeCurrentChat 会拒绝关闭，
 *  所以这里必须先拒绝，不能提前把首页/菜单露到还在生成的聊天上面。
 *  仍然走原生按钮的 click，让其它监听原生关闭事件的逻辑照常收到通知。 */
function closeChatNow() {
    if (isChatGenerationBusy()) {
        toast('正在生成，请先停止生成');
        return false;
    }
    if (leavingChat) return false;
    preShowFeed();
    document.getElementById('option_close_chat')?.click();
    return true;
}

const IDLE_MENUS = ['options', 'extensionsMenu'];
let idleMenuOpen = false;

function closeIdleMenus() {
    if (!idleMenuOpen) return;
    idleMenuOpen = false;
    for (const id of IDLE_MENUS) {
        const menu = document.getElementById(id);
        if (menu?.classList.contains('wb-idle-menu')) {
            menu.classList.remove('wb-idle-menu');
            menu.style.display = 'none';
        }
    }
}

/** 收起态的两个原生菜单：手动显示并固定在评论栏/评论区上方，横向对齐被点的按钮 */
function toggleIdleMenu(id, trigger = null) {
    const menu = document.getElementById(id);
    if (!menu) return;
    const wasOpen = menu.classList.contains('wb-idle-menu');
    closeIdleMenus();
    if (wasOpen) return;
    menu.classList.add('wb-idle-menu');
    idleMenuOpen = true;
    // 展开评论区时，菜单要浮在评论区上方而不是被挡住
    const open = document.body.classList.contains('wb-composer-open');
    const form = document.getElementById('send_form');
    const bottom = open && form ? Math.round(form.getBoundingClientRect().height) + 8 : 64;
    menu.style.setProperty('--wb-menu-bottom', `${bottom}px`);
    menu.style.display = 'block';
    // 分享/评论按钮在评论栏右侧，菜单要跟着按钮走；展开态同理跟 😊/＋
    const rect = trigger?.getBoundingClientRect?.();
    const width = menu.offsetWidth || 168;
    const left = rect && rect.width
        ? Math.min(window.innerWidth - width - 10, Math.max(10, rect.left + rect.width / 2 - width / 2))
        : 12;
    menu.style.setProperty('--wb-menu-left', `${Math.round(left)}px`);
}

function buildInputbar() {
    if (document.getElementById(INPUTBAR_ID)) return;
    const host = document.getElementById('sheld') || document.body;
    const bar = document.createElement('div');
    bar.id = INPUTBAR_ID;
    const meId = currentPersonaId();
    const thumb = meId ? `/thumbnail?type=persona&file=${encodeURIComponent(meId)}` : '';
    bar.innerHTML = `
        <span class="wb-ib-pill" data-wb-ib="open">
            <span class="wb-ib-avatar">${thumb ? `<img src="${esc(thumb)}" alt="" onerror="this.remove()">` : ''}</span>
            <span class="wb-ib-text">和当前<b class="wb-ib-count">0</b>人一起讨论</span>
        </span>
        <span class="wb-ib-btn wb-ib-stop" data-wb-ib="stop" title="停止生成">${ICON.stop}</span>
        <span class="wb-ib-btn" data-wb-ib="share" title="转发 / 更多">${ICON.share}</span>
        <span class="wb-ib-btn" data-wb-ib="comment" title="评论">${ICON.sparkComment}</span>`;
    host.appendChild(bar);
    bar.addEventListener('click', event => {
        const act = event.target.closest('[data-wb-ib]')?.dataset.wbIb;
        if (!act) return;
        // 收起态：分享键 = 酒馆原生三线菜单（#options），评论键 = 魔杖菜单（#extensionsMenu）。
        // 原生按钮这时藏在 #send_form 里、Popper 锚点没尺寸，所以菜单由我们自己显示/定位，
        // 菜单条目本身还是原生那套（点击处理照旧）
        if (act === 'share') {
            event.stopPropagation();
            toggleIdleMenu('options', event.target.closest('[data-wb-ib]'));
            return;
        }
        if (act === 'comment') {
            event.stopPropagation();
            toggleIdleMenu('extensionsMenu', event.target.closest('[data-wb-ib]'));
            return;
        }
        if (act === 'stop') {
            event.stopPropagation();
            document.getElementById('mes_stop')?.click();
            return;
        }
        closeIdleMenus();
        openComposer();
    });
    syncInputbar();
}

function syncInputbar(messageCount = null) {
    const bar = document.getElementById(INPUTBAR_ID);
    if (!bar) return;
    // 人格可能在用户面板里换过：不重建整条栏，只换头像
    const meId = currentPersonaId();
    const avatar = bar.querySelector('.wb-ib-avatar');
    if (avatar && avatar.dataset.wbPersona !== meId) {
        avatar.dataset.wbPersona = meId;
        const thumb = meId ? `/thumbnail?type=persona&file=${encodeURIComponent(meId)}` : '';
        avatar.innerHTML = thumb ? `<img src="${esc(thumb)}" alt="" onerror="this.remove()">` : '';
    }
    const countEl = bar.querySelector('.wb-ib-count');
    if (!countEl) return;
    const count = messageCount ?? document.querySelectorAll('#chat .mes').length;
    const page = chatPageStore();
    const text = String(page?.discusses || count);
    if (countEl.textContent !== text) countEl.textContent = text;
}

/** 展开态输入框高度：1 行起，最多 10 行，再多内部滚动 */
let composerFitRaf = 0;
let composerMetrics = null;
let composerLastLen = null;
let composerLastNewlines = null;

function scheduleComposerFit() {
    if (composerFitRaf) return;
    composerFitRaf = requestAnimationFrame(() => {
        composerFitRaf = 0;
        fitComposer();
    });
}

function measureComposerMetrics(ta) {
    const cs = getComputedStyle(ta);
    const lh = parseFloat(cs.lineHeight) || 19;
    const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const border = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
    return {
        border,
        min: Math.ceil(lh + pad + border),
        max: Math.ceil(lh * 10 + pad + border),
    };
}

function fitComposer(force = false) {
    const ta = document.getElementById('send_textarea');
    if (!ta || !document.body.classList.contains('wb-composer-open')) return;
    const metrics = composerMetrics || (composerMetrics = measureComposerMetrics(ta));
    const raw = String(ta.value ?? '');
    const newlines = raw.split('\n').length - 1;
    const current = parseFloat(ta.style.getPropertyValue('--wb-ta-h')) || 0;
    const shrank = composerLastLen !== null
        && (raw.length < composerLastLen || newlines < (composerLastNewlines ?? 0));
    // 到 10 行封顶后，继续打字/粘贴只会内部滚动，不用再量高度
    if (!force && !shrank && current >= metrics.max) {
        composerLastLen = raw.length;
        composerLastNewlines = newlines;
        return;
    }
    // 只有打开、第一次、或内容变短时才归零重测；平时增长直接看 scrollHeight
    if (force || shrank || current < metrics.min) ta.style.setProperty('--wb-ta-h', '0px');
    const content = Math.ceil(ta.scrollHeight + metrics.border);
    const next = Math.max(metrics.min, Math.min(metrics.max, content));
    if (ta.style.getPropertyValue('--wb-ta-h') !== `${next}px`) {
        ta.style.setProperty('--wb-ta-h', `${next}px`);
    }
    composerLastLen = raw.length;
    composerLastNewlines = newlines;
}

/** 点底部评论栏 → 打开评论区（原生 #send_form 变成底部弹层） */
function openComposer() {
    document.body.classList.add('wb-composer-open');
    syncPlaceholder();
    composerMetrics = null;
    composerLastLen = null;
    composerLastNewlines = null;
    setTimeout(() => {
        document.getElementById('send_textarea')?.focus();
        fitComposer(true);
    }, 80);
}

function closeComposer() {
    document.body.classList.remove('wb-composer-open');
    if (composerFitRaf) {
        cancelAnimationFrame(composerFitRaf);
        composerFitRaf = 0;
    }
    composerMetrics = null;
    composerLastLen = null;
    composerLastNewlines = null;
    const ta = document.getElementById('send_textarea');
    if (ta) {
        ta.style.removeProperty('--wb-ta-h');
    }
}

/** QR 助手入口：复用顶部“综合”文字，不再往输入区加小火箭 */
function isQrAssistantOpen() {
    return Boolean(document.querySelector('#qr-assistant.visible'));
}

function openQrAssistant() {
    const rocket = document.getElementById('quick-reply-rocket-button');
    if (!rocket || !document.body.classList.contains('qra-enabled')) return;
    rocket.click();
}

let qrEntryWasOpen = false;

function buildChatbar() {
    if (document.getElementById(CHATBAR_ID)) return;
    const bar = document.createElement('header');
    bar.id = CHATBAR_ID;
    bar.innerHTML = `
        <div class="wb-chat-bar">
            <span class="wb-back" data-wb="back">‹</span>
            <span class="wb-searchpill" data-wb="pill"><span class="wb-chat-title">对话名</span><span class="wb-x">×</span></span>
            <span class="wb-more" data-wb="more">⋯</span>
        </div>
        <nav class="wb-tabbar">
            ${[
                ['综合', 'qr', 'QR助手'],
                ['智搜', 'ai-config', '预设'],
                ['实时', 'api', 'API 连接'],
                ['用户', 'world', '世界书'],
                ['视频', 'user-settings', '用户设置'],
                ['图片', 'extensions', '扩展'],
            ].map(([label, key, title]) =>
                `<span class="wb-tab${key === 'qr' ? ' wb-tab-qr' : ''}" data-wb-tab="${key}" aria-label="${title}" title="${title}">${label}</span>`).join('')}
            <span class="wb-tab is-plus" data-wb-tab="menu">＋</span>
        </nav>`;
    (document.getElementById('sheld') || document.body).appendChild(bar);
    bar.addEventListener('click', event => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target) return;
        // 小 × 单独负责重命名；胶囊本体按外观开关打开/收起状态主页
        if (target.closest('.wb-x')) {
            renameCurrentChat();
            return;
        }
        const action = target.closest('[data-wb]')?.dataset.wb;
        if (action === 'back') {
            closeChatNow();
        } else if (action === 'pill') {
            statusBar?.toggleFromCapsule();
        } else if (action === 'more') {
            openChatMenu();
        }
    });

    // 标签栏：“综合”给 QR 助手做入口，后面五个字分别开原生抽屉，＋ 打开我们的菜单页
    bar.addEventListener('pointerdown', event => {
        if (event.target.closest('[data-wb-tab="qr"]')) qrEntryWasOpen = isQrAssistantOpen();
    });
    bar.addEventListener('click', event => {
        const tab = event.target.closest('[data-wb-tab]');
        if (!tab) return;
        if (tab.dataset.wbTab === 'menu') {
            openWeBlogMenu();
        } else if (tab.dataset.wbTab === 'qr') {
            // QR 的“点外部关闭”在 document capture：点开状态再点“综合”时，
            // 菜单会先被它关掉；这里不要再触发一次，否则看起来永远关不掉。
            const wasOpen = qrEntryWasOpen;
            qrEntryWasOpen = false;
            if (!wasOpen) openQrAssistant();
        } else if (tab.dataset.wbTab === 'ai-config') {
            openDrawerFromMenu('ai-config-button', '预设', { fromChat: true });
        } else if (tab.dataset.wbTab === 'api') {
            openDrawerFromMenu('sys-settings-button', 'API 连接', { fromChat: true });
        } else if (tab.dataset.wbTab === 'world') {
            openWorldPanel({ fromChat: true });
        } else if (tab.dataset.wbTab === 'user-settings') {
            openDrawerFromMenu('user-settings-button', '用户设置', { fromChat: true });
        } else if (tab.dataset.wbTab === 'extensions') {
            openDrawerFromMenu('extensions-settings-button', '扩展', { fromChat: true });
        }
    });
}

function openChatMenu() {
    showSheet(`
        <div class="wb-sheet-title">菜单</div>
        <button class="wb-sheet-row" data-pick="page">装饰本页（顶栏背景 / 数字）</button>
        <button class="wb-sheet-row" data-pick="close">关闭对话，回到首页</button>
        <button class="wb-sheet-row" data-pick="character">角色面板</button>
        <button class="wb-sheet-row" data-pick="settings">用户面板</button>
        <button class="wb-sheet-row" data-pick="menu">打开菜单</button>
        <button class="wb-sheet-row is-cancel" data-pick="cancel">取消</button>
    `, pick => {
        closeSheet();
        if (pick === 'page') openPageDecor();
        if (pick === 'close') closeChatNow();
        if (pick === 'character') openDrawerFromMenu('rightNavHolder', '角色面板', { fromChat: true });
        if (pick === 'settings') openDrawerFromMenu('persona-management-button', '用户面板', { fromChat: true });
        if (pick === 'menu') openWeBlogMenu();
    });
}

/** 关掉对话 → 回到我们自己的菜单页（8 格按钮 + 自定义背景）
 *  用 pendingMenuView 让 updateMode / preShowFeed 都别先把它扳回首页，否则会闪一下 feed */
let pendingMenuView = false;
let pendingMenuLeft = false;

function openWeBlogMenu() {
    if (isChatGenerationBusy()) {
        toast('正在生成，请先停止生成');
        return;
    }
    // 从聊天页点 ＋ 进来的：记住当前对话，菜单页的 ‹ 要能回到聊天
    if (document.body.classList.contains('wb-chat')) {
        const c = ctx();
        const chatId = c.getCurrentChatId?.() || c.chatId || '';
        const avatar = c.characters?.[c.characterId]?.avatar || '';
        const isGroup = Boolean(c.groupId);
        state.menuReturnChat = state.chats.find(item =>
            item.chatId === chatId && (isGroup ? item.isGroup : item.avatar === avatar))
            || { chatId, avatar, isGroup, name: c.name2 || '', key: `${isGroup ? 'g' : 'c'}:${avatar}:${chatId}` };
    } else {
        state.menuReturnChat = null;
    }
    pendingMenuView = true;
    pendingMenuLeft = false;
    if (!closeChatNow()) {
        // 原生拒绝关闭（还有生成/保存流程没结束）：撤销这次跳菜单的状态
        pendingMenuView = false;
        pendingMenuLeft = false;
        state.menuReturnChat = null;
        return;
    }
    // 兜底：1s 后如果还停在别的页，直接切过去
    setTimeout(() => {
        const left = pendingMenuLeft;
        pendingMenuView = false;
        pendingMenuLeft = false;
        if (!left && state.view !== 'menu') setView('menu');
    }, 1000);
}

// ---------------------------------------------------------------- 外观（正文字号 / 字体）

const LOOK_FONT_MAX = 3;
const FONT_SONG = '"Songti SC", "SimSun", "宋体", STSong, serif';
const DEFAULT_LOOK = { version: 1, size: 15, font: 'default', fontId: '', fonts: [], globalFont: false, topicColor: '#2b6cb0', topbg: '', feedMax: FEED_MAX_DEFAULT, statusTop: false, statusTail: false };

function lookStore() {
    const store = wbSettings();
    if (!store.look || typeof store.look !== 'object') store.look = { ...DEFAULT_LOOK, fonts: [] };
    const look = store.look;
    if (Number(look.version) !== DEFAULT_LOOK.version) {
        look.version = DEFAULT_LOOK.version;
        if (!Number.isFinite(Number(look.size))) look.size = DEFAULT_LOOK.size;
    }
    const size = Number(look.size);
    look.size = Number.isFinite(size) ? Math.max(13, Math.min(20, Math.round(size))) : DEFAULT_LOOK.size;
    if (!['default', 'song', 'custom'].includes(look.font)) look.font = 'default';
    if (!Array.isArray(look.fonts)) look.fonts = [];
    if (typeof look.fontId !== 'string') look.fontId = '';
    if (typeof look.globalFont !== 'boolean') look.globalFont = false;
    if (typeof look.topbg !== 'string') look.topbg = '';
    if (typeof look.statusTop !== 'boolean') look.statusTop = false;
    if (typeof look.statusTail !== 'boolean') look.statusTail = false;
    const feedMax = Number(look.feedMax);
    look.feedMax = Number.isFinite(feedMax)
        ? Math.max(FEED_MAX_MIN, Math.min(FEED_MAX_MAX, Math.round(feedMax)))
        : FEED_MAX_DEFAULT;
    if (typeof look.topicColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(look.topicColor.trim())) {
        look.topicColor = DEFAULT_LOOK.topicColor;
    } else {
        look.topicColor = look.topicColor.trim().toLowerCase();
    }
    return look;
}

// 自定义字体字节只存本机 IndexedDB，不发服务器
const FONT_DB = 'wb-fonts';
const FONT_STORE = 'fonts';
let fontDbPromise = null;
const fontBlobUrls = new Map();
let fontFaceToken = 0;

function fontDb() {
    if (!fontDbPromise) {
        fontDbPromise = new Promise((resolve, reject) => {
            const request = indexedDB.open(FONT_DB, 1);
            request.onupgradeneeded = () => {
                const db = request.result;
                if (!db.objectStoreNames.contains(FONT_STORE)) db.createObjectStore(FONT_STORE);
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }
    return fontDbPromise;
}

async function idbFontGet(id) {
    const db = await fontDb();
    return new Promise((resolve, reject) => {
        const request = db.transaction(FONT_STORE, 'readonly').objectStore(FONT_STORE).get(id);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error);
    });
}

async function idbFontPut(id, blob) {
    const db = await fontDb();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(FONT_STORE, 'readwrite');
        tx.objectStore(FONT_STORE).put(blob, id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
    });
}

async function idbFontDelete(id) {
    const db = await fontDb();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(FONT_STORE, 'readwrite');
        tx.objectStore(FONT_STORE).delete(id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
    });
}

function fontFamily(id) {
    const safe = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
    return `WBFont_${safe || 'custom'}`;
}

function currentCustomFont() {
    const look = lookStore();
    return look.fonts.find(item => item.id === look.fontId) || null;
}

async function fontSource(font) {
    if (fontBlobUrls.has(font.id)) return fontBlobUrls.get(font.id);
    let blob = null;
    try {
        blob = await idbFontGet(font.id);
    } catch (error) {
        console.warn('[WB] 读取本地字体失败', error);
    }
    if (!blob) return '';
    const url = URL.createObjectURL(blob);
    fontBlobUrls.set(font.id, url);
    return url;
}

function ensureFontFace(url, family) {
    let style = document.getElementById('wb-font-face');
    if (!style) {
        style = document.createElement('style');
        style.id = 'wb-font-face';
        document.head.appendChild(style);
    }
    // 自定义字体偶发把 U+2026（…）画成两点；把省略号从主字体里排除，
    // 让它落到后面 "WBEllipsis" 的 Noto Sans 兜底字形上（见 style.css）。
    const css = `@font-face{font-family:"${family}";src:url("${url}");font-display:swap;unicode-range:U+0000-2025,U+2027-10FFFF;}`;
    if (style.textContent !== css) style.textContent = css;
}

async function queueFontFace(font) {
    const token = ++fontFaceToken;
    const source = await fontSource(font);
    if (!source || token !== fontFaceToken) return;
    ensureFontFace(source, fontFamily(font.id));
}

/** 把外观写到 CSS 变量：正文只用 --wb-msg-size / --wb-font */
function applyLook() {
    const look = lookStore();
    const body = document.body;
    body.style.setProperty('--wb-msg-size', `${look.size}px`);
    body.style.setProperty('--wb-topic-color', look.topicColor);
    let family = '';
    if (look.font === 'song') {
        family = FONT_SONG;
    } else if (look.font === 'custom') {
        const custom = currentCustomFont();
        if (custom) {
            family = `"${fontFamily(custom.id)}", "WBEllipsis", system-ui, sans-serif`;
            void queueFontFace(custom);
        }
    }
    if (family) body.style.setProperty('--wb-font', family);
    else body.style.removeProperty('--wb-font');
    const root = document.documentElement;
    if (look.globalFont && family) root.style.setProperty('--mainFontFamily', family);
    else root.style.removeProperty('--mainFontFamily');
    statusBar?.refresh();
}

function setLook(patch) {
    const look = lookStore();
    if (Number.isFinite(Number(patch.size))) {
        look.size = Math.max(13, Math.min(20, Math.round(Number(patch.size))));
    }
    if (['default', 'song', 'custom'].includes(patch.font)) look.font = patch.font;
    if (typeof patch.globalFont === 'boolean') look.globalFont = patch.globalFont;
    if (typeof patch.topicColor === 'string' && /^#[0-9a-f]{6}$/i.test(patch.topicColor.trim())) {
        look.topicColor = patch.topicColor.trim().toLowerCase();
    }
    if (Number.isFinite(Number(patch.feedMax))) {
        look.feedMax = Math.max(FEED_MAX_MIN, Math.min(FEED_MAX_MAX, Math.round(Number(patch.feedMax))));
    }
    if (typeof patch.statusTop === 'boolean') look.statusTop = patch.statusTop;
    if (typeof patch.statusTail === 'boolean') look.statusTail = patch.statusTail;
    try { ctx().saveSettingsDebounced(); } catch { /* 忽略 */ }
    applyLook();
    renderLook();
}

function useCustomFont(id) {
    const look = lookStore();
    const font = look.fonts.find(item => item.id === id);
    if (!font) return;
    look.font = 'custom';
    look.fontId = font.id;
    try { ctx().saveSettingsDebounced(); } catch { /* 忽略 */ }
    applyLook();
    renderLook();
}

async function removeCustomFont(id) {
    const look = lookStore();
    const index = look.fonts.findIndex(item => item.id === id);
    if (index < 0) return;
    look.fonts.splice(index, 1);
    if (look.fontId === id) {
        look.font = 'default';
        look.fontId = look.fonts[0]?.id || '';
    }
    try { ctx().saveSettingsDebounced(); } catch { /* 忽略 */ }
    applyLook();
    renderLook();
    const blobUrl = fontBlobUrls.get(id);
    if (blobUrl) {
        URL.revokeObjectURL(blobUrl);
        fontBlobUrls.delete(id);
    }
    try { await idbFontDelete(id); } catch (error) { console.warn('[WB] 删除本地字体失败', error); }
}

let lookPendingDelete = '';

// 长按自定义字体 = 改名（550ms；手指移动超过 10px 就当滚动，取消）
const LONG_PRESS_MS = 550;
let longPressTimer = 0;
let longPressFired = false;
let longPressFrom = null;
let lookPendingRename = '';

function askRenameFont(id) {
    const box = document.getElementById('wb-look');
    const layer = box?.querySelector('[data-role="font-rename"]');
    const font = lookStore().fonts.find(item => item.id === id);
    if (!layer || !font) return;
    lookPendingRename = id;
    const input = layer.querySelector('.wb-look-rename-input');
    if (input) {
        input.value = font.name;
        setTimeout(() => {
            input.focus();
            input.select();
            layer.querySelector('.wb-look-confirm-box')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }, 40);
    }
    layer.hidden = false;
}

function hideRenameFont() {
    lookPendingRename = '';
    const layer = document.getElementById('wb-look')?.querySelector('[data-role="font-rename"]');
    if (layer) layer.hidden = true;
}

function commitRenameFont() {
    const id = lookPendingRename;
    const layer = document.getElementById('wb-look')?.querySelector('[data-role="font-rename"]');
    const input = layer?.querySelector('.wb-look-rename-input');
    if (!id || !input) return;
    const name = String(input.value || '').trim().slice(0, 12);
    if (!name) {
        toast('名字不能为空');
        input.focus();
        return;
    }
    const look = lookStore();
    const font = look.fonts.find(item => item.id === id);
    hideRenameFont();
    if (!font || font.name === name) return;
    font.name = name;
    try { ctx().saveSettingsDebounced(); } catch { /* 忽略 */ }
    renderLook();
}

function askDeleteFont(id) {
    const box = document.getElementById('wb-look');
    const layer = box?.querySelector('[data-role="font-confirm"]');
    const font = lookStore().fonts.find(item => item.id === id);
    if (!layer || !font) return;
    lookPendingDelete = id;
    const text = layer.querySelector('[data-role="font-confirm-text"]');
    if (text) text.textContent = `删除字体「${font.name}」？字体只存在这台设备上，删掉后要重新上传。`;
    layer.hidden = false;
}

function hideFontConfirm() {
    const layer = document.getElementById('wb-look')?.querySelector('[data-role="font-confirm"]');
    if (layer) layer.hidden = true;
    lookPendingDelete = '';
}

function buildLook() {
    if (document.getElementById('wb-look')) return;
    const box = document.createElement('div');
    box.id = 'wb-look';
    box.innerHTML = `
        <div class="wb-look-mask" data-look="close"></div>
        <section class="wb-look-panel" role="dialog" aria-modal="true" aria-label="外观">
            <header class="wb-look-head">
                <span class="wb-look-title">外观</span>
                <button class="wb-look-done" data-look="close">完成</button>
            </header>
            <div class="wb-look-body">
                <div class="wb-look-group">
                    <div class="wb-look-row">
                        <span class="wb-look-label">正文字号</span>
                        <div class="wb-look-stepper">
                            <button data-look="size" data-delta="-1" aria-label="减小">−</button>
                            <b class="wb-look-size">15</b>
                            <button data-look="size" data-delta="1" aria-label="增大">+</button>
                        </div>
                    </div>
                    <div class="wb-look-row wb-look-row-font">
                        <span class="wb-look-label">字体</span>
                        <span class="wb-look-hint">最多 3 个 · 长按改名</span>
                    </div>
                    <div class="wb-look-fonts"></div>
                    <button class="wb-look-global" data-look="global-font">把当前字体也设为酒馆全局字体</button>
                    <p class="wb-look-preview">就按这个字号和字体显示正文。</p>
                </div>
                <div class="wb-look-group">
                    <div class="wb-look-row">
                        <span class="wb-look-label">首页对话数</span>
                        <div class="wb-look-stepper">
                            <button data-look="feed" data-delta="-1" aria-label="减少">−</button>
                            <b class="wb-look-feed">20</b>
                            <button data-look="feed" data-delta="1" aria-label="增加">+</button>
                        </div>
                    </div>
                    <p class="wb-look-note">首页一次加载多少个最近对话（5–100），按最近消息时间从新到旧排列。</p>
                </div>
                <div class="wb-look-group">
                    <div class="wb-look-row">
                        <span class="wb-look-label">对话名颜色</span>
                    <button type="button" class="wb-look-topic-swatch" data-look="topic-color" aria-label="首页对话名颜色"></button>
                        <button type="button" class="wb-look-topic-reset" data-look="topic-reset" aria-label="恢复默认对话名颜色">默认</button>
                    </div>
                    <p class="wb-look-note">首页卡片正文前的 #对话名# 用这个颜色。</p>
                </div>
                <div class="wb-look-group">
                    <div class="wb-look-row">
                        <span class="wb-look-label">聊天顶栏背景</span>
                        <span class="wb-look-hint">所有聊天通用</span>
                    </div>
                    <div class="wb-look-topbar-preview" data-role="look-topbar-preview"></div>
                    <div class="wb-look-topbar-actions">
                        <button type="button" class="wb-look-topbar-btn" data-look="topbg-upload">上传</button>
                        <button type="button" class="wb-look-topbar-btn is-danger" data-look="topbg-del" hidden>删除</button>
                    </div>
                    <p class="wb-look-note">每个对话仍可在「装饰本页」单独设置顶栏背景，单独设置会覆盖这里。</p>
                </div>
                <div class="wb-look-group">
                    <div class="wb-look-row">
                        <span class="wb-look-label">角色状态栏</span>
                        <span class="wb-look-hint">默认关闭</span>
                    </div>
                    <div class="wb-look-status-opts">
                        <button type="button" class="wb-look-status-toggle" data-look="status-top" aria-pressed="false">顶部胶囊入口</button>
                        <button type="button" class="wb-look-status-toggle" data-look="status-tail" aria-pressed="false">尾部文字入口</button>
                    </div>
                    <p class="wb-look-note">AI 回复里带 &lt;wb-status&gt;{...}&lt;/wb-status&gt; 时更新状态。两个入口可单独开关，都关就完全隐藏；点状态主页里的＋可改当前角色的头像框、会员、卡片背景等装饰。</p>
                </div>
            </div>
            <input type="file" class="wb-look-font-file" accept=".ttf,.otf,.woff,.woff2">
        </section>
        <div class="wb-look-confirm" data-role="font-confirm" hidden>
            <div class="wb-look-confirm-mask" data-look="confirm-cancel"></div>
            <div class="wb-look-confirm-box">
                <p class="wb-look-confirm-text" data-role="font-confirm-text">删除这个字体？</p>
                <div class="wb-look-confirm-actions">
                    <button type="button" class="wb-look-confirm-cancel" data-look="confirm-cancel">取消</button>
                    <button type="button" class="wb-look-confirm-ok" data-look="confirm-ok">删除</button>
                </div>
            </div>
        </div>
        <div class="wb-look-confirm" data-role="font-rename" hidden>
            <div class="wb-look-confirm-mask" data-look="rename-cancel"></div>
            <div class="wb-look-confirm-box">
                <p class="wb-look-confirm-text">给这个字体改个名字</p>
                <input class="wb-look-rename-input" type="text" maxlength="12" placeholder="字体名字" autocomplete="off">
                <div class="wb-look-confirm-actions">
                    <button type="button" class="wb-look-confirm-cancel" data-look="rename-cancel">取消</button>
                    <button type="button" class="wb-look-confirm-ok" data-look="rename-ok">保存</button>
                </div>
            </div>
        </div>`;
    document.body.appendChild(box);
    box.addEventListener('click', event => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target) return;
        // 长按已经触发过改名，这次抬手产生的 click 要吞掉，别再顺手切字体
        if (longPressFired) {
            longPressFired = false;
            return;
        }
        const action = target.closest('[data-look]')?.dataset.look;
        if (action === 'close') { closeLook(); return; }
        if (action === 'confirm-cancel') { hideFontConfirm(); return; }
        if (action === 'confirm-ok') {
            const id = lookPendingDelete;
            hideFontConfirm();
            if (id) void removeCustomFont(id);
            return;
        }
        if (action === 'rename-cancel') { hideRenameFont(); return; }
        if (action === 'rename-ok') { commitRenameFont(); return; }
        if (action === 'font-del') {
            const id = target.closest('[data-font-del]')?.dataset.fontDel || '';
            if (id) askDeleteFont(id);
            return;
        }
        if (action === 'size') {
            const delta = Number(target.closest('[data-delta]')?.dataset.delta) || 0;
            setLook({ size: lookStore().size + delta });
            return;
        }
        if (action === 'feed') {
            const delta = Number(target.closest('[data-delta]')?.dataset.delta) || 0;
            setLook({ feedMax: lookStore().feedMax + delta });
            return;
        }
        if (action === 'font') {
            const font = target.closest('[data-font]')?.dataset.font || 'default';
            if (font === '__upload') {
                box.querySelector('.wb-look-font-file')?.click();
                return;
            }
            if (font.startsWith('custom:')) {
                useCustomFont(font.slice('custom:'.length));
                return;
            }
            setLook({ font });
            return;
        }
        if (action === 'global-font') {
            setLook({ globalFont: !lookStore().globalFont });
            return;
        }
        if (action === 'topic-color') {
            openColorPicker({
                title: '首页对话名颜色',
                value: lookStore().topicColor,
                onConfirm: hex => setLook({ topicColor: hex }),
            });
            return;
        }
        if (action === 'topic-reset') {
            setLook({ topicColor: DEFAULT_LOOK.topicColor });
            return;
        }
        if (action === 'topbg-upload') {
            void chooseLookTopbg();
            return;
        }
        if (action === 'topbg-del') {
            void removeLookTopbg();
            return;
        }
        if (action === 'status-top' || action === 'status-tail') {
            const field = action === 'status-top' ? 'statusTop' : 'statusTail';
            setLook({ [field]: !lookStore()[field] });
            return;
        }
    });
    box.querySelector('.wb-look-font-file')?.addEventListener('change', async event => {
        const input = event.target;
        const file = input?.files?.[0];
        if (!file) return;
        try {
            const look = lookStore();
            if (look.fonts.length >= LOOK_FONT_MAX) {
                toast(`最多保存 ${LOOK_FONT_MAX} 个字体，先删一个`);
                return;
            }
            const name = String(file.name || '').replace(/\.[^.]+$/, '').trim().slice(0, 12) || '自定义字体';
            const id = String(Date.now().toString(36));
            await idbFontPut(id, file);
            look.fonts.push({ id, name });
            look.fontId = id;
            look.font = 'custom';
            try { ctx().saveSettingsDebounced(); } catch { /* 忽略 */ }
            applyLook();
            renderLook();
            toast('字体已应用（只存在本机）');
        } catch (error) {
            console.warn('[WB] 保存字体失败', error);
            toast('保存字体失败');
        } finally {
            if (input) input.value = '';
        }
    });

    // 长按自定义字体 chip = 改名。手机上长按会先弹系统的选择/菜单，这里一并压掉。
    box.addEventListener('pointerdown', event => {
        longPressFired = false;
        const target = event.target instanceof Element ? event.target : null;
        if (!target || target.closest('[data-font-del]')) return;
        const chip = target.closest('[data-font-id]');
        const id = chip?.dataset.fontId || '';
        if (!id) return;
        longPressFrom = { x: event.clientX, y: event.clientY };
        clearTimeout(longPressTimer);
        longPressTimer = setTimeout(() => {
            longPressTimer = 0;
            longPressFired = true;
            askRenameFont(id);
        }, LONG_PRESS_MS);
    });
    const endPress = () => {
        clearTimeout(longPressTimer);
        longPressTimer = 0;
        longPressFrom = null;
    };
    box.addEventListener('pointerup', endPress);
    box.addEventListener('pointercancel', endPress);
    box.addEventListener('pointerleave', endPress);
    box.addEventListener('pointermove', event => {
        if (!longPressFrom || !longPressTimer) return;
        if (Math.abs(event.clientX - longPressFrom.x) > 10 || Math.abs(event.clientY - longPressFrom.y) > 10) endPress();
    });
    box.addEventListener('contextmenu', event => {
        const target = event.target instanceof Element ? event.target : null;
        if (target?.closest('[data-font-id]')) event.preventDefault();
    });
    box.querySelector('.wb-look-rename-input')?.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
            event.preventDefault();
            commitRenameFont();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            hideRenameFont();
        }
    });
}

function renderLook() {
    const box = document.getElementById('wb-look');
    if (!box) return;
    const look = lookStore();
    const size = box.querySelector('.wb-look-size');
    if (size && size.textContent !== String(look.size)) size.textContent = String(look.size);
    const feed = box.querySelector('.wb-look-feed');
    if (feed && feed.textContent !== String(look.feedMax)) feed.textContent = String(look.feedMax);
    const preview = box.querySelector('.wb-look-preview');
    if (preview) preview.style.fontSize = `${look.size}px`;

    const chips = [
        `<button class="wb-font-chip ${look.font === 'default' ? 'is-active' : ''}" data-look="font" data-font="default">默认</button>`,
        `<button class="wb-font-chip ${look.font === 'song' ? 'is-active' : ''}" data-look="font" data-font="song">宋体</button>`,
        ...look.fonts.map(font => {
            const active = look.font === 'custom' && look.fontId === font.id;
            return `<button class="wb-font-chip ${active ? 'is-active' : ''}" data-look="font" data-font="custom:${esc(font.id)}" data-font-id="${esc(font.id)}">`
                + `<span class="wb-font-name">${esc(font.name)}</span>`
                + `<span class="wb-font-x" data-look="font-del" data-font-del="${esc(font.id)}" role="button" aria-label="删除">✕</span>`
                + '</button>';
        }),
        look.fonts.length < LOOK_FONT_MAX
            ? '<button class="wb-font-chip is-add" data-look="font" data-font="__upload">＋ 上传</button>'
            : '',
    ].join('');
    const list = box.querySelector('.wb-look-fonts');
    if (list && list.innerHTML !== chips) list.innerHTML = chips;

    const globalBtn = box.querySelector('.wb-look-global');
    if (globalBtn) {
        const usable = look.font === 'song' || (look.font === 'custom' && look.fonts.some(item => item.id === look.fontId));
        const on = Boolean(look.globalFont && usable);
        globalBtn.classList.toggle('is-on', on);
        globalBtn.disabled = !usable;
        globalBtn.textContent = usable
            ? (on ? '已设为全局字体（点此取消）' : '把当前字体也设为酒馆全局字体')
            : '把当前字体也设为酒馆全局字体';
    }

    const topicSwatch = box.querySelector('.wb-look-topic-swatch');
    if (topicSwatch) topicSwatch.style.background = look.topicColor;
    const topicReset = box.querySelector('.wb-look-topic-reset');
    if (topicReset) {
        topicReset.disabled = look.topicColor.toLowerCase() === DEFAULT_LOOK.topicColor.toLowerCase();
    }

    const topbarPreview = box.querySelector('[data-role="look-topbar-preview"]');
    if (topbarPreview) {
        if (look.topbg) {
            if (topbarPreview.dataset.src !== look.topbg) {
                topbarPreview.dataset.src = look.topbg;
                topbarPreview.innerHTML = `<img src="${esc(look.topbg)}" alt="">`;
            }
        } else {
            delete topbarPreview.dataset.src;
            if (topbarPreview.textContent !== '默认白色') topbarPreview.textContent = '默认白色';
        }
    }
    const topbarUpload = box.querySelector('[data-look="topbg-upload"]');
    if (topbarUpload) topbarUpload.textContent = look.topbg ? '更换' : '上传';
    const topbarDel = box.querySelector('[data-look="topbg-del"]');
    if (topbarDel) topbarDel.hidden = !look.topbg;
    for (const [action, field] of [['status-top', 'statusTop'], ['status-tail', 'statusTail']]) {
        const toggle = box.querySelector(`[data-look="${action}"]`);
        if (!toggle) continue;
        const on = Boolean(look[field]);
        toggle.classList.toggle('is-active', on);
        toggle.setAttribute('aria-pressed', String(on));
    }
}

function openLook() {
    buildLook();
    renderLook();
    document.getElementById('wb-look')?.classList.add('is-open');
    document.body.classList.add('wb-look-open');
}

function closeLook() {
    hideFontConfirm();
    hideRenameFont();
    document.getElementById('wb-look')?.classList.remove('is-open');
    document.body.classList.remove('wb-look-open');
}

/** 当前对话的页面装饰：聊天背景 / 顶栏背景 / 讨论量 */
function chatPageStore() {
    const md = ctx().chatMetadata;
    if (!md) return null;
    if (!md.wb || typeof md.wb !== 'object') md.wb = {};
    if (!md.wb.page || typeof md.wb.page !== 'object') md.wb.page = {};
    const page = md.wb.page;
    if (typeof page.bg !== 'string') page.bg = '';
    if (typeof page.topbg !== 'string') page.topbg = '';
    if (!Number.isFinite(Number(page.reads))) page.reads = 0;
    if (!Number.isFinite(Number(page.discusses))) page.discusses = 0;
    return page;
}

function applyPageDeco() {
    const page = chatPageStore();
    // 顶栏背景：本页单独设的优先，否则用外观里的全局顶栏，都没有就是 CSS 默认白底
    const globalTopbg = lookStore().topbg || '';
    const topbg = (page && page.topbg) || globalTopbg;
    const setVar = (name, value) => {
        if (document.body.style.getPropertyValue(name) !== value) document.body.style.setProperty(name, value);
    };
    setVar('--wb-chat-bg', 'none');
    setVar('--wb-bar-bg', topbg ? `url("${topbg}")` : 'none');
    syncChatbar();
}

/** 全局顶栏背景存 extension_settings.wb.look.topbg；用确认式保存，失败回滚 */
async function setGlobalTopbg(url) {
    const look = lookStore();
    const prev = look.topbg || '';
    look.topbg = String(url || '');
    applyPageDeco();
    const saved = await saveSettingsConfirmed();
    if (!saved) {
        look.topbg = prev;
        applyPageDeco();
        if (url && String(url) !== prev) queueDeletedImages(String(url), { trusted: true });
    } else if (prev && prev !== String(url || '')) {
        queueDeletedImages(prev);
    }
    return saved;
}

async function chooseLookTopbg() {
    const file = await pickImageFile();
    if (!file) return;
    try {
        const url = await uploadImage(file);
        if (!url) return;
        const saved = await setGlobalTopbg(url);
        renderLook();
        toast(saved ? '已保存' : '保存失败');
    } catch (error) {
        console.warn('[WB] 上传全局顶栏背景失败', error);
        toast(uploadFailMessage(error));
    }
}

async function removeLookTopbg() {
    if (!lookStore().topbg) return;
    if (!(await confirmSheet('确定删除全局聊天顶栏背景？<br>删除后不可恢复。', '删除'))) return;
    const saved = await setGlobalTopbg('');
    renderLook();
    toast(saved ? '已保存' : '保存失败');
}

function openPageDecor() {
    const page = chatPageStore();
    if (!page) {
        toast('先打开一个对话');
        return;
    }
    document.getElementById('wb-decor')?.remove();
    const box = document.createElement('div');
    box.id = 'wb-decor';
    const slot = (key, label, src) => {
        return `<div class="wb-decor-slot">
            <button class="wb-decor-add" data-page-img="${key}">${src ? `<img src="${esc(src)}" alt="">` : '＋'}</button>
            <span class="wb-decor-slot-label">${label}</span>
            ${src ? `<button class="wb-decor-del" data-page-del="${key}">删除</button>` : ''}
        </div>`;
    };
    box.innerHTML = `
        <div class="wb-sheet-mask" data-pd="cancel"></div>
        <div class="wb-sheet-panel">
            <div class="wb-sheet-title">装饰本页</div>
            <div class="wb-decor-slots">${slot('topbg', '顶栏背景', page.topbg)}</div>
            <div class="wb-decor-nums">
                <label>讨论量<input data-page-num="discusses" type="number" min="0" inputmode="numeric" value="${page.discusses}"></label>
            </div>
            <div class="wb-decor-hint">顶栏背景只对本对话生效；全局顶栏在菜单页「外观」里设置。卡片背景已改成跟角色走（角色装饰 → 卡片背景）；讨论量留 0 = 用当前消息数</div>
            <div class="wb-decor-actions">
                <button class="wb-sheet-row is-cancel" data-pd="cancel">取消</button>
                <button class="wb-sheet-row" data-pd="save">保存</button>
            </div>
        </div>`;
    document.body.appendChild(box);

    let busy = false;
    box.addEventListener('click', async event => {
        const action = event.target.closest('[data-pd]')?.dataset.pd;
        if (busy) return;
        if (action === 'cancel') {
            box.remove();
            return;
        }
        if (action === 'save') {
            for (const input of box.querySelectorAll('[data-page-num]')) {
                const value = Math.max(0, Math.round(Number(input.value) || 0));
                page[input.dataset.pageNum] = value;
            }
            applyPageDeco();
            persistDeco();
            box.remove();
            toast('已保存');
            return;
        }

        const del = event.target.closest('[data-page-del]')?.dataset.pageDel;
        if (del) {
            busy = true;
            try {
                const oldUrl = page[del] || '';
                if (!oldUrl) return;
                if (!(await confirmSheet('确定删除这个对话的顶栏背景？<br>删除后不可恢复。', '删除'))) return;
                page[del] = '';
                applyPageDeco();
                persistDeco();
                box.remove();
                openPageDecor();
                queueDeletedImages(oldUrl, { scanChats: true });
            } finally {
                busy = false;
            }
            return;
        }

        const slotKey = event.target.closest('[data-page-img]')?.dataset.pageImg;
        if (slotKey) {
            busy = true;
            try {
                const file = await pickImageFile();
                if (!file) return;
                const oldUrl = page[slotKey] || '';
                const url = await uploadImage(file);
                if (url) {
                    page[slotKey] = url;
                    applyPageDeco();
                    persistDeco();
                    box.remove();
                    openPageDecor();
                    if (oldUrl && oldUrl !== url) queueDeletedImages(oldUrl, { scanChats: true });
                }
            } catch (error) {
                console.warn('[WB] 上传背景失败', error);
                toast(uploadFailMessage(error));
            } finally {
                busy = false;
            }
            return;
        }

    });
}

function syncChatbar() {
    const bar = document.getElementById(CHATBAR_ID);
    if (!bar) return;
    const c = ctx();
    const char = (c.characters ?? [])[c.characterId] ?? null;
    const group = (c.groups ?? []).find(g => g.id === c.groupId);
    // 顶栏显示的是「对话名」，不是角色名
    const title = c.chatId ? prettyName(c.chatId) : (group?.name || char?.name || '对话');
    const titleEl = bar.querySelector('.wb-chat-title');
    if (titleEl && titleEl.textContent !== title) titleEl.textContent = title;
    const count = Array.isArray(c.chat) ? c.chat.length : document.querySelectorAll('#chat .mes').length;
    syncInputbar(count);
}

/** 把每一楼装饰成微博卡：头像 + 名字 + 时间 + 三按钮 */
/** 装饰（认证/会员/卡片背景/头像框）改完：重画当前页 + 刷新聊天里已装饰楼层的头像/名字标 */
function refreshDecorViews() {
    const inChat = document.body.classList.contains('wb-chat');
    if (state.view === 'people' || state.view === 'chars' || state.view === 'menu' || state.view === 'profile') setView(state.view);
    // 聊天页里改装饰时 #wb-app 是藏着的，别白画一遍首页；关聊天时 preShowFeed 会重画
    else if (!inChat) renderFeed();
    refreshChatBadges();
    syncCardBgs(true);
    statusBar?.refresh();
}

/** 聊天页已经画好的消息：装饰改了以后只换头像 V 和名字旁的会员标，不重排消息 */
function refreshChatBadges() {
    if (!document.body.classList.contains('wb-chat')) return;
    const c = ctx();
    const charD = charDeco(c.characters?.[c.characterId]?.avatar || '');
    const meId = currentPersonaId();
    const meD = meId ? charDeco(meId) : { verify: '', level: 0, vipStyle: 'gold', frame: '' };
    const decoCache = new Map();
    const decoFor = avatar => {
        if (!avatar) return charD;
        if (!decoCache.has(avatar)) decoCache.set(avatar, charDeco(avatar));
        return decoCache.get(avatar);
    };
    for (const head of document.querySelectorAll('#chat .mes[data-wb] .wb-msg-head')) {
        const avatar = head.querySelector('.wb-avatar');
        if (!avatar) continue;
        const isUser = avatar.hasAttribute('data-profile-avatar');
        const d = isUser ? meD : decoFor(head.querySelector('.wb-name')?.getAttribute('data-char-decor') || '');
        avatar.querySelector('.wb-badge')?.remove();
        avatar.querySelector('.wb-avatar-frame')?.remove();
        avatar.classList.toggle('has-frame', Boolean(d.frame));
        if (d.frame) avatar.insertAdjacentHTML('beforeend', `<span class="wb-avatar-frame" style="background-image:url('${esc(d.frame)}')"></span>`);
        avatar.insertAdjacentHTML('beforeend', verifyBadge(isUser ? (d.verify || 'blue') : d.verify));
        const name = head.querySelector('.wb-name');
        // 金色名字跟列表用同一个类，聊天里也要跟着换
        name?.classList.toggle('wb-vip-name', Boolean(d.level));
        const old = name?.parentElement?.querySelector('.wb-vip');
        old?.remove();
        name?.insertAdjacentHTML('afterend', vipBadge(d.level, d.vipStyle));
    }
}

/** 给一张聊天楼层设卡片背景：值没变就不碰 DOM */
function applyCardBg(mes, bg) {
    const value = bg || '';
    if (mes.dataset.wbCardBg === value) return;
    mes.dataset.wbCardBg = value;
    if (value) {
        mes.classList.add('has-card-bg');
        mes.style.setProperty('--wb-card-bg', `url("${value}")`);
    } else {
        mes.classList.remove('has-card-bg');
        mes.style.removeProperty('--wb-card-bg');
    }
}

function decorateMessages() {
    if (!document.body.classList.contains('wb-chat')) return;
    const fresh = document.querySelectorAll('#chat .mes:not([data-wb])');
    if (!fresh.length) return;
    const c = ctx();
    const store = wbSettings();
    const tokenEnabled = Boolean(c.powerUserSettings?.message_token_count_enabled);
    const charAvatar = c.characters?.[c.characterId]?.avatar || '';
    // 用户楼的认证/会员取「当前 persona」的那份装饰；没设认证时给蓝V（本人默认）
    const meAvatar = currentPersonaId();
    const meDeco = meAvatar ? charDeco(meAvatar, store) : { verify: '', level: 0, vipStyle: 'gold' };
    const charDecoData = charAvatar ? charDeco(charAvatar, store) : { verify: '', level: 0, vipStyle: 'gold' };
    const otherDeco = new Map();
    const decoFor = avatar => {
        if (!avatar || avatar === charAvatar) return charDecoData;
        if (!otherDeco.has(avatar)) otherDeco.set(avatar, charDeco(avatar, store));
        return otherDeco.get(avatar);
    };
    for (const mes of fresh) {
        const block = mes.querySelector('.mes_block');
        if (!block) continue;
        mes.dataset.wb = '1';
        const reasoningDetails = mes.querySelector('.mes_reasoning_details');
        if (reasoningDetails) mes.classList.toggle('wb-reasoning-open', reasoningDetails.open);

        const name = mes.getAttribute('ch_name') || '';
        const isUser = mes.getAttribute('is_user') === 'true';
        const isSystem = mes.getAttribute('is_system') === 'true';
        const mesid = mes.getAttribute('mesid') || '';
        const time = mes.getAttribute('timestamp') || '';
        const avatarSrc = mes.querySelector('.mesAvatarWrapper img')?.getAttribute('src') || '';
        const message = c.chat?.[Number(mesid)];
        const swipes = Number(message?.swipes?.length) || 1;
        // is_system 有多种：酒馆系统消息（名字是 SillyTavern System）、评论（Note）、
        // 以及用户点「隐藏消息」后被标成 is_system 的普通楼层。
        // 隐藏的普通楼层仍要保留卡片和菜单，否则重新进对话后只剩一行居中灰字，连「显示消息」都没地方点。
        const isHiddenRegular = isHiddenChatMessage(mes);
        const isCompactSystem = isSystem && !isHiddenRegular;

        if (isCompactSystem) {
            mes.classList.add('wb-system');
            continue;
        }
        if (isHiddenRegular) mes.classList.add('wb-hidden');

        const deco = messageDeco(Number(mesid), c.chat) || { images: [], stats: {}, bg: '' };
        const senderAvatar = isUser ? meAvatar : messageSenderAvatar(mes, message, charAvatar);
        const msgDeco = isUser ? meDeco : decoFor(senderAvatar);
        // 卡片背景：单张自己的优先，没有就跟角色/用户装饰走（和 syncCardBgs 一致）
        applyCardBg(mes, deco.bg || msgDeco.cardBg || '');
        const stats = deco.stats || {};
        const decoRe = Number(stats.re) || 0;
        const msgVerify = isUser ? (msgDeco.verify || 'blue') : msgDeco.verify;
        const msgFrame = msgDeco.frame || '';

        // ST-Archive 的「改字」把入口挂在原生 .mesIDDisplay 上。原生节点被我们的皮肤隐藏了，
        // 但仍在 DOM 里；没有时补一个隐藏节点，供下面的自绘楼层号程序化点击转发。
        if (!mes.querySelector('.mesIDDisplay')) {
            const nativeFloor = document.createElement('span');
            nativeFloor.className = 'mesIDDisplay';
            nativeFloor.textContent = `#${mesid}`;
            nativeFloor.style.display = 'none';
            block.appendChild(nativeFloor);
        }

        const head = document.createElement('div');
        head.className = 'wb-msg-head';
        head.innerHTML = `
            <span class="wb-avatar${msgFrame ? ' has-frame' : ''}"${isUser ? ' data-profile-avatar="1"' : ''}>${avatarSrc ? `<img src="${esc(avatarSrc)}" alt="">` : ''}${msgFrame ? `<span class="wb-avatar-frame" style="background-image:url('${esc(msgFrame)}')"></span>` : ''}${verifyBadge(msgVerify)}</span>
            <div class="wb-card-main">
                <div class="wb-name-row">
                    <span class="wb-name ${isUser ? 'is-plain ' : ''}${msgDeco.level ? 'wb-vip-name' : ''}" ${isUser ? 'data-profile-decor="1"' : (senderAvatar ? `data-char-decor="${esc(senderAvatar)}" data-char-name="${esc(name)}"` : '')}>${esc(name)}</span>
                    ${vipBadge(msgDeco.level, msgDeco.vipStyle)}
                    <span class="wb-caret" data-card-decor="${mesid}" title="装饰卡片">${ICON.chevron}</span>
                </div>
                <div class="wb-meta-row">${isUser ? '' : '<span class="wb-hot" data-reasoning-toggle>热门</span>'}${isHiddenRegular ? '<span class="wb-hidden-tag">已隐藏</span>' : ''}<span class="wb-card-meta">${time} ${Number(mesid) > 0 ? `<button type="button" class="wb-floor-id" data-wb-floor="${mesid}" title="点击替换本楼文字">#${mesid}</button>` : `#${mesid}`}</span>${isUser ? '' : `<div class="wb-reasoning-tools">
                    <button data-wb-r="close" title="收起">${ICON.up}</button>
                    <button data-wb-r="copy" title="复制">${ICON.copy}</button>
                    <button data-wb-r="edit" title="编辑">${ICON.pen}</button>
                </div>`}</div>
            </div>`;
        block.insertBefore(head, block.firstChild);

        // 正文最下面那条蓝色「……全文 ›」：「……」= 上一版，「全文 ›」= 下一版（最后一楼 = 重 roll）
        if (!isUser) {
            const verLine = document.createElement('div');
            verLine.className = 'wb-verline';
            verLine.innerHTML = '<span class="wb-ver-prev" data-wbver="prev">……</span><span class="wb-ver-full" data-wbver="next">全文</span><span class="wb-ver-arrow" data-wbver="next">›</span>';
            const textNode = block.querySelector('.mes_text');
            if (textNode) textNode.insertAdjacentElement('afterend', verLine);
            else block.appendChild(verLine);
        }

        const gridHost = document.createElement('div');
        gridHost.className = 'wb-msg-media';
        gridHost.innerHTML = gridMarkup(deco.images);
        block.appendChild(gridHost);

        const like = tokenLikeOf(mes, c.chat?.[Number(mesid)], tokenEnabled);
        const foot = document.createElement('div');
        foot.className = 'wb-card-foot';
        foot.dataset.wbFoot = footSignature(decoRe, swipes, like);
        foot.innerHTML = chatFootHtml(decoRe, swipes, like);
        block.appendChild(foot);
    }
    // 只给本次新装饰的楼层补 token 数；不再每次新消息都扫全部楼层
    ensureTokenCounts(fresh);
}

/** 赞数：优先用酒馆存的 message.extra.token_count；没有就看楼层里的 .tokenCounterDisplay。
 *  两个都没有 = token 计数关着，不显示数字 */
function tokenLikeOf(mes, message, tokenEnabled = null) {
    const enabled = tokenEnabled === null
        ? Boolean(ctx().powerUserSettings?.message_token_count_enabled)
        : tokenEnabled;
    if (!enabled) return '';
    const stored = Number(message?.extra?.token_count) || 0;
    if (stored > 0) return String(stored);
    const tokenText = mes.querySelector('.tokenCounterDisplay')?.textContent?.trim() || '';
    return tokenText.endsWith('t') ? tokenText.slice(0, -1) : '';
}

/** 有些楼层是「token 计数没开时生成的」，extra.token_count 是空的 —— 用酒馆自己的分词器补算一次 */
const TOKEN_BATCH_SIZE = 4;
const tokenQueued = new WeakSet();
const tokenPriority = [];
const tokenQueue = [];
let tokenQueueHead = 0;
let tokenPumpRunning = false;

/** 只收本次新装饰的楼层；新来的优先，初始长对话从最新楼层往旧处理。
 *  分批放进空闲时间算，算完只刷新那一层底栏，不阻塞输入/滚动。 */
function ensureTokenCounts(freshNodes) {
    if (!ctx().powerUserSettings?.message_token_count_enabled) return;
    const fresh = freshNodes ? [...freshNodes] : [];
    for (let i = fresh.length - 1; i >= 0; i -= 1) {
        const mes = fresh[i];
        if (!(mes instanceof Element) || mes.classList.contains('wb-system') || tokenQueued.has(mes)) continue;
        const mesid = Number(mes.getAttribute('mesid'));
        const message = ctx().chat?.[mesid];
        if (!message || Number(message.extra?.token_count) > 0) continue;
        if (!String(message.mes || '').length) continue;
        tokenQueued.add(mes);
        if (tokenPumpRunning || tokenQueueHead < tokenQueue.length) tokenPriority.push(mes);
        else tokenQueue.push(mes);
    }
    if (tokenPriority.length || tokenQueueHead < tokenQueue.length) void pumpTokenCounts();
}

function clearTokenQueue() {
    for (const mes of tokenPriority) tokenQueued.delete(mes);
    for (let i = tokenQueueHead; i < tokenQueue.length; i += 1) tokenQueued.delete(tokenQueue[i]);
    tokenPriority.length = 0;
    tokenQueue.length = 0;
    tokenQueueHead = 0;
}

async function pumpTokenCounts() {
    if (tokenPumpRunning) return;
    tokenPumpRunning = true;
    try {
        while (tokenPriority.length || tokenQueueHead < tokenQueue.length) {
            if (!ctx().powerUserSettings?.message_token_count_enabled
                || !document.body.classList.contains('wb-chat')) {
                clearTokenQueue();
                break;
            }
            const batch = [];
            while (batch.length < TOKEN_BATCH_SIZE) {
                const mes = tokenPriority.length
                    ? tokenPriority.shift()
                    : (tokenQueueHead < tokenQueue.length ? tokenQueue[tokenQueueHead++] : null);
                if (!mes) break;
                tokenQueued.delete(mes);
                if (!mes.isConnected || mes.classList.contains('wb-system')) continue;
                const mesid = Number(mes.getAttribute('mesid'));
                const message = ctx().chat?.[mesid];
                if (!message || Number(message.extra?.token_count) > 0) continue;
                if (!String(message.mes || '').length) continue;
                batch.push({ mes, mesid });
            }
            if (tokenQueueHead >= tokenQueue.length) {
                tokenQueue.length = 0;
                tokenQueueHead = 0;
            }
            for (const { mes, mesid } of batch) {
                if (!mes.isConnected) continue;
                const message = ctx().chat?.[mesid];
                if (!message || Number(message.extra?.token_count) > 0) continue;
                const raw = String(message.mes || '');
                if (!raw) continue;
                try {
                    const count = await getTokenCountAsync(raw, 0);
                    if (count > 0) {
                        if (!message.extra || typeof message.extra !== 'object') message.extra = {};
                        message.extra.token_count = count;
                        const node = mes.querySelector('.tokenCounterDisplay');
                        if (node) node.textContent = `${count}t`;
                        syncFootCounts([mes]);
                    }
                } catch { /* 分词失败就不显示 */ }
            }
            await new Promise(resolve => {
                if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout: 200 });
                else setTimeout(resolve, 0);
            });
        }
    } finally {
        tokenPumpRunning = false;
        if (tokenPriority.length || tokenQueueHead < tokenQueue.length) void pumpTokenCounts();
    }
}

let cardBgKey = '';

/** 卡片背景：单张楼层自己的 bg 优先，其次跟角色走（角色/用户装饰里的 cardBg）
 *  不再用「装饰本页」的图片（2026-12-15 用户决定砍掉页面级）。
 *  每次聊天更新都全量扫楼层太浪费，角色/用户背景没变时直接跳过，装饰改了才强制重扫。 */
function syncCardBgs(force = false) {
    const c = ctx();
    const store = wbSettings();
    const charAvatar = c.characters?.[c.characterId]?.avatar || '';
    const personaId = currentPersonaId();
    const charBg = charAvatar ? (charDeco(charAvatar, store).cardBg || '') : '';
    const meBg = personaId ? (charDeco(personaId, store).cardBg || '') : '';
    const key = `${charAvatar}\n${charBg}\n${personaId}\n${meBg}`;
    if (!force && key === cardBgKey) return;
    cardBgKey = key;
    const bgCache = new Map([[charAvatar, charBg]]);
    const bgFor = avatar => {
        if (!avatar) return charBg;
        if (!bgCache.has(avatar)) bgCache.set(avatar, charDeco(avatar, store).cardBg || '');
        return bgCache.get(avatar);
    };
    for (const mes of document.querySelectorAll('#chat .mes[data-wb]')) {
        const mesid = Number(mes.getAttribute('mesid'));
        const isUser = mes.getAttribute('is_user') === 'true';
        const message = c.chat?.[mesid];
        const senderAvatar = isUser ? '' : messageSenderAvatar(mes, message, charAvatar);
        const own = messageDeco(mesid, c.chat)?.bg || '';
        applyCardBg(mes, own || (isUser ? meBg : bgFor(senderAvatar)));
    }
}

/** 底部三个数字会变（新版本 / token 数 / 转发数）：只重画那一行，不动整张卡 */
function syncFootCounts(mesNodes = null) {
    const c = ctx();
    const tokenEnabled = Boolean(c.powerUserSettings?.message_token_count_enabled);
    const nodes = mesNodes ?? document.querySelectorAll('#chat .mes[data-wb]');
    for (const mes of nodes) {
        const foot = mes.querySelector('.wb-card-foot');
        if (!foot) continue;
        const mesid = Number(mes.getAttribute('mesid'));
        const message = c.chat?.[mesid];
        const total = Array.isArray(message?.swipes) ? message.swipes.length : 1;
        const deco = messageDeco(mesid, c.chat) || { stats: {} };
        const re = Number(deco.stats?.re) || 0;
        const like = tokenLikeOf(mes, message, tokenEnabled);
        const signature = footSignature(re, total, like);
        if (foot.dataset.wbFoot === signature) continue;
        foot.dataset.wbFoot = signature;
        foot.innerHTML = chatFootHtml(re, total, like);
    }
}

/** 编辑态只跟着原生编辑框自身走：不管入口是赞/菜单/三击/插件直接点 .mes_edit，
 *  只要 #curEditTextarea 出现就给所在楼层加 wb-editing；不搬按钮排。
 *  键盘弹出时只把编辑框带回可见区（下面 scheduleEditReveal）。 */
let editSyncRaf = 0;
let editWatchMes = null;
let editWatchNode = null;
let editWatchObserver = null;
let editOpenDeadline = 0;
let editAutoFocusMes = null;
let editFocusDeadline = 0;
let editRenderedMes = null;

function disconnectEditWatch() {
    editWatchObserver?.disconnect();
    editWatchObserver = null;
    editWatchMes = null;
    editWatchNode = null;
    editOpenDeadline = 0;
}

/** 只盯 .mes_text 的直接子节点（编辑框进出都在这一层）；拿不到 .mes_text 才退回整条消息。
 *  不再用 subtree 盯整条消息，避免插件按钮/图片/计时器每次改 DOM 都把编辑态同步跑一遍。 */
function observeEditSubtree(mes) {
    const textBox = mes.querySelector('.mes_text');
    const node = textBox || mes;
    if (editWatchMes === mes && editWatchNode === node) return;
    editWatchObserver?.disconnect();
    editWatchMes = mes;
    editWatchNode = node;
    editWatchObserver = new MutationObserver(scheduleEditModeSync);
    editWatchObserver.observe(node, { childList: true, subtree: !textBox });
}

function scheduleEditModeSync() {
    if (editSyncRaf) return;
    editSyncRaf = requestAnimationFrame(() => {
        editSyncRaf = 0;
        syncEditMode();
    });
}

function clearEditReveal() {
    if (editRevealTimer) clearTimeout(editRevealTimer);
    editRevealTimer = 0;
    if (editRevealQuickTimer) clearTimeout(editRevealQuickTimer);
    editRevealQuickTimer = 0;
}

/** 键盘开合会触发多次 visualViewport resize。分两段：
 *  先 70ms 做一次快速最小校正，避免用户干等；最后一次高度变化后 200ms
 *  （柏宝箱的 0/50/160ms 回滚都跑完）再补最终位置。连续 resize 不会把快速校正也一直往后推。 */
function scheduleEditReveal() {
    if (!document.getElementById('chat')?.classList.contains('wb-editing-floor')) return;
    if (!editRevealQuickTimer) {
        editRevealQuickTimer = setTimeout(() => {
            editRevealQuickTimer = 0;
            revealEditFloor();
        }, 70);
    }
    if (editRevealTimer) clearTimeout(editRevealTimer);
    editRevealTimer = setTimeout(() => {
        editRevealTimer = 0;
        revealEditFloor();
    }, 200);
}

/** 只用于「用户明确点了编辑」后的首次聚焦：柏宝箱会 patch HTMLElement.prototype.focus
 *  拦掉自动聚焦（但保留原始 focus）。三击时指针落在 .mes_text 上，不算点 textarea；
 *  不绕过这一下，编辑框会一直失焦，等用户第二次点才有光标。这里只调用它保留的原始实现，
 *  不改柏宝箱，也不在普通自动 focus 场景绕过。 */
function focusEditEditorNow(editor) {
    if (!(editor instanceof HTMLTextAreaElement)) return false;
    const patched = HTMLElement.prototype.focus;
    const nativeFocus = typeof patched?.__baiBaiToolkitOriginalFocus === 'function'
        ? patched.__baiBaiToolkitOriginalFocus
        : patched;
    try {
        nativeFocus.call(editor, { preventScroll: true });
    } catch {
        try { nativeFocus.call(editor); } catch { return false; }
    }
    return document.activeElement === editor;
}

function revealEditFloor() {
    const chat = document.getElementById('chat');
    const editor = document.getElementById('curEditTextarea');
    if (!chat || !editor || !chat.contains(editor) || document.activeElement !== editor) return;
    const chatRect = chat.getBoundingClientRect();
    const barBottom = document.getElementById('wb-chatbar')?.getBoundingClientRect().bottom || 0;
    const availTop = Math.max(chatRect.top, barBottom) + 12;
    // 底部评论区/展开表单仍然保留，编辑框只能露在它们上方
    const inputBar = document.getElementById('wb-inputbar');
    const sendForm = document.getElementById('send_form');
    const barRect = inputBar && getComputedStyle(inputBar).display !== 'none' ? inputBar.getBoundingClientRect() : null;
    const formRect = sendForm && document.body.classList.contains('wb-composer-open') && getComputedStyle(sendForm).display !== 'none'
        ? sendForm.getBoundingClientRect() : null;
    const composerTop = Math.max(barRect?.height ? barRect.top : 0, formRect?.height ? formRect.top : 0);
    const availBottom = Math.min(chatRect.bottom, composerTop || chatRect.bottom) - 12;
    if (availBottom <= availTop) return;
    const r = editor.getBoundingClientRect();
    if (r.top >= availTop && r.bottom <= availBottom) return;
    let delta = 0;
    if (r.height <= availBottom - availTop) {
        if (r.bottom > availBottom) delta = r.bottom - availBottom;
        else if (r.top < availTop) delta = r.top - availTop;
    } else {
        delta = r.top - availTop;
    }
    if (Math.abs(delta) < 1) return;
    // 编辑前面的楼层只允许向上找回落在上方的内容，不再为了把编辑框塞到键盘上面而向下滚：
    // 那会让正文在键盘展开时自己往下滑。末楼仍保留向下让位，方便继续编辑最后一条。
    let lastMes = chat.lastElementChild;
    while (lastMes && (!lastMes.matches?.('.mes') || lastMes.classList.contains('wb-system'))) {
        lastMes = lastMes.previousElementSibling;
    }
    const isLastEdit = lastMes === editor.closest('.mes');
    if (delta > 0 && !isLastEdit) return;
    // 柏宝箱把 #chat.scrollTop 的 setter 在编辑期间拦掉了；scrollBy 改原生滚动位置，不走那个 setter。
    chat.scrollBy({ top: delta, left: 0, behavior: 'auto' });
}

/** 在原生 .mes_edit 点击前先盯住这个楼层；ST 的点击处理完成后编辑框出现，MutationObserver 再同步类。
 *  同时提前给 #chat 开启 wb-editing-floor（CSS 关闭滚动锚定），
 *  这样楼层变高时浏览器不会先把聊天滚走，等柏宝箱的滚动守卫来抓时也已经拿到正确位置。 */
function watchEditTarget(mes) {
    if (!(mes instanceof Element)) return;
    const chat = document.getElementById('chat');
    editAutoFocusMes = mes;
    editFocusDeadline = Date.now() + 1500;
    chat?.classList.add('wb-editing-floor');
    observeEditSubtree(mes);
    editOpenDeadline = Date.now() + 1500;
    scheduleEditModeSync();
    // 三击/点击都发生在同一个用户手势里：事件收尾的微任务就能看到 ST 插入的编辑框，
    // 立刻补上类并聚焦，不必多等一帧 rAF。
    queueMicrotask(() => {
        if (editWatchMes === mes || document.querySelector('#chat #curEditTextarea')?.closest('.mes') === mes) syncEditMode();
    });
    // 若这次点击最终没有打开编辑框（比如正在删除模式/没有权限），到点后把空 watcher 收掉
    setTimeout(scheduleEditModeSync, 1600);
}

function syncEditMode() {
    const editor = document.querySelector('#chat #curEditTextarea');
    const editMes = editor?.closest('.mes') || null;
    const chat = document.getElementById('chat');
    chat?.classList.toggle('wb-editing-floor', Boolean(editMes));
    if (!editMes) clearEditReveal();
    // 只记住/摘掉当前这一楼，长对话里不再为了同步一个类名 querySelectorAll 全部楼层
    if (editRenderedMes && editRenderedMes !== editMes) editRenderedMes.classList.remove('wb-editing');
    editRenderedMes = editMes;
    if (!editMes) {
        // 点完 .mes_edit 后 ST 可能还要等上一楼提交完才插编辑框；先保留 watcher，别提前清掉
        if (editOpenDeadline && Date.now() < editOpenDeadline && editWatchMes?.isConnected) return;
        editAutoFocusMes = null;
        editFocusDeadline = 0;
        disconnectEditWatch();
        return;
    }
    // 正在从一个已编辑楼层切到另一个：保留新目标的 watcher，等新编辑框真正出现
    if (editWatchMes && editWatchMes !== editMes && editOpenDeadline && Date.now() < editOpenDeadline) return;
    editOpenDeadline = 0;
    observeEditSubtree(editMes);
    if (!editMes.classList.contains('wb-editing')) editMes.classList.add('wb-editing');
    // 滚动锚定已经由 #chat.wb-editing-floor 的 overflow-anchor:none 在改 DOM 前关闭。
    // 不要在这里再读/写 chat.scrollTop：那会强迫刚插入编辑框的大 DOM 立刻同步布局，
    // 正是长对话打开编辑框时首帧额外卡顿的主要来源。点击前快照只留作诊断，不参与热路径。
    // 用户明确触发的编辑：立即把光标放进编辑框（保持 ST/柏宝箱刚设好的点击位置，不重置到文末）
    if (editAutoFocusMes === editMes) {
        const editor = editMes.querySelector('#curEditTextarea');
        if (!editor || document.activeElement === editor) {
            editAutoFocusMes = null;
            editFocusDeadline = 0;
        } else if (focusEditEditorNow(editor)) {
            editAutoFocusMes = null;
            editFocusDeadline = 0;
        } else if (Date.now() < editFocusDeadline) {
            // 首帧属性还没稳定等极端情况只补下一帧，设计上不占用户手势之后的可见延迟
            scheduleEditModeSync();
        } else {
            editAutoFocusMes = null;
            editFocusDeadline = 0;
        }
    }
}

/** 进入原生编辑：只负责点那颗铅笔；按钮排继续留在原生 .ch_name 里由 CSS 放到编辑框上方 */
function editMessage(mes) {
    const edit = mes?.querySelector('.mes_edit');
    if (!edit) {
        toast('这条消息不能编辑');
        return;
    }
    watchEditTarget(mes);
    edit.click();
}

// ---------------------------------------------------------------- 图片大图预览

const viewer = { images: [], index: 0, node: null };

function ensureViewer() {
    if (viewer.node) return viewer.node;
    const node = document.createElement('div');
    node.id = 'wb-viewer';
    node.innerHTML = `
        <div class="wb-viewer-top">
            <span class="wb-viewer-count"></span>
            <button class="wb-viewer-close" data-viewer="close" aria-label="关闭">✕</button>
        </div>
        <div class="wb-viewer-stage"><img class="wb-viewer-img" alt=""></div>
        <button class="wb-viewer-nav is-prev" data-viewer="prev" aria-label="上一张">‹</button>
        <button class="wb-viewer-nav is-next" data-viewer="next" aria-label="下一张">›</button>`;
    document.body.appendChild(node);
    viewer.node = node;

    const stage = node.querySelector('.wb-viewer-stage');
    node.addEventListener('click', event => {
        const action = event.target.closest('[data-viewer]')?.dataset.viewer;
        if (!action) return;
        if (action === 'close') closeViewer();
        if (action === 'prev') stepViewer(-1);
        if (action === 'next') stepViewer(1);
    });
    // 点图关闭（点空白）/ 左右滑切换
    let start = null;
    stage.addEventListener('pointerdown', event => {
        start = { x: event.clientX, y: event.clientY, moved: false };
        stage.setPointerCapture?.(event.pointerId);
    });
    stage.addEventListener('pointermove', event => {
        if (!start) return;
        if (Math.abs(event.clientX - start.x) > 8) start.moved = true;
    });
    stage.addEventListener('pointerup', event => {
        if (!start) return;
        const dx = event.clientX - start.x;
        const moved = start.moved;
        start = null;
        if (Math.abs(dx) > 50) {
            stepViewer(dx < 0 ? 1 : -1);
            return;
        }
        if (!moved) closeViewer();
    });
    stage.addEventListener('pointercancel', () => { start = null; });
    return node;
}

function renderViewer() {
    const node = viewer.node;
    if (!node) return;
    const total = viewer.images.length;
    node.querySelector('.wb-viewer-img').src = viewer.images[viewer.index] || '';
    node.querySelector('.wb-viewer-count').textContent = total > 1 ? `${viewer.index + 1} / ${total}` : '';
    node.classList.toggle('is-single', total <= 1);
}

function stepViewer(delta) {
    if (viewer.images.length <= 1) return;
    viewer.index = (viewer.index + delta + viewer.images.length) % viewer.images.length;
    renderViewer();
}

function openViewer(images, index = 0) {
    const list = (images || []).filter(Boolean);
    if (!list.length) return;
    viewer.images = list;
    viewer.index = Math.max(0, Math.min(list.length - 1, index));
    ensureViewer();
    renderViewer();
    viewer.node.classList.add('is-open');
}

function closeViewer() {
    viewer.node?.classList.remove('is-open');
    if (viewer.node) viewer.node.querySelector('.wb-viewer-img').src = '';
}

/** 点九宫格里的任意一张 → 用这个网格里所有图开预览 */
function openViewerFromImg(img) {
    const grid = img.closest('.wb-grid');
    if (!grid) return false;
    const imgs = [...grid.querySelectorAll('img')].filter(node => node.getAttribute('src'));
    const index = imgs.indexOf(img);
    openViewer(imgs.map(node => node.getAttribute('src')), Math.max(0, index));
    return true;
}

// ---------------------------------------------------------------- 转发 = 消息菜单（照 srBook）

const MSG_ACTIONS = [
    ['复制', 'fa-copy', '.mes_copy'],
    ['编辑', 'fa-pencil', '.mes_edit'],
    ['翻译', 'fa-language', '.mes_translate'],
    ['朗读', 'fa-bullhorn', '.mes_narrate'],
    ['生成图片', 'fa-paintbrush', '.sd_message_gen'],
    ['嵌入附件', 'fa-paperclip', '.mes_embed'],
    ['创建检查点', 'fa-flag-checkered', '.mes_create_bookmark'],
    ['打开检查点', 'fa-bookmark', '.mes_bookmark'],
    ['创建分支', 'fa-code-branch', '.mes_create_branch'],
    ['隐藏消息', 'fa-eye', '.mes_hide'],
    ['显示消息', 'fa-eye-slash', '.mes_unhide'],
];

/** 原生消息按钮类名：转发菜单已经手动收过它们，扫描扩展按钮时要排除 */
const NATIVE_MES_ACTION_CLASSES = new Set([
    'extraMesButtons', 'extraMesButtonsHint', 'mes_translate', 'sd_message_gen', 'mes_narrate',
    'mes_prompt', 'mes_hide', 'mes_unhide', 'mes_media_gallery', 'mes_media_list', 'mes_embed',
    'mes_swipe_picker', 'mes_create_bookmark', 'mes_create_branch', 'mes_copy', 'mes_bookmark', 'mes_edit',
]);

/** 扩展塞进原生 .mes_buttons 的其它消息动作（比如楼层收藏插件）也收进转发菜单 */
function customMessageActions(mes) {
    const root = mes.querySelector('.mes_buttons');
    if (!root) return [];
    const candidates = [...root.querySelectorAll('*')].filter(el => {
        if (!(el.matches('button, [role="button"], .mes_button, .mes-bookmark-btn, [title], [aria-label]'))) return false;
        if ([...NATIVE_MES_ACTION_CLASSES].some(name => el.classList.contains(name))) return false;
        if (el.hidden || getComputedStyle(el).display === 'none') return false;
        return true;
    });
    // 只取最内层的可点元素，避免包着一颗图标的容器和图标同时进菜单
    return candidates.filter(el => !candidates.some(other => other !== el && el.contains(other)));
}

function customMessageActionLabel(el) {
    if (el.classList.contains('mes-bookmark-btn')) {
        return el.classList.contains('saved') ? '取消收藏本楼' : '收藏本楼';
    }
    const raw = (el.getAttribute('title') || el.getAttribute('aria-label') || el.textContent || '').trim();
    return raw.replace(/\s+/g, ' ').slice(0, 24) || '自定义操作';
}

function customMessageActionIcon(el) {
    if (el.classList.contains('mes-bookmark-btn')) {
        return el.classList.contains('saved') ? 'fa-solid fa-bookmark' : 'fa-regular fa-bookmark';
    }
    const iconEl = el.matches('[class*="fa-"]') ? el : el.querySelector('[class*="fa-"]');
    const classes = iconEl ? [...iconEl.classList].filter(name => name.startsWith('fa-')) : [];
    return classes.length ? classes.join(' ') : 'fa-solid fa-puzzle-piece';
}

/** 复制文本：局域网 http 不是安全上下文，clipboard 常不可用，留 execCommand 兜底 */
async function copyText(text) {
    const value = String(text || '');
    if (!value) return false;
    try {
        if (navigator.clipboard?.writeText && window.isSecureContext) {
            await navigator.clipboard.writeText(value);
            return true;
        }
    } catch { /* 落到兜底 */ }
    try {
        const area = document.createElement('textarea');
        area.value = value;
        area.setAttribute('readonly', '');
        area.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
        document.body.appendChild(area);
        area.select();
        area.setSelectionRange(0, value.length);
        const ok = document.execCommand('copy');
        area.remove();
        return ok;
    } catch {
        return false;
    }
}

let messageMenuOpen = false;

function closeMessageMenus() {
    if (!messageMenuOpen) return;
    messageMenuOpen = false;
    document.querySelectorAll('#chat .wb-msg-menu').forEach(node => node.remove());
}

/** 仅转发给 ST-Archive 的「改字」：它的入口是每楼的隐藏 .mesIDDisplay。 */
function archiveFloorReplaceEnabled() {
    const settings = ctx().extensionSettings?.['ST-Archive'];
    // ST-Archive 缺字段时默认开启；显式关掉才隐藏菜单项。
    return Boolean(settings) && settings.floorReplaceEnabled !== false;
}

function openArchiveFloorReplace(mes) {
    const nativeFloor = mes?.querySelector('.mesIDDisplay');
    if (!nativeFloor) {
        toast('找不到 ST-Archive 的楼层入口，请刷新重试');
        return false;
    }
    nativeFloor.click();
    return true;
}

/** 转发：把原生那些消息按钮做成一列带图标+文字的浮层，样式照 srBook */
function openMessageMenu(mes, trigger = null) {
    const existed = mes.querySelector('.wb-msg-menu');
    document.querySelectorAll('#chat .wb-msg-menu').forEach(node => {
        if (node !== existed) node.remove();
    });
    if (existed) {
        existed.remove();
        messageMenuOpen = false;
        return;
    }

    const menu = document.createElement('div');
    menu.className = 'wb-msg-menu';
    let count = 0;
    for (const [label, icon, selector] of MSG_ACTIONS) {
        const target = mes.querySelector(selector);
        if (!target) continue;
        if (getComputedStyle(target).display === 'none') continue;
        count += 1;
        const row = document.createElement('button');
        row.className = 'wb-mm-item';
        row.innerHTML = `<i class="fa-solid ${icon}"></i><span>${esc(label)}</span>`;
        row.addEventListener('click', event => {
            event.stopPropagation();
            closeMessageMenus();
            if (label === '编辑') {
                editMessage(mes);
                return;
            }
            if (label === '复制') {
                void copyText(mes.querySelector('.mes_text')?.innerText || '').then(ok => {
                    if (ok) toast('已复制');
                });
                return;
            }
            target.click();
            if (label === '隐藏消息' || label === '显示消息') syncHiddenMarker(mes);
        });
        menu.appendChild(row);
    }

    // ST-Archive 的「改字」只挂在隐藏楼层号上，没有原生按钮可扫。单独给它一个明确入口；
    // 首楼仍按档案馆的限制不显示，避免点了没反应。
    const messageId = Number(mes.getAttribute('mesid'));
    if (Number.isFinite(messageId) && messageId > 0 && archiveFloorReplaceEnabled() && mes.querySelector('.mesIDDisplay')) {
        const row = document.createElement('button');
        row.className = 'wb-mm-item';
        row.dataset.wbArchiveFloor = '1';
        row.innerHTML = '<i class="fa-solid fa-pen-to-square"></i><span>替换本层文字</span>';
        row.addEventListener('click', event => {
            event.stopPropagation();
            closeMessageMenus();
            openArchiveFloorReplace(mes);
        });
        menu.appendChild(row);
        count += 1;
    }

    // 扩展注入到原生 .mes_buttons 的其它消息动作（比如 ST-Archive 的楼层书签）统一收进菜单
    for (const actionEl of customMessageActions(mes)) {
        const label = customMessageActionLabel(actionEl);
        const icon = customMessageActionIcon(actionEl);
        const row = document.createElement('button');
        row.className = 'wb-mm-item';
        row.innerHTML = `<i class="${esc(icon)}"></i><span>${esc(label)}</span>`;
        row.addEventListener('click', event => {
            event.stopPropagation();
            closeMessageMenus();
            actionEl.click();
        });
        menu.appendChild(row);
        count += 1;
    }

    // 提示词拆分：原生入口是 .mes_prompt，模板里默认 inline none，有存档才打开
    const promptNode = mes.querySelector('.mes_prompt');
    if (promptNode && promptNode.style.display !== 'none') {
        const row = document.createElement('button');
        row.className = 'wb-mm-item';
        row.innerHTML = '<i class="fa-solid fa-square-poll-horizontal"></i><span>提示词拆分</span>';
        row.addEventListener('click', event => {
            event.stopPropagation();
            closeMessageMenus();
            promptNode.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true }));
        });
        menu.appendChild(row);
        count += 1;
    }

    if (!count) {
        messageMenuOpen = false;
        return;
    }
    mes.appendChild(menu);
    messageMenuOpen = true;
    // fixed 定位 + 手动夹到视口里：贴着卡片底部弹，下面放不下就往上挪
    const anchor = mes.querySelector('.wb-card-foot')?.getBoundingClientRect() || mes.getBoundingClientRect();
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    // 横向对齐被点的「转发」按钮，而不是贴着卡片右边缘
    const triggerRect = trigger?.getBoundingClientRect?.();
    const center = triggerRect && triggerRect.width ? triggerRect.left + triggerRect.width / 2 : anchor.right;
    const left = Math.min(window.innerWidth - width - 10, Math.max(10, center - width / 2));
    const bottomLimit = window.innerHeight - 64;
    let top = anchor.top - height - 10;
    if (top < 60) top = Math.min(bottomLimit - height, anchor.top + 20);
    menu.style.left = `${left}px`;
    menu.style.top = `${Math.max(60, top)}px`;
}

// ---------------------------------------------------------------- 版本（原地左右翻）

// 连点版本时，前一次切换的「回位/兜底」定时器必须作废；锚定恢复用独立定时器
let versionScrollToken = 0;
let versionAnchorTimer = 0;

/** 切到指定版本：老楼层 ST 不让 swipe，自己改 swipe_id + mes 再重画 */
function switchVersion(mesid, index) {
    const c = ctx();
    const message = c.chat?.[mesid];
    if (!message || !Array.isArray(message.swipes)) return;
    const total = message.swipes.length;
    const next = Math.max(0, Math.min(total - 1, Number(index)));
    if (!Number.isFinite(next) || next === Number(message.swipe_id ?? 0)) return;
    const token = ++versionScrollToken;
    const chatEl = document.getElementById('chat');
    const scrollBefore = chatEl?.scrollTop ?? 0;
    // 切之前记下「……全文 ›」那一行的屏幕位置：切完要让它留在原地，不能跟着长文本跑丢
    const lineBefore = document.querySelector(`#chat .mes[mesid="${mesid}"] .wb-verline`);
    const lineTopBefore = lineBefore ? lineBefore.getBoundingClientRect().top : null;
    // 换版本会改这一楼的高度，先关滚动锚定（1.2s 后统一恢复；连点不会把 none 留死）
    if (chatEl) {
        chatEl.style.overflowAnchor = 'none';
        clearTimeout(versionAnchorTimer);
        versionAnchorTimer = setTimeout(() => {
            versionAnchorTimer = 0;
            if (chatEl) chatEl.style.overflowAnchor = '';
        }, 1200);
    }
    // 先把当前显示的内容写回 swipes，手动编辑过的不会丢
    message.swipes[Number(message.swipe_id ?? 0)] = message.mes;
    message.swipe_id = next;
    message.mes = message.swipes[next];
    try {
        updateMessageBlock(mesid, message);
    } catch (error) {
        console.warn('[WB] 重画楼层失败', error);
    }
    // 原生那排隐藏的版本号不会自己刷新，手动补一下（不然后面再按会算错方向）
    const node = document.querySelector(`#chat .mes[mesid="${mesid}"]`);
    if (node) {
        node.setAttribute('swipeid', String(next));
        const counter = node.querySelector('.swipes-counter');
        if (counter) counter.textContent = `${next + 1}/${total}`;
        // updateMessageBlock 会冲掉我们的装饰，补回来
        decorateMessages();
    }
    const restoreVersionScroll = () => {
        if (token !== versionScrollToken || !chatEl) return;
        const max = Math.max(0, chatEl.scrollHeight - chatEl.clientHeight);
        const lineNow = document.querySelector(`#chat .mes[mesid="${mesid}"] .wb-verline`);
        if (lineNow && lineTopBefore !== null) {
            // 让「……全文 ›」回到切换前的屏幕位置
            const delta = lineNow.getBoundingClientRect().top - lineTopBefore;
            chatEl.scrollTop = Math.max(0, Math.min(max, chatEl.scrollTop + delta));
            return;
        }
        chatEl.scrollTop = Math.min(scrollBefore, max);
    };
    // 兜底：布局稳定后那一行不在视口里就滚回中间
    const ensureVersionLineVisible = () => {
        if (token !== versionScrollToken || !chatEl) return;
        const line = document.querySelector(`#chat .mes[mesid="${mesid}"] .wb-verline`);
        if (!line) return;
        const chatRect = chatEl.getBoundingClientRect();
        const rect = line.getBoundingClientRect();
        if (rect.top >= chatRect.top + 4 && rect.bottom <= chatRect.bottom - 4) return;
        const max = Math.max(0, chatEl.scrollHeight - chatEl.clientHeight);
        const offset = rect.top - chatRect.top + chatEl.scrollTop;
        chatEl.scrollTop = Math.max(0, Math.min(max, offset - (chatEl.clientHeight - rect.height) / 2));
    };
    restoreVersionScroll();
    ensureVersionLineVisible();
    requestAnimationFrame(() => {
        restoreVersionScroll();
        ensureVersionLineVisible();
        setTimeout(() => { restoreVersionScroll(); ensureVersionLineVisible(); }, 240);
        setTimeout(ensureVersionLineVisible, 600);
    });
    try { saveChatConditional(); } catch { /* 忽略 */ }
    // 版本数变了，底部的评论数要跟着改
    const changedMes = document.querySelector(`#chat .mes[mesid="${mesid}"]`);
    if (changedMes) syncFootCounts([changedMes]);
}

/** 左右翻：优先用原生 swipe 按钮（只对最后一楼有效），老楼层自己切 */
function stepVersion(mes, dir) {
    const mesid = Number(mes?.getAttribute('mesid'));
    const message = ctx().chat?.[mesid];
    if (!message || !Number.isFinite(mesid)) return;
    const total = Array.isArray(message.swipes) ? message.swipes.length : 1;
    const current = Number(message.swipe_id ?? 0);
    const isLast = mesid === (ctx().chat?.length ?? 0) - 1;

    if (dir === 'next' && current >= total - 1) {
        if (!isLast) {
            toast('已经是最后一版了');
            return;
        }
        // 最后一楼再往右 = 生成新版本（重 roll）
        mes.querySelector('.swipe_right')?.click();
        // 生成要等模型回来，稍后再同步一次数字
        const syncLastFoot = () => {
            const last = document.querySelector('#chat .mes:last-child');
            if (last) syncFootCounts([last]);
        };
        setTimeout(syncLastFoot, 1200);
        setTimeout(syncLastFoot, 3000);
        return;
    }
    if (dir === 'prev' && current <= 0) {
        toast('已经是第一版了');
        return;
    }
    const target = dir === 'next' ? current + 1 : current - 1;
    switchVersion(mesid, target);
}

let chatMenuDocBound = false;

function bindChatActions() {
    const chat = document.getElementById('chat');
    if (!chat || chat.dataset.wbAct) return;
    chat.dataset.wbAct = '1';
    chat.addEventListener('click', event => {
        // 九宫格图片：点开大图预览
        const gridImg = event.target.closest('.wb-grid img');
        if (gridImg && openViewerFromImg(gridImg)) return;
        // 「热门」：只做酒馆原生 details 的开关；内容/操作按钮/流式刷新仍是 ST 原生的
        const reasoningToggle = event.target.closest('[data-reasoning-toggle]');
        if (reasoningToggle) {
            event.stopPropagation();
            const rDetails = reasoningToggle.closest('.mes')?.querySelector('.mes_reasoning_details');
            if (rDetails) rDetails.open = !rDetails.open;
            return;
        }
        // 自绘的收起/复制/编辑：只在原生 details 的展开状态和内容上操作
        const reasoningAction = event.target.closest('.wb-reasoning-tools [data-wb-r]');
        if (reasoningAction) {
            event.stopPropagation();
            const rMes = reasoningAction.closest('.mes');
            const rDetails = rMes?.querySelector('.mes_reasoning_details');
            if (!rMes || !rDetails) return;
            const action = reasoningAction.dataset.wbR;
            if (action === 'close') {
                rDetails.open = false;
            } else if (action === 'copy') {
                const current = rDetails.querySelector('.mes_reasoning')?.textContent?.trim() || '';
                if (current) void navigator.clipboard?.writeText(current);
            } else if (action === 'edit') {
                editMessage(rMes);
            }
            return;
        }
        const ver = event.target.closest('[data-wbver]');
        if (ver) {
            stepVersion(ver.closest('.mes'), ver.dataset.wbver);
            return;
        }
        // 楼层号：转发给 ST-Archive 的隐藏 .mesIDDisplay（它只监听该类的 body 委托）。
        // 第 0 楼不画成按钮：档案馆明确排除首楼，避免给出点了没反应的入口。
        const floorBtn = event.target.closest('[data-wb-floor]');
        if (floorBtn) {
            event.preventDefault();
            event.stopPropagation();
            openArchiveFloorReplace(floorBtn.closest('.mes'));
            return;
        }
        // 头像 = 这条卡片的装饰（九宫格 / 卡片背景 / 转发数）
        const cardDecor = event.target.closest('[data-card-decor]');
        if (cardDecor) {
            openDecor({ scope: 'message', mesid: Number(cardDecor.dataset.cardDecor) });
            return;
        }
        // 名字 = 角色/用户的认证会员装饰
        const charDecor = event.target.closest('[data-char-decor]');
        if (charDecor) {
            openCharDecor(charDecor.dataset.charDecor, charDecor.dataset.charName || '');
            return;
        }
        if (event.target.closest('[data-profile-decor]')) {
            openProfileDecor();
            return;
        }
        const act = event.target.closest('[data-wbact]')?.dataset.wbact;
        if (!act) return;
        const mes = event.target.closest('.mes');
        const mesid = Number(mes?.getAttribute('mesid'));
        if (!mes || !Number.isFinite(mesid)) return;

        if (act === 'repost') {
            openMessageMenu(mes, event.target.closest('[data-wbact="repost"]'));
        } else if (act === 'comment') {
            openVersions(mesid);
        } else if (act === 'like') {
            // 赞 = 进入编辑（用户 2026-12-14 定的；原来这里是「最后一楼重新生成」）
            editMessage(mes);
        }
    });

    // 点别处 / 滚动就收起转发菜单（#chat 被重建时别重复绑 document 监听）
    if (!chatMenuDocBound) {
        chatMenuDocBound = true;
        document.addEventListener('click', event => {
            if (!messageMenuOpen) return;
            // 收起态下 ST 打开聊天后会对隐藏的 #send_textarea 派发一次 click+focus（不可能是用户点它）；
            // 这一枪不能把刚打开的消息菜单关掉。展开评论区时输入框真的可点，照常关。
            if (event.target instanceof Element && event.target.closest('#send_textarea')
                && !document.body.classList.contains('wb-composer-open')) return;
            if (event.target.closest('.wb-msg-menu') || event.target.closest('[data-wbact="repost"]')) return;
            closeMessageMenus();
        });
        document.addEventListener('scroll', () => {
            if (messageMenuOpen) closeMessageMenus();
        }, { capture: true, passive: true });
    }
}

/**
 * 原生的“滚到最新”在 printMessages 里就执行了，那时 weBlog 还没把楼层换成更高的卡片，
 * DOM 撑高后旧的底部位置就悬在半空。首次装饰完成后补滚一次；之后不抢用户的滚动位置。
 */
function settleChatAtLatest() {
    if (!document.body.classList.contains('wb-chat')) return;
    const c = ctx();
    const chatId = String(c.getCurrentChatId?.() || c.chatId || '');
    if (!chatId) return;
    const key = `${c.groupId || ''}|${c.characterId ?? ''}|${chatId}`;
    if (chatScrollSettledKey === key) return;
    const chat = document.getElementById('chat');
    const messages = chat?.querySelectorAll(':scope > .mes');
    const last = messages?.[messages.length - 1];
    const total = Array.isArray(c.chat) ? c.chat.length : 0;
    if (!chat || !last || !total) return;
    if (Number(last.getAttribute('mesid')) !== total - 1) return;
    chat.scrollTop = chat.scrollHeight;
    chatScrollSettledKey = key;
}

function updateChat() {
    // 收起态原生菜单不在这里收：聊天更新（尤其是 ST 晚来的 CHAT_CHANGED / 450ms 兜底刷新）
    // 会把用户刚点开的分享/评论菜单关掉。菜单交给外部点击、再次点按钮、点菜单项、开评论区来收。
    buildChatbar();
    buildInputbar();
    syncPlaceholder();
    bindChatActions();
    applyPageDeco();
    decorateMessages();
    scheduleEditModeSync();
    // 没有新楼层时 decorateMessages 会早退；token 开关只在真的变了时才需要全量重算脚注数字
    const tokenEnabled = Boolean(ctx().powerUserSettings?.message_token_count_enabled);
    if (footTokenFlag !== tokenEnabled) {
        footTokenFlag = tokenEnabled;
        syncFootCounts();
    }
    syncCardBgs();
    settleChatAtLatest();
    statusBar?.sync();
}

let footTokenFlag = null;

function mount() {
    if (state.mounted) return;
    const root = document.createElement('div');
    root.id = 'wb-app';
    document.documentElement.classList.add('wb-html');
    document.body.classList.add('wb');
    document.body.appendChild(root);
    state.mounted = true;
    root.addEventListener('click', event => {
        // 用户已经动手了：放弃启动恢复，先按当前可见页面记下来（后面 openChat 等会再写自己的）
        if (restoringUi) {
            cancelUiRestore();
            if (document.body.classList.contains('wb-home')) persistUiPage('feed');
        }
        // 九宫格图片：点开大图预览
        const gridImg = event.target.closest('.wb-grid img');
        if (gridImg && openViewerFromImg(gridImg)) return;
        // 头像 = 角色装饰；卡片自己的装饰在 ⌄ 菜单里
        const charDecor = event.target.closest('[data-char-decor]');
        if (charDecor) {
            openCharDecor(charDecor.dataset.charDecor, charDecor.dataset.charName || '');
            return;
        }

        const decor = event.target.closest('[data-decor="card"]');
        if (decor) {
            openDecor({ scope: 'card', key: decor.dataset.key });
            return;
        }

        const groupFollow = event.target.closest('[data-fav-group]');
        if (groupFollow) {
            toggleGroupFollow(groupFollow.dataset.favGroup);
            return;
        }

        const menu = event.target.closest('[data-menu]');
        if (menu) {
            const item = state.chats.find(chat => chat.key === menu.dataset.menu);
            if (item) openCardMenu(item);
            return;
        }

        const tab = event.target.closest('[data-tab]');
        if (tab) {
            state.tab = tab.dataset.tab;
            persistUiPage('feed');
            renderFeed();
            return;
        }

        const action = event.target.closest('[data-act]')?.dataset.act;
        if (action === 'settings') {
            setView('menu');
            return;
        }
        if (action === 'back') {
            if (state.view === 'people' && peopleSelectMode) {
                resetPeopleSelection();
                setView('people');
                return;
            }
            setView(state.returnView || 'menu');
            return;
        }
        if (action === 'back-feed') {
            const back = state.menuReturnChat;
            state.menuReturnChat = null;
            if (back && back.chatId) {
                // 回到刚才那个对话；期间 emptyChat 的中间态不要切回首页
                state.returningChat = true;
                setTimeout(() => { state.returningChat = false; }, 6000);
                void openChat(back);
                return;
            }
            setView('feed');
            return;
        }
        if (action === 'search') {
            openSearch();
            return;
        }
        if (action === 'look') {
            openLook();
            return;
        }
        if (action === 'profile-decor') {
            openProfileDecor();
            return;
        }
        if (action === 'people-more') {
            openPeopleMore();
            return;
        }
        if (action === 'people-new') {
            createPersona();
            return;
        }
        if (action === 'people-select-all') {
            selectAllPeople();
            return;
        }
        if (action === 'people-select-cancel') {
            resetPeopleSelection();
            setView('people');
            return;
        }
        if (action === 'people-select-move') {
            openPeopleMovePicker();
            return;
        }
        if (action === 'chars-more') {
            openCharMore();
            return;
        }
        if (action === 'chars-new') {
            if (charListStore().tab === 'groups') newGroup();
            else void newCharacter();
            return;
        }
        if (action === 'all-chars') {
            state.returnView = 'menu';
            setView('chars');
            return;
        }

        if (peopleSelectMode) {
            const rowEl = event.target.closest('#wb-app .wb-p-row[data-people-id]');
            if (rowEl) {
                togglePeopleSelection(rowEl.dataset.peopleId);
                return;
            }
        }

        const peopleTab = event.target.closest('[data-people-tab]');
        if (peopleTab) {
            const store = peopleStore();
            const key = peopleTab.dataset.peopleTab;
            // 「精选」= 弹窗选排序；「分组」= 弹窗选分组
            if (key === 'featured') {
                openPeopleSort();
                return;
            }
            if (key === 'group') {
                peopleStore().tab = 'group';
                setView('people');
                openGroupPicker();
                return;
            }
            store.tab = key;
            setView('people');
            return;
        }

        if (event.target.closest('[data-people-new-group]')) {
            newPeopleGroup();
            return;
        }

        const peopleFollow = event.target.closest('[data-people-follow]');
        if (peopleFollow) {
            togglePersonaFollow(peopleFollow.dataset.peopleFollow);
            return;
        }

        const peopleMenu = event.target.closest('[data-people-menu]');
        if (peopleMenu) {
            openPersonaMenu(peopleMenu.dataset.peopleMenu);
            return;
        }

        // ⋯ 要先判：它嵌在带 data-group-open 的行里
        const groupMenu = event.target.closest('[data-group-menu]');
        if (groupMenu) {
            openGroupMenu(groupMenu.dataset.groupMenu);
            return;
        }

        const groupOpen = event.target.closest('[data-group-open]');
        if (groupOpen) {
            openGroupChatNow(groupOpen.dataset.groupOpen);
            return;
        }

        const charTab = event.target.closest('[data-char-tab]');
        if (charTab) {
            const store = charListStore();
            const key = charTab.dataset.charTab;
            // 「精选」= 弹窗选排序；「分组」= 弹窗选标签
            if (key === 'featured') {
                openCharSort();
                return;
            }
            if (key === 'group') {
                charListStore().tab = 'group';
                setView('chars');
                openCharTagPicker();
                return;
            }
            store.tab = key;
            setView('chars');
            return;
        }

        const charFollow = event.target.closest('[data-char-follow]');
        if (charFollow) {
            void toggleCharFav(charFollow.dataset.charFollow);
            return;
        }

        const charMenu = event.target.closest('[data-char-menu]');
        if (charMenu) {
            openCharMenu(charMenu.dataset.charMenu);
            return;
        }

        const favChar = event.target.closest('[data-fav-char]');
        if (favChar) {
            void toggleCharFav(favChar.dataset.favChar);
            return;
        }

        const visit = event.target.closest('[data-char-index]');
        if (visit) {
            const index = Number(visit.dataset.charIndex);
            if (Number.isInteger(index) && index >= 0) void ctx().selectCharacterById?.(index);
            return;
        }

        const drawer = event.target.closest('[data-drawer]');
        if (drawer) {
            if (drawer.dataset.drawer === 'people') {
                state.returnView = 'menu';
                setView('people');
            } else if (drawer.dataset.drawer === 'WI-SP-button') {
                openWorldPanel();
            } else {
                openDrawerFromMenu(drawer.dataset.drawer, drawer.dataset.label);
            }
            return;
        }

        if (event.target.closest('[data-feed-filter]')) {
            openFeedFilter();
            return;
        }

        const chip = event.target.closest('[data-filter]');
        if (chip) {
            const value = chip.dataset.filter || null;
            state.filter = state.filter === value ? null : value;
            renderFeed();
            return;
        }

        const card = event.target.closest('[data-chat]');
        if (card) {
            const item = state.chats.find(chat => chat.key === card.dataset.chat);
            if (item) void openChat(item);
        }
    });

    // 用户/角色列表的搜索：只重画行（别整页重绘），并把一帧内的多个 input 合并成一次重画
    let listSearchRaf = 0;
    let pendingListSearch = '';
    const flushListSearch = () => {
        listSearchRaf = 0;
        const kind = pendingListSearch;
        pendingListSearch = '';
        if (kind === 'people') refreshPeopleRows();
        else if (kind === 'chars') refreshCharRows();
    };
    const scheduleListSearch = kind => {
        pendingListSearch = kind;
        if (listSearchRaf) return;
        listSearchRaf = requestAnimationFrame(flushListSearch);
    };
    root.addEventListener('input', event => {
        if (restoringUi) {
            cancelUiRestore();
            if (document.body.classList.contains('wb-home')) persistUiPage('feed');
        }
        const peopleInput = event.target.closest('[data-people-search]');
        if (peopleInput) {
            peopleStore().query = peopleInput.value;
            scheduleListSearch('people');
            return;
        }
        const charInput = event.target.closest('[data-char-search]');
        if (charInput) {
            charListStore().query = charInput.value;
            scheduleListSearch('chars');
        }
    });

    // 懒加载：滚到底部附近就补下一批
    root.addEventListener('scroll', event => {
        const page = event.target;
        if (!page?.classList?.contains('wb-page')) return;
        if (page.scrollTop + page.clientHeight < page.scrollHeight - 220) return;
        if (state.view === 'people') listAppend('people');
        else if (state.view === 'chars') listAppend('chars');
    }, { capture: true, passive: true });
    setView('feed');
    updateMode();
}

// ---------------------------------------------------------------- 预设面板：折叠 + 滑块锁（整段抄 srBook，只改前缀）
//
// 这一块是 ST-Folio 的实现搬过来的（作者同一个，MIT）：
// 四个模块（预设 / 参数调整 / 高级选项 / 预设条目）点击折叠、记住状态、
// 预设名与条目数实时显示、滑动条防误触锁、顶部提示行归位。

const FOLD_KEYS = ['preset', 'params', 'advanced', 'entries'];
const FOLD_TITLES = { preset: '预设', params: '参数调整', advanced: '高级选项', entries: '预设条目' };
const FOLD_TARGETS = {
    preset: ['respective-presets-block'],
    params: ['common-gen-settings-block', 'respective-ranges-and-temps'],
    advanced: ['advanced-ai-config-block'],
    entries: ['completion_prompt_manager'],
};
const PRESET_SELECTS = [
    'settings_preset',
    'settings_preset_novel',
    'settings_preset_openai',
    'settings_preset_textgenerationwebui',
];

function foldState() {
    const store = wbSettings();
    if (!store.folds || typeof store.folds !== 'object') store.folds = {};
    return store.folds;
}

function saveWbSettings() {
    try { ctx().saveSettingsDebounced(); } catch { /* 忽略 */ }
}

function foldWrap(key) {
    return document.querySelector(`#left-nav-panel .wb-fold[data-fold="${key}"]`);
}

function foldTargets(key) {
    return (FOLD_TARGETS[key] || [])
        .map(id => document.getElementById(id))
        .filter(Boolean);
}

/** 把状态套到标题和内容上（不改状态本身） */
function applyFold(key) {
    const collapsed = foldState()[key] === true;
    if (key === 'advanced') {
        // 高级选项里还嵌着「预设条目」这一整段（原生结构就是套在 #openai_settings 里的），
        // 所以不能整块 display:none，只藏采样器，预设条目单独一段留着自己折叠。
        document.getElementById('advanced-ai-config-block')
            ?.classList.toggle('wb-adv-collapsed', collapsed);
    } else {
        for (const node of foldTargets(key)) node.classList.toggle('wb-folded', collapsed);
    }
    const wrap = foldWrap(key);
    if (!wrap) return;
    wrap.classList.toggle('is-collapsed', collapsed);
    wrap.querySelector('.wb-fold-head')?.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
}

function toggleFold(key) {
    if (!FOLD_KEYS.includes(key)) return;
    const state = foldState();
    state[key] = !state[key];
    saveWbSettings();
    applyFold(key);
}

/** 折叠头：标题 + 值 + 徽章 + 三角（整行可点，键盘也认） */
function createFoldHead(key) {
    const wrap = document.createElement('div');
    wrap.className = 'wb-fold';
    wrap.dataset.fold = key;
    wrap.innerHTML = `
        <button class="wb-fold-head" type="button" aria-expanded="true">
            <span class="wb-fold-title">${FOLD_TITLES[key]}</span>
            <span class="wb-fold-value"></span>
            <span class="wb-fold-state" hidden></span>
            <i class="wb-fold-caret" aria-hidden="true"></i>
        </button>`;
    const head = wrap.querySelector('.wb-fold-head');
    head.addEventListener('click', event => {
        // 徽章自己处理点击（只锁滑块，不折叠）
        if (event.target.closest('.wb-fold-state')) return;
        toggleFold(key);
    });
    head.addEventListener('keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        toggleFold(key);
    });
    return wrap;
}

let sliderLocked = false;

function syncSliderLock() {
    const locked = Boolean(foldState().sliderLock);
    sliderLocked = locked;
    document.body.classList.toggle('wb-slider-lock', locked);
    for (const badge of document.querySelectorAll('#left-nav-panel .wb-fold-state')) {
        const mine = badge.closest('.wb-fold')?.dataset.fold === 'params';
        badge.hidden = !mine;
        if (!mine) continue;
        badge.innerHTML = locked
            ? '<i class="fa-solid fa-lock"></i>已锁定'
            : '<i class="fa-solid fa-lock-open"></i>未锁定';
        badge.title = locked ? '已锁定：屏蔽滚轮与触摸。点一下解锁' : '锁定滑动条：屏蔽滚轮与触摸，防误触';
        badge.classList.toggle('is-on', locked);
        badge.classList.toggle('is-off', !locked);
    }
}

function toggleSliderLock() {
    const state = foldState();
    state.sliderLock = !state.sliderLock;
    saveWbSettings();
    syncSliderLock();
}

/** 锁定后拦掉滚轮 / 触摸 / 笔，鼠标仍然能拖（ST-Folio 的原做法） */
function installSliderGuards() {
    const panel = document.getElementById('left-nav-panel');
    if (!panel || panel.dataset.wbSliderGuards) return;
    panel.dataset.wbSliderGuards = '1';
    const block = event => {
        if (!sliderLocked) return;
        if (event.type === 'pointerdown' && event.pointerType === 'mouse') return;
        const target = event.target;
        if (!(target instanceof Element)) return;
        const slider = target.closest('input[type="range"]');
        if (!slider) return;
        if (event.cancelable) event.preventDefault();
        event.stopPropagation();
    };
    for (const type of ['wheel', 'touchstart', 'touchmove', 'pointerdown']) {
        panel.addEventListener(type, block, { capture: true, passive: false });
    }
}

let promptToggleFastInstalled = false;

/**
 * 原生每次点提示词开关都会重建整份 prompt 列表再保存整份设置，手机上条目一多就卡。
 * 这里只改当前行和内存里的 enabled，再走原生 saveSettingsDebounced；不写 prompt_order 快照，
 * 也不重建列表。用面板捕获监听：百宝箱等扩展若已在 document 捕获并处理，就不会走到这里。
 */
function installPromptToggleFastPath() {
    if (promptToggleFastInstalled) return;
    const panel = document.getElementById('left-nav-panel');
    if (!panel) return;
    promptToggleFastInstalled = true;
    panel.dataset.wbFastPromptToggle = '1';
    panel.addEventListener('click', event => {
        const target = event.target instanceof Element ? event.target : null;
        const toggle = target?.closest('#completion_prompt_manager_list .prompt-manager-toggle-action');
        if (!toggle) return;
        const row = toggle.closest('li.completion_prompt_manager_prompt[data-pm-identifier]');
        const promptId = row?.dataset.pmIdentifier;
        if (!row || !promptId) return;

        const lists = ctx().chatCompletionSettings?.prompt_order;
        if (!Array.isArray(lists)) return;
        const renderedIds = new Set(Array.from(
            document.querySelectorAll('#completion_prompt_manager_list > li.completion_prompt_manager_prompt[data-pm-identifier]'),
            node => node.dataset.pmIdentifier,
        ));
        const orderList = lists.find(list => Array.isArray(list?.order)
            && list.order.length === renderedIds.size
            && list.order.every(entry => entry && renderedIds.has(entry.identifier)));
        const orderEntry = orderList?.order.find(entry => entry?.identifier === promptId);
        if (!orderEntry) return;

        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();

        orderEntry.enabled = !orderEntry.enabled;
        row.classList.toggle('completion_prompt_manager_prompt_disabled', !orderEntry.enabled);
        toggle.classList.toggle('fa-toggle-on', orderEntry.enabled);
        toggle.classList.toggle('fa-toggle-off', !orderEntry.enabled);

        const tokenCell = row.querySelector('.prompt_manager_prompt_tokens');
        if (tokenCell) {
            if (!orderEntry.enabled) {
                if (tokenCell.dataset.wbTokenBefore === undefined) tokenCell.dataset.wbTokenBefore = tokenCell.innerHTML;
                tokenCell.textContent = '-';
            } else if (tokenCell.dataset.wbTokenBefore !== undefined) {
                tokenCell.innerHTML = tokenCell.dataset.wbTokenBefore;
                delete tokenCell.dataset.wbTokenBefore;
            }
        }

        try {
            ctx().saveSettingsDebounced();
        } catch {
            /* 保存仍按原生路径走；失败时不改回去，等原生下一次保存 */
        }
    }, true);
}

/** 防抖的 DOM 监听（预设名、条目数要跟着原生变化） */
function observeElement(target, callback) {
    if (!target || typeof MutationObserver !== 'function') return;
    let pending = 0;
    const schedule = () => {
        if (pending) return;
        pending = requestAnimationFrame(() => {
            pending = 0;
            try {
                callback();
            } catch { /* ignore */ }
        });
    };
    new MutationObserver(schedule).observe(target, {
        childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'],
    });
}

/** 当前选中的预设名（有好几个 <select>，取可见的那个） */
function activePresetName() {
    let fallback = '';
    for (const id of PRESET_SELECTS) {
        const select = document.getElementById(id);
        if (!select) continue;
        const text = String(select.selectedOptions?.[0]?.textContent || '').trim();
        if (!text) continue;
        if (select.getClientRects().length > 0) return text;
        if (!fallback) fallback = text;
    }
    return fallback;
}

/** 顶部那行「单击滑块以手动输入值」「?」原生是绝对定位的，滚起来会飘在内容上面 —— 收进普通流 */
function setupPanelTopbar() {
    const panel = document.getElementById('left-nav-panel');
    if (!panel) return;
    const tips = document.getElementById('clickSlidersTips');
    const help = panel.querySelector(':scope > a.topRightInset');
    if (!tips && !help) return;
    let bar = document.getElementById('wb-panel-topbar');
    if (!bar) {
        bar = document.createElement('div');
        bar.id = 'wb-panel-topbar';
        const flow = panel.querySelector('.scrollableInner');
        if (flow) flow.insertBefore(bar, flow.firstChild);
        else panel.insertBefore(bar, tips || help);
    }
    if (tips && tips.parentElement !== bar) bar.appendChild(tips);
    if (help && help.parentElement !== bar) bar.appendChild(help);
}

/** 建四个折叠头（可重复调用，已经建好的跳过） */
function buildAiFolds() {
    const panel = document.getElementById('left-nav-panel');
    if (!panel) return;
    // 装了真 ST-Folio 就让给它，别出现两套
    if (panel.querySelector('.stf-fold-header')) return;

    const presetBlock = document.getElementById('respective-presets-block');
    if (presetBlock && !foldWrap('preset')) {
        const wrap = createFoldHead('preset');
        presetBlock.parentElement.insertBefore(wrap, presetBlock);
        const value = wrap.querySelector('.wb-fold-value');
        const refresh = () => {
            const name = activePresetName();
            if (value.textContent !== name) value.textContent = name;
            value.title = name;
        };
        refresh();
        presetBlock.addEventListener('change', refresh, true);
        observeElement(presetBlock, refresh);
    }

    const paramsAnchor = document.getElementById('common-gen-settings-block')
        || document.getElementById('respective-ranges-and-temps');
    if (paramsAnchor && !foldWrap('params')) {
        const wrap = createFoldHead('params');
        paramsAnchor.parentElement.insertBefore(wrap, paramsAnchor);
        const badge = wrap.querySelector('.wb-fold-state');
        badge.hidden = false;
        badge.addEventListener('click', event => {
            event.stopPropagation();
            toggleSliderLock();
        });
    }

    const advanced = document.getElementById('advanced-ai-config-block');
    if (advanced && !foldWrap('advanced')) {
        advanced.parentElement.insertBefore(createFoldHead('advanced'), advanced);
    }

    const promptManager = document.getElementById('completion_prompt_manager');
    if (promptManager && !foldWrap('entries')) {
        // 原生把「预设条目」套在 #openai_settings 里面的一个 .range-block 里；
        // 给它打个标记，这样「高级选项」收起时它是独立的一段，不会被一起藏掉。
        const section = promptManager.closest('.range-block') || promptManager.parentElement;
        section?.classList.add('wb-entries-section');
        const wrap = createFoldHead('entries');
        promptManager.parentElement.insertBefore(wrap, promptManager);
        const value = wrap.querySelector('.wb-fold-value');
        const refresh = () => {
            const count = promptManager.querySelectorAll(
                '#completion_prompt_manager_list > li.completion_prompt_manager_prompt',
            ).length;
            value.textContent = count ? `${count} 条` : '';
            value.title = `${count} 个提示词条目`;
        };
        refresh();
        observeElement(promptManager, refresh);
    }

    // 第一次进来：只展开「预设」，其余收起
    const state = foldState();
    let changed = false;
    for (const key of FOLD_KEYS) {
        if (state[key] === undefined) {
            state[key] = key !== 'preset';
            changed = true;
        }
    }
    if (state.foldsMigrated !== true) {
        if (FOLD_KEYS.every(key => state[key] === true)) state.preset = false;
        state.foldsMigrated = true;
        changed = true;
    }
    if (changed) saveWbSettings();

    for (const key of FOLD_KEYS) applyFold(key);
    syncSliderLock();
    setupPanelTopbar();
}

/** 启动：装监听 + 因为面板 DOM 可能晚到，重试几次 */
function bootAiFolds() {
    let attempts = 0;
    const tick = () => {
        attempts += 1;
        try {
            buildAiFolds();
        } catch (error) {
            console.warn('[WB] 预设面板初始化失败', error);
        }
        installSliderGuards();
        installPromptToggleFastPath();
        if (attempts >= 20) return;
        if (!document.getElementById('respective-presets-block')) setTimeout(tick, 500);
    };
    tick();
}

function wireEvents() {
    const c = ctx();
    try {
        c.eventSource.on(c.eventTypes.CHAT_CHANGED, () => updateMode());
    } catch { /* 事件不可用就只靠观察器 */ }

    // 世界书的多选（全局世界书 + 条目编辑里的筛选）：焦点还在 select 上时 Chromium 用系统高亮
    // 画选中行（黑条），失焦后才轮到我们的浅灰 + 橙字。照 srBook：选完立刻 blur，让样式马上生效。
    document.addEventListener('change', event => {
        const target = event.target;
        if (!(target instanceof HTMLSelectElement) || !target.multiple) return;
        if (target.id === 'world_info'
            || target.id === 'completion_prompt_manager_popup_entry_form_injection_trigger'
            || target.closest('.world_entry_edit')) target.blur();
    }, true);

    // 原生 token 数在生成结束/切 swipe/编辑后才写回；脚注是我们的快照，要在这些事件后只刷新那一楼
    const refreshFootForMessage = payload => {
        if (!document.body.classList.contains('wb-chat')) return;
        const rawId = payload && typeof payload === 'object' ? (payload.messageId ?? payload.mesId) : payload;
        const mesid = Number(rawId);
        if (!Number.isInteger(mesid)) return;
        const mes = document.querySelector(`#chat .mes[mesid="${mesid}"]`);
        if (mes) syncFootCounts([mes]);
    };
    try {
        const es = c.eventSource;
        const types = c.eventTypes || c.event_types || {};
        for (const key of ['MESSAGE_RECEIVED', 'CHARACTER_MESSAGE_RENDERED', 'MESSAGE_SWIPED', 'MESSAGE_UPDATED', 'MESSAGE_EDITED']) {
            if (types[key]) es.on(types[key], refreshFootForMessage);
        }
        for (const key of [
            'CHARACTER_EDITED', 'CHARACTER_DELETED', 'CHARACTER_DUPLICATED', 'CHARACTER_RENAMED', 'CHARACTER_PAGE_LOADED',
            'GROUP_UPDATED', 'PERSONA_CREATED', 'PERSONA_UPDATED', 'PERSONA_RENAMED', 'PERSONA_DELETED', 'PERSONA_CHANGED',
            'SETTINGS_UPDATED',
        ]) {
            if (types[key]) es.on(types[key], syncVisibleListWithData);
        }
        // 新建用户的事件在默认头像上传之前发出，稍后再刷一次，避免列表里的头像停在空文件。
        if (types.PERSONA_CREATED) {
            es.on(types.PERSONA_CREATED, () => {
                window.setTimeout(() => {
                    try { if (state.view === 'people') refreshPeopleRows(); } catch { /* 列表已离开 */ }
                }, 1200);
            });
        }
    } catch { /* 事件不可用就维持原来的按需刷新 */ }

    // 思考链展开状态跟原生 details 的 toggle 事件同步（不再用 :has 每轮样式失效都重算）
    document.addEventListener('toggle', event => {
        const details = event.target;
        if (!(details instanceof Element) || !details.classList.contains('mes_reasoning_details')) return;
        details.closest('.mes')?.classList.toggle('wb-reasoning-open', details.open);
    }, true);

    // 编辑态统一跟原生编辑框走：三击/原生/插件直接点 .mes_edit 时先挂 watcher；
    // 若某个入口没经过按钮点击（例如斜杠命令）而是直接插编辑框，focusin 时也会补上状态。
    document.addEventListener('click', event => {
        if (!(event.target instanceof Element)) return;
        const editBtn = event.target.closest('#chat .mes_edit');
        if (editBtn) watchEditTarget(editBtn.closest('.mes'));
    }, true);
    document.addEventListener('focusin', event => {
        const editor = event.target;
        if (editor instanceof Element && editor.id === 'curEditTextarea') {
            const mes = editor.closest('.mes');
            if (mes && !document.getElementById('chat')?.classList.contains('wb-editing-floor')) watchEditTarget(mes);
        }
    }, true);
    // 真机第一次 tap 落在 textarea 上偶尔不会留下焦点：直接点击输入框时若仍未聚焦就补一次；
    // 这是用户手势，柏宝箱会按“直接聚焦意图”放行，不会绕过它禁止自动弹出的设置。
    document.addEventListener('click', event => {
        const target = event.target;
        if (!(target instanceof HTMLTextAreaElement)) return;
        if (target.id !== 'send_textarea' && target.id !== 'curEditTextarea') return;
        if (document.activeElement === target) return;
        try {
            target.focus({ preventScroll: true });
        } catch {
            target.focus();
        }
    }, true);
    // 编辑框刚打开时酒馆的 focus() 会被柏宝箱自动弹键盘规则拦掉，编辑器仍是失焦态。
    // 第一下点文字中间如果等到 pointerup/click 才聚焦，focus() 只会沿用酒馆设在文末的光标，
    // 这一下就只完成“聚焦”而没落到手指位置。这里在 pointerdown 冒泡阶段（柏宝箱已记录直接点击意图）先聚焦，
    // 让同一击的浏览器默认行为把光标放到点中的字位。
    document.addEventListener('pointerdown', event => {
        const target = event.target;
        if (!(target instanceof HTMLTextAreaElement) || target.id !== 'curEditTextarea') return;
        if (document.activeElement === target) return;
        try {
            target.focus({ preventScroll: true });
        } catch {
            target.focus();
        }
    }, false);

    // 用户在「用户设置 · 主题颜色」里改颜色时，ST 会写 html 的 style，这里跟着刷新正文颜色
    let textColorRaf = 0;
    new MutationObserver(() => {
        if (textColorRaf) return;
        textColorRaf = requestAnimationFrame(() => {
            textColorRaf = 0;
            syncTextColor();
        });
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });

    const chat = document.querySelector('#chat');
    if (chat) {
        new MutationObserver(records => {
            const relevant = records.some(record => [...record.addedNodes, ...record.removedNodes]
                .some(node => node instanceof Element));
            if (!relevant) return;
            // 新楼层要在同一帧里先挂上 weBlog 的头/脚，否则 ST 插入原生卡片后先画一帧，
            // 下一轮 updateChat 再补我们的头/脚，用户会看到卡片“跳一下”。
            const addedMes = records.some(record => [...record.addedNodes]
                .some(node => node instanceof Element
                    && (node.matches('.mes') || Boolean(node.querySelector('.mes')))));
            const atBottom = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 80;
            if (addedMes && document.body.classList.contains('wb-chat')) {
                try { decorateMessages(); } catch { /* 忽略 */ }
            }
            if (addedMes && atBottom) chat.scrollTop = chat.scrollHeight;
            updateMode();
        }).observe(chat, { childList: true });
        // /hide、/unhide 只在原楼层上改 is_system 属性，不发消息更新事件也不重画 DOM。
        // 盯住这个属性，让「已隐藏」角标和菜单开关一样当场变化，不用切页回来才看到。
        new MutationObserver(records => {
            for (const record of records) {
                const mes = record.target instanceof Element ? record.target.closest('.mes') : null;
                if (mes) syncHiddenMarker(mes);
            }
        }).observe(chat, { attributes: true, attributeFilter: ['is_system'], subtree: true });
    }

    // 任何入口点「关闭对话」都先把自己的界面顶上来（自己的 ‹ 和菜单之外，
    // ST 原生菜单/抽屉里的关闭按钮也走这条），避免中间露出原生首页
    document.addEventListener('click', event => {
        if (!(event.target instanceof Element) || !event.target.closest('#option_close_chat')) return;
        // 生成中这次点击会被原生 closeCurrentChat 拒绝：别提前露主界面，否则会盖在还在生成的聊天上
        if (!isChatGenerationBusy()) preShowFeed();
    }, true);

    // 收起态的菜单：点外面收起，点菜单条目后也收（先让条目自己的点击处理跑完）
    document.addEventListener('click', event => {
        if (!idleMenuOpen) return;
        // 同上：收起态的隐藏 textarea 自动 focus click 不是用户点击，不能吞菜单
        if (event.target instanceof Element && event.target.closest('#send_textarea')
            && !document.body.classList.contains('wb-composer-open')) return;
        if (event.target instanceof Element && event.target.closest('.wb-idle-menu')) {
            setTimeout(closeIdleMenus, 150);
            return;
        }
        closeIdleMenus();
    });

    // 展开态里的 😊/＋（原生 #options_button/#extensionsMenuButton）也走同一套菜单：
    // 原生 Popper 在当前布局里会把三线菜单弹到偏上的位置，这里统一接管
    document.addEventListener('click', event => {
        if (!(event.target instanceof Element)) return;
        const hit = event.target.closest('#options_button, #extensionsMenuButton');
        if (!hit) return;
        event.preventDefault();
        event.stopPropagation();
        toggleIdleMenu(hit.id === 'options_button' ? 'options' : 'extensionsMenu', hit);
    }, true);

    // 评论区输入框：随内容自适应 1~10 行
    document.addEventListener('input', event => {
        if (event.target instanceof HTMLTextAreaElement && event.target.id === 'send_textarea') scheduleComposerFit();
    }, true);

    // 发送后不再自动收起评论区：收起输入框会让软键盘和聊天高度一起跳，正好撞上生成开始。
    // 收起改为明确的用户动作：点聊天内容/空白处或按 Esc。
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && document.body.classList.contains('wb-composer-open')) closeComposer();
    }, true);
    // 点聊天内容或空白处都收起评论区（不只消息卡片，消息之间的空隙也算）
    document.addEventListener('pointerdown', event => {
        if (!document.body.classList.contains('wb-composer-open')) return;
        if (event.target instanceof Element && event.target.closest('#chat')) closeComposer();
    }, { capture: true, passive: true });
    window.matchMedia(MOBILE_MQ).addEventListener('change', () => updateMode());

    updateViewportHeight();
    window.addEventListener('resize', updateViewportHeight, { passive: true });
    window.visualViewport?.addEventListener('resize', updateViewportHeight, { passive: true });
    window.visualViewport?.addEventListener('scroll', updateViewportHeight, { passive: true });
}

/** 白底上太浅的颜色按亮度比例压暗（保留色相），已经够深的原样返回 */
function readableColor(color, maxLuminance = .55) {
    const match = String(color).match(/(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)/);
    if (!match) return '';
    const channels = [Number(match[1]), Number(match[2]), Number(match[3])];
    const luminance = (0.299 * channels[0] + 0.587 * channels[1] + 0.114 * channels[2]) / 255;
    if (luminance <= maxLuminance) return String(color).trim();
    const k = maxLuminance / Math.max(luminance, 0.001);
    const [r, g, b] = channels.map(v => Math.max(0, Math.min(255, Math.round(v * k))));
    return `rgb(${r}, ${g}, ${b})`;
}

/** 粗略判断颜色是否太浅（白底上看不清） */
function isLightColor(color) {
    const match = String(color).match(/(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)/);
    if (!match) return true;
    const [r, g, b] = [Number(match[1]), Number(match[2]), Number(match[3])];
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.7;
}

/** 正文颜色跟随「用户设置 · 主题颜色 · 主要文本」；白底看不清的浅色退回 #1f1f1f。
 *  引号/下划线/斜体同理：--SmartTheme* 已被我们全局灰阶化，所以从 html 抄一份原始值到 --wb-* 快照 */
function syncTextColor() {
    // ST 把主题变量写成 html 的内联 style；一次 getComputedStyle 读四个，别查四遍
    let theme = null;
    try { theme = getComputedStyle(document.documentElement); } catch { /* 忽略 */ }
    const read = (name, fallback = '') =>
        (theme ? theme.getPropertyValue(name).trim() : '') || fallback;
    const raw = read('--SmartThemeBodyColor', '');
    const light = !raw || isLightColor(raw);
    const body = document.body;
    const setVar = (name, value) => {
        if (body.style.getPropertyValue(name) !== value) body.style.setProperty(name, value);
    };
    setVar('--wb-msg-text', light ? '#1f1f1f' : raw);
    setVar('--SmartThemeBodyColor', light ? '#333333' : raw);
    const quote = read('--SmartThemeQuoteColor', '');
    const underline = read('--SmartThemeUnderlineColor', '');
    const italics = read('--SmartThemeEmColor', '');
    setVar('--wb-quote', readableColor(quote, .55) || '#5c5c5c');
    setVar('--wb-underline', readableColor(underline, .55) || '#2f5d8a');
    setVar('--wb-em', readableColor(italics, .6) || (light ? '#555555' : raw));
}

function start() {
    if (!isMobile()) return;
    const savedUi = readUiState();
    if (savedUi?.tab === 'recommend' || savedUi?.tab === 'featured') state.tab = savedUi.tab;
    warmProfileDecorImages();
    lastUiJson = savedUi ? JSON.stringify(savedUi) : '';
    bootChatHold = savedUi?.page === 'chat' && Boolean(savedUi.chat?.chatId);
    restoringUi = true;
    const appReady = waitForAppReady();
    mount();
    if (bootChatHold) showBootCover();
    wireEvents();
    installEditExportIntercept();
    installDeleteModeSync();
    statusBar = initStatusBar({
        getContext: ctx,
        getSwitches: () => {
            const look = lookStore();
            return { top: look.statusTop, tail: look.statusTail };
        },
        isChat: () => document.body.classList.contains('wb-chat') && !document.body.classList.contains('wb-home'),
        esc,
        icons: ICON,
        avatarUrl,
        frameHtml,
        verifyBadge,
        vipBadge,
        charDeco,
        openColorPicker,
        pickImageFile,
        uploadImage,
        confirmSheet,
        queueDeletedImages,
        saveSettingsConfirmed,
        toast,
        defaultSource: DEFAULT_SOURCE,
        onOpen: () => {
            closeComposer();
            if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        },
    });
    syncTextColor();
    applyLook();
    bootAiFolds();
    // 上次退出前没来得及回收完的装饰图：启动稳定后继续核对/清理
    try {
        if (Object.keys(wbSettings().orphanImages || {}).length) scheduleImageCleanup(2200);
    } catch { /* 忽略 */ }
    void refresh();
    void restoreLastUi(savedUi, appReady);
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
} else {
    start();
}
