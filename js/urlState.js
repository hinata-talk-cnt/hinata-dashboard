// ==========================================
// URLパラメータの構築・同期・読み取り
// ==========================================
// 対応パラメータ: tab, t, v, mem, gen, rt, rp, 5th
import { state } from './store.js';

const getEl = (id) => document.getElementById(id);

const pushWith = (mutate) => {
    const url = new URL(window.location);
    mutate(url.searchParams);
    window.history.pushState(null, '', url.toString());
};

export const isMemberModalOpen = () => {
    const modal = getEl('modal');
    return !!(modal && modal.style.display === 'block' && state.currentModalMember);
};

export const buildTabParams = (mode, { forShare = false } = {}) => {
    const p = new URLSearchParams();
    const setTab = () => p.set('tab', mode);
    if (!forShare) setTab();

    if (mode === 'analytics') {
        const { type, value } = state.currentFilter;
        if (type !== 'all') {
            if (forShare) setTab();
            p.set('t', type);
            p.set('v', value);
        }
    } else if (mode === 'members') {
        if (forShare) setTab();
        if (isMemberModalOpen()) {
            p.set('mem', state.currentModalMember);
            const pVal = getEl('modalPeriodSelector').value;
            if (pVal && pVal !== 'all') p.set('v', pVal);
        } else {
            const genVal = getEl('genSelector2').value;
            if (genVal !== 'all') p.set('gen', genVal);
        }
    } else if (mode === 'records') {
        if (forShare) setTab();
        p.set('rt', getEl('recordTypeSelector').value);
        const rp = getEl('recordPeriodSelector')?.value;
        if (rp && rp !== 'all') p.set('rp', rp);
        const cb = getEl('recordSince5thGen');
        if (cb && !cb.disabled && cb.checked) p.set('5th', '1');
    }
    return p;
};

export const syncTabUrl = (mode) => {
    const url = new URL(window.location);
    url.search = buildTabParams(mode).toString();
    window.history.pushState(null, '', url.toString());
};

export const syncPeriodUrl = (type, value) =>
    pushWith(p => { p.set('t', type); p.set('v', value); });

export const syncRecordTypeUrl = (rt) => pushWith(p => p.set('rt', rt));

/** 記録の集計期間変更時: rp を更新し、無効化された 5th も整理 */
export const syncRecordPeriodUrl = (rp) =>
    pushWith(p => {
        if (rp && rp !== 'all') p.set('rp', rp);
        else p.delete('rp');
        const cb = getEl('recordSince5thGen');
        if (!cb || cb.disabled || !cb.checked) p.delete('5th');
    });

export const syncFifthGenUrl = (checked) =>
    pushWith(p => { if (checked) p.set('5th', '1'); else p.delete('5th'); });

export const readUrlParams = () => {
    const p = new URLSearchParams(window.location.search);
    return {
        tab: p.get('tab'),
        t: p.get('t'),
        v: p.get('v'),
        mem: p.get('mem'),
        gen: p.get('gen'),
        rt: p.get('rt'),
        rp: p.get('rp'),
        fifth: p.get('5th')
    };
};