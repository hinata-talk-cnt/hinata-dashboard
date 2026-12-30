// ==========================================
// 「記録」タブ: 記録の種類ごとの行HTML生成
// ==========================================
// recordStats.js の計算結果（stats）を受け取り、ランキング表の <tr> 群（文字列）を返す。
// 新しい記録を追加するときは、RECORD_RENDERERS に1つ関数を足すだけでよい。
import { state } from './store.js';
import { applyTopNWithTies, barWidthPct, jsCall, rankRowHtml } from './rankUi.js';

/** 月単位で集計する記録の種類（対象期間の表記が「年月」になる） */
export const MONTHLY_RECORD_TYPES = ['monthly_max', 'monthly_wins', 'average_monthly', 'perfect_months', 'group_monthly_max'];

const GROUP_BAR_COLOR = '#4b89dc';
const LABEL_STYLE = 'width:140px';
const LABEL_STYLE_BOLD = 'width:140px;font-weight:bold';
const SUB_STYLE = 'font-size:10px;color:#888';

const memberColor = (name) => state.memberMap[name]?.color || '#ccc';

/** 完了月（集計対象）より後の年月か。yStr/mStr は日付文字列の年・月 */
const isAfterCompleted = (yStr, mStr, compYM) => (Number(yStr) * 100 + (Number(mStr) - 1)) > compYM;

/**
 * 並び済みリストを順位付きの行HTMLにする。同率は同順位。
 * skip が true を返す行は出力せず、順位の更新も行わない（従来仕様）。
 */
const rankedRows = (list, getVal, buildRow, skip) => {
    let rank = 1;
    return list.map((r, i) => {
        if (skip && skip(r)) return '';
        if (i > 0 && getVal(r) < getVal(list[i - 1])) rank = i + 1;
        return buildRow(r, rank);
    }).join('');
};

/** 同率を含む上位10位まで抽出し、1位を基準にバー幅を出して行HTMLを作る共通処理 */
const topNRows = (sortedList, buildRowProps) => {
    const list = applyTopNWithTies(sortedList, r => r.count);
    const maxVal = list.length ? list[0].count : 0;
    return rankedRows(list, r => r.count, (r, rank) =>
        rankRowHtml({ rank, widthPct: barWidthPct(r.count, maxVal), ...buildRowProps(r) }));
};

const boldLabel = (text) => `<div style="font-weight:bold">${text}</div>`;
const boldLabelWithSub = (text, sub) => `${boldLabel(text)}<div style="${SUB_STYLE}">${sub}</div>`;

// ------------------------------------------
// グループ記録
// ------------------------------------------

/** グループ1日の最高送信数 */
const renderGroupDailyMax = ({ stats }) => {
    const { statsMap, filteredLogs } = stats;
    const dailyGroupTotal = {};
    filteredLogs.forEach(l => {
        if (statsMap[l.name]) dailyGroupTotal[l.date] = (dailyGroupTotal[l.date] || 0) + (Number(l.count) || 0);
    });
    const list = Object.entries(dailyGroupTotal)
        .map(([date, count]) => ({ title: date, count }))
        .sort((a, b) => b.count - a.count);

    return topNRows(list, r => ({
        labelHtml: boldLabel(r.title), labelCellStyle: LABEL_STYLE,
        onclick: jsCall('window.openDailyRankingModal', r.title),
        color: GROUP_BAR_COLOR, valueText: r.count.toLocaleString()
    }));
};

/** グループ1ヶ月の最高送信数 */
const renderGroupMonthlyMax = ({ stats }) => {
    const { statsMap, filteredLogs, compYM } = stats;
    const monthlyGroupTotal = {};
    filteredLogs.forEach(l => {
        if (!statsMap[l.name]) return;
        const [yStr, mStr] = l.date.split('/');
        if (isAfterCompleted(yStr, mStr, compYM)) return;
        const ym = `${yStr}/${mStr}`;
        monthlyGroupTotal[ym] = (monthlyGroupTotal[ym] || 0) + (Number(l.count) || 0);
    });
    const list = Object.entries(monthlyGroupTotal)
        .map(([ym, count]) => ({ title: ym, count }))
        .sort((a, b) => b.count - a.count);

    return topNRows(list, r => ({
        labelHtml: boldLabel(`${r.title.replace('/', '年')}月`), labelCellStyle: LABEL_STYLE,
        onclick: jsCall('window.openMonthlyRankingModal', r.title),
        color: GROUP_BAR_COLOR, valueText: r.count.toLocaleString()
    }));
};

