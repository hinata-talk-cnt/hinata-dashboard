import { state } from './store.js';
import { makePeriodMatcher, getCompletedMonthBoundary, pad2 } from './dateUtils.js';
import { ADD_DATA_PERIOD_VALUES, isAddDataTarget } from './config.js';
import { assignRanks, barWidthPct, jsCall, rankRowHtml, rankTableHtml, LABEL_STYLE_BOLD } from './rankUi.js';

const ONE_DAY = 24 * 60 * 60 * 1000;

// ==================================================
// 月間・日間ランキングモーダル
// ==================================================

/**
 * ランキング（件数の降順）を「dailyModal」に表示する共通処理。
 * 各行をクリックすると、その人の詳細モーダルが ymStr の月で開く。
 * @param {string} title - モーダルのタイトル
 * @param {Array<{name:string,count:number,color:string}>} ranking - 降順に並んだランキング
 * @param {string} ymStr - 行クリック時に開く詳細モーダルの月 ("YYYY/MM")
 */
const showRankingModal = (title, ranking, ymStr) => {
    const max = ranking.length > 0 ? ranking[0].count : 0;
    const ranks = assignRanks(ranking);
    const rows = ranking.map((r, i) => rankRowHtml({
        rank: ranks[i],
        rankColWidth: 50,
        labelHtml: r.name,
        labelCellStyle: LABEL_STYLE_BOLD,
        onclick: jsCall('window.openModal', r.name, `month:${ymStr}`),
        widthPct: barWidthPct(r.count, max), // 1位を100%としたバーの幅
        color: r.color,
        valueText: r.count
    }));

    document.getElementById('dailyModalTitle').innerText = title;
    document.getElementById('dailyRankingArea').innerHTML = rankTableHtml(rows);

    document.getElementById('modalOverlay').style.display = 'block';
    document.getElementById('dailyModal').style.display = 'block';
};

/**
 * 月間ランキングモーダルを開く関数
 * 指定された年月のメンバー別送信数を集計し、ランキング形式で表示
 * @param {string} ym - "YYYY/MM" 形式の年月文字列
 */
export const openMonthlyRankingModal = (ym) => {
    // 背景のスクロールを固定してモーダルに集中
    document.body.classList.add('no-scroll');

    const [year, month] = ym.split('/').map(Number);
    const inMonth = makePeriodMatcher({ type: 'month', value: ym });
    const memberTotals = {};

    // 対象月のデータをメンバーごとに合算
    state.baseLogs.forEach(l => {
        if (inMonth(l.date)) {
            memberTotals[l.name] = (memberTotals[l.name] || 0) + (Number(l.count) || 0);
        }
    });

    // 降順にソートして配列化
    const ranking = Object.entries(memberTotals)
        .map(([name, count]) => ({ name, count, color: state.memberMap[name]?.color || '#ccc' }))
        .sort((a, b) => b.count - a.count);

    showRankingModal(`${year}年${month}月のランキング`, ranking, `${year}/${pad2(month)}`);
};

/**
 * 日間ランキングモーダルを開く関数
 * 指定された日のメンバー別送信数をランキング形式で表示
 * @param {string} dateStr - "YYYY/MM/DD" 形式の日付文字列
 */
export const openDailyRankingModal = (dateStr) => {
    document.body.classList.add('no-scroll');

    // 該当日のログだけを抽出し、降順ソート（送信数0の人は除外）
    const ranking = state.baseLogs
        .filter(l => l.date === dateStr)
        .map(l => ({ name: l.name, count: Number(l.count) || 0, color: state.memberMap[l.name]?.color || '#ccc' }))
        .filter(r => r.count > 0)
        .sort((a, b) => b.count - a.count);

    showRankingModal(`${dateStr} のランキング`, ranking, dateStr.split('/').slice(0, 2).join('/'));
};

// ==================================================
// メンバー個別の詳細モーダル
// ==================================================

/**
 * メンバー個別の詳細モーダルを開く関数
 * グラフ用のプルダウン（選択可能な期間）を動的に生成し、描画処理を呼び出し
 * @param {string} name - メンバー名
 * @param {string|null} preferredPeriod - 初期選択させたい期間（例: 'month:2024/01'）
 */
