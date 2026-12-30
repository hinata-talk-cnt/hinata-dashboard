// ==========================================
// 現在の集計期間（state.currentFilter）の集計結果
// ==========================================
// 「データ」タブでは、上部の統計ボックス（updateDashboard）とランキング表（renderRankingView）が
// 同じ期間の同じ集計を必要とする。ここで1回だけ計算し、同じ期間・同じデータの間は結果を再利用する。
import { state } from './store.js';
import { makePeriodMatcher } from './dateUtils.js';

let cache = null;

/**
 * @returns {{
 *   filteredLogs: Array,  期間内の通常ログ（additional 除外、0件のログも含む）
 *   totals: Object,       メンバー名 → 期間内の合計件数
 *   total: number,        期間内の総件数
 *   activeDayCount: number 1件以上の送信があった日数
 * }}
 * 戻り値は読み取り専用として扱うこと（キャッシュを共有するため）。
 */
export const getPeriodAggregate = () => {
    const { type, value } = state.currentFilter;
    const key = `${type}|${value}`;
    if (cache && cache.key === key && cache.logs === state.baseLogs) return cache.value;

    const inPeriod = makePeriodMatcher(state.currentFilter);
    const filteredLogs = [];
    const totals = {};
    const activeDays = new Set();
    let total = 0;

    state.baseLogs.forEach(l => {
        if (!inPeriod(l.date)) return;
        filteredLogs.push(l);
        const c = Number(l.count) || 0;
        total += c;
        if (c > 0) activeDays.add(l.date);
        totals[l.name] = (totals[l.name] || 0) + c;
    });

    const value_ = { filteredLogs, totals, total, activeDayCount: activeDays.size };
    cache = { key, logs: state.baseLogs, value: value_ };
    return value_;
};