/** 在籍メンバー全員が送信した日（新しい日付順・順位列なし） */
const renderGroupAllActive = ({ stats }) => {
    const { statsMap, dateList } = stats;
    const activeDates = [];

    dateList.forEach(({ str, date }) => {
        let expectedMembers = 0, actualSenders = 0, dailyTotal = 0;
        for (const memberName in statsMap) {
            const s = statsMap[memberName];
            const activeStart = s.firstLogDate || s.actualStartDate;
            if (date >= activeStart && date <= s.endDate) {
                expectedMembers++;
                const c = s.logs[str] || 0;
                if (c > 0) { actualSenders++; dailyTotal += c; }
            }
        }
        if (expectedMembers > 0 && expectedMembers === actualSenders) {
            activeDates.push({ title: str, count: dailyTotal });
        }
    });

    // "YYYY/MM/DD" はゼロ埋めのため、文字列の降順がそのまま新しい日付順になる
    const list = activeDates.sort((a, b) => (a.title < b.title ? 1 : a.title > b.title ? -1 : 0));
    if (list.length === 0) {
        return `<tr><td colspan="3" style="text-align:center; padding: 20px; color: #888;">達成記録はありません</td></tr>`;
    }

    const maxVal = Math.max(...list.map(d => d.count));
    return list.map(r => rankRowHtml({
        rank: null,
        labelHtml: boldLabel(r.title), labelCellStyle: LABEL_STYLE,
        onclick: jsCall('window.openDailyRankingModal', r.title),
        widthPct: barWidthPct(r.count, maxVal), color: GROUP_BAR_COLOR, valueText: r.count.toLocaleString()
    })).join('');
};

// ------------------------------------------
// 個別ランキング（日次・月間）
// ------------------------------------------

/** 日別1位の回数 */
const renderWins = ({ stats }) => {
    const { statsMap, filteredLogs } = stats;
    const dailyWins = {}, byDate = {};
    filteredLogs.forEach(l => {
        if (!statsMap[l.name]) return;
        (byDate[l.date] = byDate[l.date] || []).push({ name: l.name, count: Number(l.count) || 0 });
    });
    Object.values(byDate).forEach(recs => {
        const maxInDay = Math.max(...recs.map(r => r.count));
        if (maxInDay > 0) recs.forEach(r => { if (r.count === maxInDay) dailyWins[r.name] = (dailyWins[r.name] || 0) + 1; });
    });
    return winsRows(dailyWins);
};

/** 月間1位の回数 */
const renderMonthlyWins = ({ stats }) => {
    const { statsMap, filteredLogs, compYM } = stats;
    const monthlyTotals = {}, monthlyWins = {};
    filteredLogs.forEach(l => {
        if (!statsMap[l.name]) return;
        const [yStr, mStr] = l.date.split('/');
        if (isAfterCompleted(yStr, mStr, compYM)) return;
        const ym = `${yStr}/${mStr}`;
        if (!monthlyTotals[ym]) monthlyTotals[ym] = {};
        monthlyTotals[ym][l.name] = (monthlyTotals[ym][l.name] || 0) + (Number(l.count) || 0);
    });
    Object.values(monthlyTotals).forEach(monthMap => {
        let maxInMonth = 0; const recs = [];
        for (const n in monthMap) {
            const c = monthMap[n];
            if (c > maxInMonth) maxInMonth = c;
            recs.push({ name: n, count: c });
        }
        if (maxInMonth > 0) {
            recs.forEach(r => { if (r.count === maxInMonth) monthlyWins[r.name] = (monthlyWins[r.name] || 0) + 1; });
        }
    });
    return winsRows(monthlyWins);
};

/** 「名前 → 回数」の集計を、回数ランキングの行HTMLにする（wins / monthly_wins 共通） */
const winsRows = (winCounts) => {
    const list = Object.entries(winCounts)
        .map(([name, count]) => ({ name, count, color: memberColor(name) }))
        .sort((a, b) => b.count - a.count);
    return topNRows(list, r => ({
        labelHtml: r.name, labelCellStyle: LABEL_STYLE_BOLD,
        onclick: jsCall('window.openModal', r.name, 'all:all'),
        color: r.color, valueText: `${r.count}回`
    }));
};

/** 1日の最高送信数（個人） */
const renderDailyMax = ({ stats }) => {
    const { statsMap, filteredLogs } = stats;
    const list = filteredLogs
        .filter(l => statsMap[l.name])
        .map(l => ({ date: l.date, name: l.name, count: Number(l.count) || 0, color: memberColor(l.name) }))
        .filter(r => r.count > 0)
        .sort((a, b) => b.count - a.count);

    return topNRows(list, r => ({
        labelHtml: boldLabelWithSub(r.name, r.date), labelCellStyle: LABEL_STYLE,
        onclick: jsCall('window.openDailyRankingModal', r.date),
        color: r.color, valueText: r.count
    }));
};

/** 1ヶ月の最高送信数（個人） */
const renderMonthlyMax = ({ stats }) => {
    const { statsMap, filteredLogs, compYM } = stats;
    const monthlyData = {};
    filteredLogs.forEach(l => {
        if (!statsMap[l.name]) return;
        const [yStr, mStr] = l.date.split('/');
        if (isAfterCompleted(yStr, mStr, compYM)) return;
        const key = `${yStr}/${mStr}_${l.name}`;
        monthlyData[key] = (monthlyData[key] || 0) + (Number(l.count) || 0);
    });
    const list = Object.entries(monthlyData).map(([k, count]) => {
        const [date, name] = k.split('_');
        return { date, name, count, color: memberColor(name) };
    }).sort((a, b) => b.count - a.count);

    return topNRows(list, r => ({
        labelHtml: boldLabelWithSub(r.name, `${r.date.replace('/', '年')}月`), labelCellStyle: LABEL_STYLE,
        onclick: jsCall('window.openMonthlyRankingModal', r.date),
        color: r.color, valueText: r.count
    }));
};