export const openModal = (name, preferredPeriod = null) => {
    if (!state.memberMap[name]) return;
    document.body.classList.add('no-scroll');
    state.currentModalMember = name;

    // ランキングモーダルから遷移してきた場合を考慮し、他のモーダルを隠す
    document.getElementById('dailyModal').style.display = 'none';
    document.getElementById('modalOverlay').style.display = 'block';
    document.getElementById('modal').style.display = 'block';
    document.getElementById('modalName').innerText = name;

    // 「全データ（追加データを含む）」チェックは対象メンバーにだけ表示する
    const addDataWrap = document.getElementById('modalAddDataWrap');
    const addDataChk = document.getElementById('modalIncludeAddData');
    const memberInfo = state.memberMap[name];
    if (addDataWrap && addDataChk && memberInfo) {
        if (isAddDataTarget(memberInfo)) {
            addDataWrap.style.display = 'block';
        } else {
            addDataWrap.style.display = 'none';
            addDataChk.checked = false;
        }
    }

    buildPeriodSelector(name);

    // 初期選択値の決定
    let def = preferredPeriod;
    if (!def) {
        if (['day', 'month'].includes(state.currentFilter.type)) {
            const p = state.currentFilter.value.split('/').map(Number);
            def = `month:${p[0]}/${pad2(p[1])}`;
        } else {
            def = state.currentFilter.type === 'all' ? 'all:all' : `${state.currentFilter.type}:${state.currentFilter.value}`;
        }
    }

    const mSel = document.getElementById('modalPeriodSelector');
    mSel.value = Array.from(mSel.options).some(o => o.value === def) ? def : mSel.options[0].value;

    // データ描画を実行
    updateModalContent();
};

/**
 * そのメンバーがデータを持つ期間（月・年・半期）を抽出し、モーダル内の期間プルダウンを作り直す
 */
const buildPeriodSelector = (name) => {
    const stats = { months: new Map(), years: new Set(), h1: new Set(), h2: new Set() };

    // 追加データ（additional）の月も選択肢には含める（表示/非表示は updateModalContent が切り替える）
    state.allLogs.forEach(l => {
        if (l.name !== name) return;
        const c = Number(l.count) || 0;
        if (c > 0) {
            const p = l.date.split('/').map(Number);
            const ymKey = `${p[0]}/${pad2(p[1])}`;
            stats.months.set(ymKey, (stats.months.get(ymKey) || 0) + c);
            stats.years.add(p[0]);
            p[1] <= 6 ? stats.h1.add(p[0]) : stats.h2.add(p[0]);
        }
    });

    const mSel = document.getElementById('modalPeriodSelector');
    mSel.innerHTML = "";
    mSel.appendChild(new Option('全期間', 'all:all'));

    // 月単位の選択肢を新しい順に追加（"YYYY/MM" はゼロ埋めなので文字列比較で並ぶ）
    Array.from(stats.months.keys()).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0)).forEach(ym => {
        mSel.appendChild(new Option(`${ym.replace('/', '年')}月`, `month:${ym}`));
    });

    // 年単位・半期単位の選択肢を追加
    Array.from(stats.years).sort().reverse().forEach(y => {
        mSel.appendChild(new Option(`--- ${y}年 記録 ---`, `disabled`)).disabled = true;
        mSel.appendChild(new Option(`${y}年 年間`, `year:${y}`));
        if (stats.h1.has(y)) mSel.appendChild(new Option(`${y}年 上半期`, `h1:${y}`));
        if (stats.h2.has(y)) mSel.appendChild(new Option(`${y}年 下半期`, `h2:${y}`));
    });
};

// --------------------------------------------------
// 統計の算出（updateModalContent の部品）
// --------------------------------------------------

