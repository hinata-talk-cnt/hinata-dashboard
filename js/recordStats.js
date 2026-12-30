// ==========================================
// 「記録」タブ: 統計の計算（結果は5期生以降の切替ごとにメモ化）
// ==========================================
// views.js の renderRecordPage から「重い集計」だけを分離したもの。DOMには一切触れない。
// 集計の流れ:
//   1) 対象ログの抽出と、メンバーごとの器（statsMap）の用意
//   2) ログの積み上げ（合計・活動日数・高ボリューム日・完了月合計）
//   3) 日ごとの上位3位カウント
//   4) パーフェクト月間（連続・最長）
//   5) 在籍日数（アクティブ率の分母）・連続記録・完了月数
//   6) 表示用の対象期間テキスト
import { state } from './store.js';
import { assignRanks } from './rankUi.js';
import { buildDateList, dateStrToKey, dateToKey, getCompletedMonthBoundary, pad2 } from './dateUtils.js';
import {
    FIFTH_GEN, HIGH_VOLUME_THRESHOLD, DEFAULT_RECORD_START_STR,
    SPECIAL_DAY_TIME, isSpecialDayKey, isSpecialDayStr
} from './config.js';

const ONE_DAY = 24 * 60 * 60 * 1000;

// ------------------------------------------
// 1) 対象ログとメンバーごとの器
// ------------------------------------------

/** 集計の開始日（0時）。「5期生以降」なら5期生の最も早い加入日 */
const resolveBaseMinDate = (isSince5thGen) => {
    let base = state.minDateObj;
    if (isSince5thGen) {
        const gen5Members = state.allMembers.filter(m => String(m.gen) === FIFTH_GEN);
        base = gen5Members.length > 0
            ? new Date(Math.min(...gen5Members.map(m => m.actualStartDate.getTime())))
            : new Date(DEFAULT_RECORD_START_STR);
    }
    return new Date(base.getFullYear(), base.getMonth(), base.getDate());
};

/** 集計開始日以降の通常ログ（additional 除外）。日付は数値キーで比較しDate生成を避ける */
const collectLogs = (baseMin) => {
    const baseKey = dateToKey(baseMin);
    return state.baseLogs.filter(l => dateStrToKey(l.date) >= baseKey);
};

/** 集計開始日より前に卒業したメンバーを除き、メンバーごとの集計用オブジェクトを作る */
const initStatsMap = (baseMin) => {
    const statsMap = {};
    state.allMembers.forEach(m => {
        if (m.actualEndDate < baseMin) return;
        statsMap[m.name] = {
            name: m.name, color: m.color || '#ccc',
            total: 0, activeDays: 0, streakMax: 0, currentStreak: 0, highVolumeDays: 0, perfectMonthCount: 0, top3Count: 0,
            completedTotal: 0,
            streakStart: null, streakEnd: null, maxStreakStart: null, maxStreakEnd: null,
            currentPerfectStreak: 0, maxPerfectStreak: 0, perfectStreakStart: null, maxPerfectStart: null, maxPerfectEnd: null,
            actualStartDate: m.actualStartDate, endDate: m.actualEndDate,
            firstLogDate: m.firstLogDate,
            isGraduated: !!m.gradDate, logs: {}
        };
    });
    return statsMap;
};

// ------------------------------------------
// 2) ログの積み上げ
// ------------------------------------------

/**
 * 合計・活動日数・高ボリューム日・完了月合計を積み上げる。
 * @returns {Object} メンバー名 → 「1件以上送信した日」の日付キー集合（パーフェクト月間判定用）
 */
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
    // 在籍判定の対象（statsMap に存在するメンバーを allMembers の順で）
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

        // 同率は同順位。3位以内ならカウント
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

            // その月を丸ごと在籍していなければ対象外（連続もここで途切れる）
            if (!(calcStart <= monthStart && calcEnd >= monthEnd)) {
                s.currentPerfectStreak = 0;
                return;
            }

            let isPerfect = true;
            const memberLogSet = safeLogsMap[m.name] || new Set();
            for (let d = 1; d <= daysInMonth; d++) {
                const checkKey = currY * 10000 + (currM + 1) * 100 + d;
                // 特例日は0件でもパーフェクトを剥奪しない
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

const computeDurationAndStreaks = (statsMap, baseMin, dateList, boundary) => {
    const { year: compY, month0: compM, ym0: compYM } = boundary;

    state.allMembers.forEach(m => {
        const s = statsMap[m.name];
        if (!s) return;

        const calcStart = s.actualStartDate < baseMin ? baseMin : s.actualStartDate;
        const stTime = new Date(calcStart.getFullYear(), calcStart.getMonth(), calcStart.getDate()).getTime();
        const edTime = new Date(s.endDate.getFullYear(), s.endDate.getMonth(), s.endDate.getDate()).getTime();

        s.duration = (calcStart > state.maxDateObj || edTime - stTime <= 0) ? 0 : Math.round((edTime - stTime) / ONE_DAY) + 1;

        // アクティブ率の特例補正（特例日を分母から除外）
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
                // 特例日は0件でも連続記録をリセットせず、そのまま維持する（+1はしない）
                if (isSpecialDayStr(str) && tempStreak > 0) {
                    // 何もしない（カウントを維持したまま翌日へ持ち越し）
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

const buildPeriodText = (baseMin, boundary) => {
    const { year: compY, month0: compM, isEndOfMonth } = boundary;
    const sY = baseMin.getFullYear(), sM = baseMin.getMonth() + 1, sD = pad2(baseMin.getDate());
    const eY = state.maxDateObj.getFullYear(), eM = state.maxDateObj.getMonth() + 1, eD = pad2(state.maxDateObj.getDate());
    return {
        monthly: `📅 対象期間: ${sY}年${sM}月 ～ ${compY}年${compM + 1}月${!isEndOfMonth ? ` (※当月は除外)` : ''}`,
        daily: `📅 対象期間: ${sY}/${pad2(sM)}/${sD} ～ ${eY}/${pad2(eM)}/${eD}`
    };
};

// ------------------------------------------
// 公開API
// ------------------------------------------

/** 統計を一から計算する（キャッシュなし） */
export const buildRecordStats = (isSince5thGen) => {
    const baseMin = resolveBaseMinDate(isSince5thGen);
    const boundary = getCompletedMonthBoundary(state.maxDateObj);

    const filteredLogs = collectLogs(baseMin);
    const statsMap = initStatsMap(baseMin);
    const safeLogsMap = accumulateLogs(statsMap, filteredLogs, boundary.ym0);

    const dateList = buildDateList(baseMin, state.maxDateObj);

    countTop3(statsMap, dateList);
    countPerfectMonths(statsMap, safeLogsMap, baseMin, boundary);
    computeDurationAndStreaks(statsMap, baseMin, dateList, boundary);

    return {
        isSince5thGen,
        statsMap,
        filteredLogs,
        compYM: boundary.ym0, compY: boundary.year, compM: boundary.month0,
        dateList,
        periodText: buildPeriodText(baseMin, boundary)
    };
};

let cache = null;

/** 5期生以降の切替が前回と同じならキャッシュを返し、変わっていれば再計算する */
export const getRecordStats = (isSince5thGen) => {
    if (!cache || cache.isSince5thGen !== isSince5thGen) {
        cache = buildRecordStats(isSince5thGen);
    }
    return cache;
};