// ------------------------------------------
// 通算・率・連続などの個別統計（statsMap の値で並べる記録）
// ------------------------------------------

// 記録の種類 → statsMap 上の並べ替えキー
const STAT_KEY_MAP = {
    total: 'total', streak: 'streakMax', average_daily: 'avg', average_monthly: 'avg',
    active_rate: 'rate', high_volume: 'highVolumeDays', perfect_months: 'maxPerfectStreak', top3: 'top3Count'
};

const UPDATING_BADGE = ' <span class="updating-badge">🔥更新中</span>';
const periodSubHtml = (start, end, isUpdating) =>
    `<div style="font-size:10px; color:#888; font-weight:normal; line-height:1.4; margin-top:2px;">${start} -<br>${end}${isUpdating ? UPDATING_BADGE : ''}</div>`;

const renderIndividualStat = ({ type, stats }) => {
    const { statsMap, compY, compM } = stats;
    const targetKey = STAT_KEY_MAP[type];

    let list = Object.values(statsMap).filter(s =>
        type === 'streak' ? s.streakMax > 0 : type === 'perfect_months' ? s.maxPerfectStreak > 0 : true);

    if (type === 'average_daily') {
        list.forEach(s => { s.avg = s.duration > 0 ? s.total / s.duration : 0; });
    } else if (type === 'average_monthly') {
        list.forEach(s => { s.avg = s.completedDurationMonths > 0 ? s.completedTotal / s.completedDurationMonths : 0; });
    } else if (type === 'active_rate') {
        list.forEach(s => { s.rate = s.duration > 0 ? (s.activeDays / s.duration) * 100 : 0; });
    }

    list.sort((a, b) => b[targetKey] - a[targetKey]);
    list = applyTopNWithTies(list, r => r[targetKey]);

    let maxVal = list.length > 0 ? list[0][targetKey] : 0;
    let unit = '', isDecimal = false;
    if (type === 'streak') unit = '日';
    else if (type === 'average_daily' || type === 'average_monthly') isDecimal = true;
    else if (type === 'active_rate') { unit = '%'; isDecimal = true; maxVal = 100; }
    else if (type === 'high_volume' || type === 'top3') unit = '回';
    else if (type === 'perfect_months') unit = 'ヶ月';

    const subHtmlOf = (r) => {
        if (type === 'streak' && r.maxStreakStart && r.maxStreakEnd) {
            const isUpdating = (r.maxStreakEnd === state.latestValidDateStr && !r.isGraduated);
            return periodSubHtml(r.maxStreakStart, r.maxStreakEnd, isUpdating);
        }
        if (type === 'perfect_months' && r.maxPerfectStart && r.maxPerfectEnd) {
            const isUpdating = (r.maxPerfectEnd === `${compY}年${compM + 1}月` && !r.isGraduated);
            return periodSubHtml(r.maxPerfectStart, r.maxPerfectEnd, isUpdating);
        }
        return '';
    };

    return rankedRows(list, r => r[targetKey] || 0, (r, rank) => {
        const val = r[targetKey] || 0;
        const valStr = isDecimal ? val.toFixed(1) : val.toLocaleString();
        return rankRowHtml({
            rank,
            labelHtml: `<div style="font-weight:bold; line-height:1.2;">${r.name}</div>${subHtmlOf(r)}`,
            onclick: jsCall('window.openModal', r.name, 'all:all'),
            widthPct: barWidthPct(val, maxVal), color: r.color,
            valueText: `${valStr}${unit}`, valueStyle: 'width:60px'
        });
    }, r => r.duration === 0); // 在籍日数0の人は表示しない
};

// ------------------------------------------
// 種類 → レンダラ
// ------------------------------------------

const RECORD_RENDERERS = {
    group_daily_max: renderGroupDailyMax,
    group_monthly_max: renderGroupMonthlyMax,
    group_all_active: renderGroupAllActive,
    wins: renderWins,
    daily_max: renderDailyMax,
    monthly_max: renderMonthlyMax,
    monthly_wins: renderMonthlyWins
};

/**
 * 記録の種類に応じた行HTML（<tr>群）を返す。
 * 一覧にない種類は、statsMap の値で並べる個別統計として扱う。
 * @param {string} type  recordTypeSelector の値
 * @param {Object} stats recordStats.getRecordStats の戻り値
 */
export const renderRecordRows = (type, stats) => {
    const renderer = Object.hasOwn(RECORD_RENDERERS, type) ? RECORD_RENDERERS[type] : renderIndividualStat;
    return renderer({ type, stats });
};