/** 指定月の日次データ（日ごとの件数）を、加入前・卒業後の空白を削った範囲で系列化する */
const buildDailySeries = (name, member, year, month, includeAddData, matches) => {
    const daysInMonth = new Date(year, month, 0).getDate();
    const logMap = {};

    state.allLogs.forEach(l => {
        if (l.name !== name) return;
        if (l.additional && !includeAddData) return;
        if (matches(l.date)) {
            logMap[Number(l.date.split('/')[2])] = Number(l.count) || 0;
        }
    });

    // 加入前や卒業後の不要な空白期間を削るための境界値計算
    const pStart = new Date(year, month - 1, 1);
    const pEnd = new Date(year, month, 0);
    pEnd.setHours(23, 59, 59);

    let startDay = (member.actualStartDate.getFullYear() === year && member.actualStartDate.getMonth() + 1 === month)
        ? member.actualStartDate.getDate() : 1;
    let endDay = (member.actualEndDate.getFullYear() === year && member.actualEndDate.getMonth() + 1 === month)
        ? member.actualEndDate.getDate() : daysInMonth;

    if (startDay > endDay || member.actualStartDate > pEnd || member.actualEndDate < pStart) {
        startDay = 1;
        endDay = daysInMonth;
    }

    const series = { labels: [], bars: [], lines: [], rawTargets: [], sum: 0, max: 0 };
    for (let d = startDay; d <= endDay; d++) {
        const count = logMap[d] || 0;
        series.sum += count;
        if (count > series.max) series.max = count;

        series.labels.push(`${d}日`);
        series.bars.push(count);
        series.lines.push(series.sum);
        series.rawTargets.push(`${year}/${pad2(month)}/${pad2(d)}`);
    }
    return series;
};

/** 期間内のログを月ごとに合算した Map（キー: "YYYY/MM"） */
const sumByMonth = (name, includeAddData, matches) => {
    const mSum = new Map();
    state.allLogs.forEach(l => {
        if (l.name !== name) return;
        if (l.additional && !includeAddData) return;
        if (matches(l.date)) {
            const p = l.date.split('/').map(Number);
            const ym = `${p[0]}/${pad2(p[1])}`;
            mSum.set(ym, (mSum.get(ym) || 0) + (Number(l.count) || 0));
        }
    });
    return mSum;
};

/** 月次データ（月ごとの件数）を新しい月が後ろに来るよう系列化する */
const buildMonthlySeries = (mSum) => {
    const series = { labels: [], bars: [], lines: [], rawTargets: [], sum: 0, max: 0 };
    Array.from(mSum.keys()).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).forEach(ym => {
        const c = mSum.get(ym);
        series.sum += c;
        if (c > series.max) series.max = c;
        series.labels.push(ym);
        series.bars.push(c);
        series.lines.push(series.sum);
        series.rawTargets.push(ym);
    });
    return series;
};

const ONGOING_NOTE_STYLE = 'font-size:10px; color:#888; font-weight:normal; white-space:nowrap; margin-top:2px;';
const withNote = (val, note) =>
    `<div style="display:flex; flex-direction:column; align-items:center; justify-content:center; line-height:1.2;">
                       <span>${val}</span><span style="${ONGOING_NOTE_STYLE}">${note}</span>
                   </div>`;

/** 月間平均の表示HTML。進行中の当月は平均から除外する */
const buildMonthlyAvgHtml = (mSum, barCount, sum) => {
    const compYMStr = getCompletedMonthBoundary(state.maxDateObj).ymStr;

    let completedSum = 0;
    let completedCount = 0;
    let hasOngoingMonth = false;

    Array.from(mSum.keys()).forEach(ym => {
        if (ym <= compYMStr) {
            completedSum += mSum.get(ym);
            completedCount++;
        } else {
            hasOngoingMonth = true;
        }
    });

    if (completedCount > 0) {
        const val = (completedSum / completedCount).toFixed(1);
        return hasOngoingMonth ? withNote(val, '※当月は算出外') : val;
    }
    const val = barCount ? (sum / barCount).toFixed(1) : "0.0";
    return hasOngoingMonth ? withNote(val, '※進行中の当月を含む') : val;
};

