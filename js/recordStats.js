// ==========================================
// 「記録」タブ: 統計の計算（期間 × 5期生以降の切替ごとにメモ化）
// ==========================================
import { state } from './store.js';
import { assignRanks } from './rankUi.js';
import {
    buildDateList, dateStrToKey, dateToKey,
    getCompletedMonthBoundary, getPeriodRange, pad2
} from './dateUtils.js';
import {
    FIFTH_GEN, HIGH_VOLUME_THRESHOLD, DEFAULT_RECORD_START_STR,
    SPECIAL_DAY_TIME, isSpecialDayKey, isSpecialDayStr
} from './config.js';

const ONE_DAY = 24 * 60 * 60 * 1000;

// ------------------------------------------
// 期間キー（'all' | '2026' | '2026-h1' | '2026-h2'）の解釈
// ------------------------------------------

export const parseRecordPeriod = (rp) => {
    if (!rp || rp === 'all') {
        return { key: 'all', type: 'all', value: 'all', modalPeriod: 'all:all', label: '全期間' };
    }
    const m = /^(\d{4})(?:-(h1|h2))?$/.exec(String(rp));
    if (!m) {
        return { key: 'all', type: 'all', value: 'all', modalPeriod: 'all:all', label: '全期間' };
    }
    const [, y, half] = m;
    if (half === 'h1') return { key: `${y}-h1`, type: 'h1', value: y, modalPeriod: `h1:${y}`, label: `${y}年 上半期` };
    if (half === 'h2') return { key: `${y}-h2`, type: 'h2', value: y, modalPeriod: `h2:${y}`, label: `${y}年 下半期` };
    return { key: y, type: 'year', value: y, modalPeriod: `year:${y}`, label: `${y}年 年間` };
};

/** 5期生の最も早い加入日（0時正規化） */
const resolveGen5StartDate = () => {
    const gen5Members = state.allMembers.filter(m => String(m.gen) === FIFTH_GEN);
    const base = gen5Members.length > 0
        ? new Date(Math.min(...gen5Members.map(m => m.actualStartDate.getTime())))
        : new Date(DEFAULT_RECORD_START_STR);
    return new Date(base.getFullYear(), base.getMonth(), base.getDate());
};

/** 指定期間の実データ上の開始日(0時)〜終了日(23:59:59.999) */
const resolvePeriodBounds = (periodInfo) => {
    const dataMin = new Date(state.minDateObj.getFullYear(), state.minDateObj.getMonth(), state.minDateObj.getDate());
    const dataMax = new Date(state.maxDateObj.getFullYear(), state.maxDateObj.getMonth(), state.maxDateObj.getDate(), 23, 59, 59, 999);

    const range = getPeriodRange({ type: periodInfo.type, value: periodInfo.value });
    if (!range || range.invalid) {
        return { periodMin: dataMin, periodMax: dataMax };
    }

    const periodMin = range.start > dataMin
        ? new Date(range.start.getFullYear(), range.start.getMonth(), range.start.getDate())
        : dataMin;
    const periodMax = range.end < dataMax ? range.end : dataMax;
    return { periodMin, periodMax };
};

/** 指定期間で「五期生開始以降で比較」チェックボックスが意味を持つか */
export const canCompareSince5thGen = (periodKey = 'all') => {
    if (!state.minDateObj || !state.maxDateObj) return true;
    const { periodMin, periodMax } = resolvePeriodBounds(parseRecordPeriod(periodKey));
    const gen5Start = resolveGen5StartDate();
    return periodMin < gen5Start && gen5Start <= periodMax;
};

// ------------------------------------------
// 1) 対象ログとメンバーごとの器
// ------------------------------------------

const collectLogs = (baseMin, baseMax) => {
    const minKey = dateToKey(baseMin);
    const maxKey = dateToKey(baseMax);
    return state.baseLogs.filter(l => {
        const k = dateStrToKey(l.date);
        return k >= minKey && k <= maxKey;
    });
};

const initStatsMap = (baseMin, baseMax) => {
    const statsMap = {};
    state.allMembers.forEach(m => {
        if (m.actualEndDate < baseMin || m.actualStartDate > baseMax) return;
        const clampedEnd = m.actualEndDate < baseMax ? m.actualEndDate : baseMax;
        statsMap[m.name] = {
            name: m.name, color: m.color || '#ccc',
            total: 0, activeDays: 0, streakMax: 0, currentStreak: 0, highVolumeDays: 0, perfectMonthCount: 0, top3Count: 0,
            completedTotal: 0,
            streakStart: null, streakEnd: null, maxStreakStart: null, maxStreakEnd: null,
            currentPerfectStreak: 0, maxPerfectStreak: 0, perfectStreakStart: null, maxPerfectStart: null, maxPerfectEnd: null,
            actualStartDate: m.actualStartDate, endDate: clampedEnd,
            firstLogDate: m.firstLogDate,
            isGraduated: !!m.gradDate, logs: {}
        };
    });
    return statsMap;
};

// ------------------------------------------
// 2) ログの積み上げ
// ------------------------------------------

