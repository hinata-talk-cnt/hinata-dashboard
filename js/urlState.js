// ==========================================
// URLパラメータの構築・同期・読み取り
// ==========================================
// 対応パラメータ: tab, t, v, mem, gen, rt, 5th
// 従来 main.js の selectPeriod / setAppMode / onchange / Xシェアに散らばっていた処理を集約。
// pushState の回数・URLの組み立て順は従来と同一です（戻る操作の挙動も変えません）。
import { state } from './store.js';

const getEl = (id) => document.getElementById(id);

/** 現在のURLに対して mutate で検索パラメータを書き換え、pushState する */
const pushWith = (mutate) => {
    const url = new URL(window.location);
    mutate(url.searchParams);
    window.history.pushState(null, '', url.toString());
};

/** メンバー詳細モーダルが開いている状態か */
export const isMemberModalOpen = () => {
    const modal = getEl('modal');
    return !!(modal && modal.style.display === 'block' && state.currentModalMember);
};

/**
 * タブごとの「クリーンな」パラメータを組み立てる。
 * @param {string} mode  'analytics' | 'members' | 'records'
 * @param {Object} [opt]
 * @param {boolean} [opt.forShare=false]  Xシェア用。全期間のデータタブではパラメータを一切付けない
 *                                       （通常のURL同期では tab=analytics だけは付く）
 */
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
            // ※従来仕様のまま: セレクタの値は 'all:all' 形式のため、この条件は常に真になる
            if (pVal && pVal !== 'all') p.set('v', pVal);
        } else {
            const genVal = getEl('genSelector2').value;
            if (genVal !== 'all') p.set('gen', genVal);
        }
    } else if (mode === 'records') {
        if (forShare) setTab();
        p.set('rt', getEl('recordTypeSelector').value);
        const cb = getEl('recordSince5thGen');
        if (cb && cb.checked) p.set('5th', '1');
    }
    return p;
};

/** タブ切り替え時: そのタブに必要なパラメータだけでURLを作り直す */
export const syncTabUrl = (mode) => {
    const url = new URL(window.location);
    url.search = buildTabParams(mode).toString();
    window.history.pushState(null, '', url.toString());
};

/** 期間選択時: t, v を現在のURLに上書き */
export const syncPeriodUrl = (type, value) =>
    pushWith(p => { p.set('t', type); p.set('v', value); });

/** 記録の種類変更時: rt を上書き */
export const syncRecordTypeUrl = (rt) => pushWith(p => p.set('rt', rt));

/** 5期生以降チェック変更時: 5th=1 を付与/削除 */
export const syncFifthGenUrl = (checked) =>
    pushWith(p => { if (checked) p.set('5th', '1'); else p.delete('5th'); });

/** 起動時のURLから復元用パラメータを読む */
export const readUrlParams = () => {
    const p = new URLSearchParams(window.location.search);
    return {
        tab: p.get('tab'),
        t: p.get('t'),
        v: p.get('v'),
        mem: p.get('mem'),
        gen: p.get('gen'),
        rt: p.get('rt'),
        fifth: p.get('5th')
    };
};