/** 年・半期・全期間における、そのメンバーの在籍日数（1日平均の分母）。最低1日 */
const countActiveDays = (type, value, member) => {
    let pStart = state.minDateObj, pEnd = state.maxDateObj;
    if (type === 'year') { pStart = new Date(value, 0, 1); pEnd = new Date(value, 11, 31); }
    else if (type === 'h1') { pStart = new Date(value, 0, 1); pEnd = new Date(value, 5, 30); }
    else if (type === 'h2') { pStart = new Date(value, 6, 1); pEnd = new Date(value, 11, 31); }

    const actualStart = pStart > member.actualStartDate ? pStart : member.actualStartDate;
    const actualEnd = pEnd < member.actualEndDate ? pEnd : member.actualEndDate;
    if (actualStart > actualEnd) return 1;

    const stTime = new Date(actualStart.getFullYear(), actualStart.getMonth(), actualStart.getDate()).getTime();
    const edTime = new Date(actualEnd.getFullYear(), actualEnd.getMonth(), actualEnd.getDate()).getTime();
    return Math.max(1, Math.round((edTime - stTime) / ONE_DAY) + 1);
};

// --------------------------------------------------
// グラフ設定
// --------------------------------------------------

const buildPersonalChartConfig = ({ type, member, series, isMobile }) => {
    const accentColor = '#FF9F43';
    const { labels, bars, lines, rawTargets } = series;
    return {
        type: 'bar',
        data: {
            labels,
            datasets: [
                { type: 'line', label: '累計', data: lines, borderColor: accentColor, backgroundColor: accentColor, pointBackgroundColor: accentColor, pointRadius: 4, borderWidth: 3, yAxisID: 'y1', tension: 0.1, order: 0 },
                { type: 'bar', label: (type === 'month' ? '日次' : '月次'), data: bars, backgroundColor: member.color + '99', borderColor: member.color, borderWidth: 1, yAxisID: 'y', order: 1 }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            scales: {
                x: {
                    ticks: {
                        autoSkip: isMobile,
                        maxTicksLimit: isMobile ? 15 : undefined,
                        maxRotation: 45,
                        minRotation: 45,
                        font: { size: 10 }
                    }
                },
                y: { position: 'left', beginAtZero: true, ticks: { precision: 0, maxTicksLimit: 6 } },
                y1: { position: 'right', beginAtZero: true, grid: { drawOnChartArea: false }, ticks: { precision: 0, maxTicksLimit: 6 } }
            },
            onClick: (e, elements) => {
                if (elements.length > 0) {
                    const index = elements[0].index;
                    const targetValue = rawTargets[index];

                    if (type === 'month') {
                        closeModal();
                        window.selectPeriod('day', targetValue);
                    } else {
                        const mSel = document.getElementById('modalPeriodSelector');
                        const newVal = `month:${targetValue}`;
                        if (Array.from(mSel.options).some(o => o.value === newVal)) {
                            mSel.value = newVal;
                            updateModalContent();
                        }
                    }
                }
            },
            onHover: (event, chartElement) => {
                if (event.native?.target) {
                    event.native.target.style.cursor = chartElement[0] ? 'pointer' : 'default';
                }
            },
            plugins: { legend: { labels: { usePointStyle: true, boxWidth: 10 } } }
        }
    };
};

// --------------------------------------------------
// 詳細モーダルの内容更新
// --------------------------------------------------

/**
 * メンバー詳細モーダル内のコンテンツ（統計情報とグラフ）を更新する関数
 * プルダウンの選択が変更された際にも呼ばれる
 */
export const updateModalContent = () => {
    const name = state.currentModalMember;
    const mSel = document.getElementById('modalPeriodSelector');
    const includeAddData = document.getElementById('modalIncludeAddData')?.checked || false;

    // 追加データの月は、チェックが入っている間だけ選択可能にする
    Array.from(mSel.options).forEach(opt => {
        if (ADD_DATA_PERIOD_VALUES.includes(opt.value)) {
            opt.style.display = includeAddData ? '' : 'none';
            opt.disabled = !includeAddData;
        }
    });

    if (mSel.options[mSel.selectedIndex]?.disabled) {
        mSel.value = 'all:all';
    }

    const [type, value] = mSel.value.split(':');
    const matches = makePeriodMatcher({ type, value });
    const member = state.memberMap[name];
    const statsRow = document.getElementById('modalStatsRow');

    let series;

    // --------------------------------------------------
    // A. 「月」が選択されている場合：日ごとのデータを集計（日次グラフ）
    // --------------------------------------------------
    if (type === 'month') {
        const [yStr, mStr] = value.split('/');
        series = buildDailySeries(name, member, Number(yStr), Number(mStr), includeAddData, matches);

        document.getElementById('mMaxLabel').innerText = "1日最高";
        if (window.innerWidth > 768) statsRow.style.gridTemplateColumns = "repeat(3, 1fr)";
        document.getElementById('mAvgBox1').style.display = "none";
        document.getElementById('mAvgBox2').style.display = "block";
        document.getElementById('mTotal').innerText = series.sum.toLocaleString();
        document.getElementById('mMax').innerText = series.max.toLocaleString();
        document.getElementById('mAvg2').innerText = series.bars.length ? (series.sum / series.bars.length).toFixed(1) : "0.0";

    // --------------------------------------------------
    // B. 年・半期・全期間が選択されている場合：月ごとのデータを集計（月次グラフ）
    // --------------------------------------------------
    } else {
        const mSum = sumByMonth(name, includeAddData, matches);
        series = buildMonthlySeries(mSum);

        document.getElementById('mMaxLabel').innerText = "月間最高";
        if (window.innerWidth > 768) statsRow.style.gridTemplateColumns = "repeat(4, 1fr)";
        document.getElementById('mAvgBox1').style.display = "block";
        document.getElementById('mAvgBox2').style.display = "block";

        const avg1Html = buildMonthlyAvgHtml(mSum, series.bars.length, series.sum);
        const activeDaysInPeriod = countActiveDays(type, value, member);

        document.getElementById('mTotal').innerText = series.sum.toLocaleString();
        document.getElementById('mMax').innerText = series.max.toLocaleString();
        document.getElementById('mAvg1').innerHTML = avg1Html;
        document.getElementById('mAvg2').innerText = (series.sum / activeDaysInPeriod).toFixed(1);
    }

    // --------------------------------------------------
    // Chart.js によるグラフ描画
    // --------------------------------------------------
    // 選んだ期間にデータが無ければ、「全期間」に戻して描き直す
    if (series.sum === 0 && document.getElementById('modalPeriodSelector').value !== 'all:all') {
        const sel = document.getElementById('modalPeriodSelector');
        if (Array.from(sel.options).some(o => o.value === 'all:all')) {
            sel.value = 'all:all';
            return updateModalContent();
        }
    }

    if (state.chartInstance) state.chartInstance.destroy();

    const isMobile = window.innerWidth <= 768;
    state.chartInstance = new Chart(
        document.getElementById('personalChart').getContext('2d'),
        buildPersonalChartConfig({ type, member, series, isMobile })
    );
};

/**
 * 全てのモーダルと背景のオーバーレイを閉じ、スクロールロックを解除する関数
 */
export const closeModal = () => {
    document.body.classList.remove('no-scroll');
    document.getElementById('modalOverlay').style.display = 'none';
    document.getElementById('modal').style.display = 'none';
    document.getElementById('dailyModal').style.display = 'none';
};

/**
 * モーダル内の期間プルダウンを前後に切り替える関数
 * @param {number} direction - 1: 古い期間へ, -1: 新しい期間へ
 */
export const shiftModalPeriod = (direction) => {
    const select = document.getElementById('modalPeriodSelector');
    let newIndex = select.selectedIndex + direction;

    // disabledな選択肢（見出し部分など）はスキップ
    while (newIndex >= 0 && newIndex < select.options.length && select.options[newIndex].disabled) {
        newIndex += direction;
    }

    if (newIndex >= 0 && newIndex < select.options.length) {
        select.selectedIndex = newIndex;
        updateModalContent();
    }
};