const accumulateLogs = (statsMap, filteredLogs, compYM) => {
    const safeLogsMap = {};
    filteredLogs.forEach(l => {
        const s = statsMap[l.name];
        if (!s) return;
        const count = Number(l.count) || 0;
        s.logs[l.date] = count;
        s.total += count;
        if (count > 0) {
            s.activeDays++;
            if (count >= HIGH_VOLUME_THRESHOLD) s.highVolumeDays++;
        }

        const parts = l.date.split('/');
        if (parts.length === 3) {
            const y = Number(parts[0]), m = Number(parts[1]), d = Number(parts[2]);
            const ymNum = y * 100 + (m - 1);
            if (ymNum <= compYM) s.completedTotal += count;

            const key = y * 10000 + m * 100 + d;
            if (!safeLogsMap[l.name]) safeLogsMap[l.name] = new Set();
            if (count > 0) safeLogsMap[l.name].add(key);
        }
    });
    return safeLogsMap;
};

// ------------------------------------------
// 3) 日ごとの上位3位カウント
// ------------------------------------------

const countTop3 = (statsMap, dateList) => {
    const members = state.allMembers.filter(m => statsMap[m.name]);

    dateList.forEach(({ str, date }) => {
        const dailyRank = [];
        members.forEach(m => {
            const s = statsMap[m.name];
            if (date < s.actualStartDate || date > s.endDate) return;
            const count = s.logs[str] || 0;
            if (count > 0) dailyRank.push({ name: m.name, count });
        });
        dailyRank.sort((a, b) => b.count - a.count);

        const ranks = assignRanks(dailyRank);
        dailyRank.forEach((r, idx) => {
            if (ranks[idx] <= 3) statsMap[r.name].top3Count++;
        });
    });
};

// ------------------------------------------
// 4) パーフェクト月間
// ------------------------------------------

const countPerfectMonths = (statsMap, safeLogsMap, baseMin, boundary) => {
    const { year: compY, month0: compM } = boundary;
    let currY = baseMin.getFullYear(), currM = baseMin.getMonth();

    while (currY < compY || (currY === compY && currM <= compM)) {
        const daysInMonth = new Date(currY, currM + 1, 0).getDate();
        const monthStart = new Date(currY, currM, 1);
        const monthEnd = new Date(currY, currM, daysInMonth); monthEnd.setHours(23, 59, 59, 999);
        const currentMonthStr = `${currY}年${currM + 1}月`;

        state.allMembers.forEach(m => {
            const s = statsMap[m.name];
            if (!s) return;

            const calcStartRaw = s.actualStartDate < baseMin ? baseMin : s.actualStartDate;
            const calcStart = new Date(calcStartRaw.getFullYear(), calcStartRaw.getMonth(), calcStartRaw.getDate());
            const calcEnd = new Date(s.endDate.getFullYear(), s.endDate.getMonth(), s.endDate.getDate());
            calcEnd.setHours(23, 59, 59, 999);

            if (!(calcStart <= monthStart && calcEnd >= monthEnd)) {
                s.currentPerfectStreak = 0;
                return;
            }

            let isPerfect = true;
            const memberLogSet = safeLogsMap[m.name] || new Set();
            for (let d = 1; d <= daysInMonth; d++) {
                const checkKey = currY * 10000 + (currM + 1) * 100 + d;
                if (!memberLogSet.has(checkKey) && !isSpecialDayKey(checkKey)) {
                    isPerfect = false; break;
                }
            }

            if (isPerfect) {
                s.perfectMonthCount++;
                if (s.currentPerfectStreak === 0) s.perfectStreakStart = currentMonthStr;
                s.currentPerfectStreak++;
                if (s.currentPerfectStreak >= s.maxPerfectStreak) {
                    s.maxPerfectStreak = s.currentPerfectStreak;
                    s.maxPerfectStart = s.perfectStreakStart;
                    s.maxPerfectEnd = currentMonthStr;
                }
            } else {
                s.currentPerfectStreak = 0;
            }
        });
        currM++; if (currM > 11) { currM = 0; currY++; }
    }
};

// ------------------------------------------
// 5) 在籍日数・連続記録・完了月数
// ------------------------------------------

const computeDurationAndStreaks = (statsMap, baseMin, baseMax, dateList, boundary) => {
    const { year: compY, month0: compM, ym0: compYM } = boundary;

    state.allMembers.forEach(m => {
        const s = statsMap[m.name];
        if (!s) return;

        const calcStart = s.actualStartDate < baseMin ? baseMin : s.actualStartDate;
        const stTime = new Date(calcStart.getFullYear(), calcStart.getMonth(), calcStart.getDate()).getTime();
        const edTime = new Date(s.endDate.getFullYear(), s.endDate.getMonth(), s.endDate.getDate()).getTime();

        s.duration = (calcStart > baseMax || edTime < stTime) ? 0 : Math.round((edTime - stTime) / ONE_DAY) + 1;

        // アクティブ率の特例補正（選択期間かつ在籍期間に特例日が含まれる場合のみ分母から除外）
        if (stTime <= SPECIAL_DAY_TIME && SPECIAL_DAY_TIME <= edTime && s.duration > 0) {
            s.duration -= 1;
        }

        // 完了月ベースの在籍月数
        let effEndY = s.endDate.getFullYear(), effEndM = s.endDate.getMonth();
        if (effEndY * 100 + effEndM > compYM) { effEndY = compY; effEndM = compM; }
        const startY = calcStart.getFullYear(), startM = calcStart.getMonth();
        s.completedDurationMonths = (effEndY * 100 + effEndM) >= (startY * 100 + startM)
            ? (effEndY - startY) * 12 + (effEndM - startM) + 1 : 0;

        // 連続記録（最長）
        let tempStreak = 0, streakStart = null;
        dateList.forEach(({ str, date }) => {
            if (date < calcStart || date > s.endDate) { tempStreak = 0; streakStart = null; return; }

            if ((s.logs[str] || 0) > 0) {
                if (tempStreak === 0) streakStart = str;
                tempStreak++;
                if (tempStreak > s.streakMax) {
                    s.streakMax = tempStreak; s.maxStreakStart = streakStart; s.maxStreakEnd = str;
                }
            } else {
                if (isSpecialDayStr(str) && tempStreak > 0) {
                    // 特例日はカウントを維持したまま翌日へ持ち越し
                } else {
                    tempStreak = 0; streakStart = null;
                }
            }
        });
    });
};

// ------------------------------------------
// 6) 表示用の対象期間テキスト
// ------------------------------------------

const buildPeriodText = (baseMin, baseMax, boundary) => {
    const { year: compY, month0: compM, ym0: compYM, isEndOfMonth } = boundary;
    const sY = baseMin.getFullYear(), sM = baseMin.getMonth() + 1, sD = pad2(baseMin.getDate());
    const eY = baseMax.getFullYear(), eM = baseMax.getMonth() + 1, eD = pad2(baseMax.getDate());
    const startYM = sY * 100 + (sM - 1);

    return {
        monthly: compYM < startYM
            ? `📅 対象期間: 完了月なし (※当月は除外)`
            : `📅 対象期間: ${sY}年${sM}月 ～ ${compY}年${compM + 1}月${!isEndOfMonth ? ` (※当月は除外)` : ''}`,
        daily: `📅 対象期間: ${sY}/${pad2(sM)}/${sD} ～ ${eY}/${pad2(eM)}/${eD}`
    };
};

// ------------------------------------------
// 公開API
// ------------------------------------------

export const buildRecordStats = (isSince5thGen, periodKey = 'all') => {
    const periodInfo = parseRecordPeriod(periodKey);
    const { periodMin, periodMax } = resolvePeriodBounds(periodInfo);

    const gen5Start = resolveGen5StartDate();
    const effective5th = !!(isSince5thGen && periodMin < gen5Start && gen5Start <= periodMax);
    const baseMin = effective5th ? gen5Start : periodMin;
    const baseMax = periodMax;

    const boundary = getCompletedMonthBoundary(baseMax);
    const latestBoundary = getCompletedMonthBoundary(state.maxDateObj);

    const filteredLogs = collectLogs(baseMin, baseMax);
    const statsMap = initStatsMap(baseMin, baseMax);
    const safeLogsMap = accumulateLogs(statsMap, filteredLogs, boundary.ym0);

    const dateList = buildDateList(baseMin, baseMax);

    countTop3(statsMap, dateList);
    countPerfectMonths(statsMap, safeLogsMap, baseMin, boundary);
    computeDurationAndStreaks(statsMap, baseMin, baseMax, dateList, boundary);

    return {
        isSince5thGen: effective5th,
        periodKey: periodInfo.key,
        periodLabel: periodInfo.label,
        modalPeriod: periodInfo.modalPeriod,
        includesSpecialDay: baseMin.getTime() <= SPECIAL_DAY_TIME && SPECIAL_DAY_TIME <= baseMax.getTime(),
        latestCompletedMonthStr: `${latestBoundary.year}年${latestBoundary.month0 + 1}月`,
        statsMap,
        filteredLogs,
        compYM: boundary.ym0, compY: boundary.year, compM: boundary.month0,
        dateList,
        periodText: buildPeriodText(baseMin, baseMax, boundary)
    };
};

let cacheMap = new Map();
let cachedLogsRef = null;

/** 期間と5期生以降の切替の組み合わせごとに結果をキャッシュする */
export const getRecordStats = (isSince5thGen, periodKey = 'all') => {
    if (cachedLogsRef !== state.baseLogs) {
        cacheMap.clear();
        cachedLogsRef = state.baseLogs;
    }
    const effective5th = !!(isSince5thGen && canCompareSince5thGen(periodKey));
    const cacheKey = `${periodKey}|${effective5th ? '1' : '0'}`;
    if (!cacheMap.has(cacheKey)) {
        cacheMap.set(cacheKey, buildRecordStats(effective5th, periodKey));
    }
    return cacheMap.get(cacheKey);
};