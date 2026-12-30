// ==========================================
// グループ全体推移（月間ビューのポップアップ）
// ==========================================
// views.js から分離。以下を担当する。
//  - 月間データから日別集計・トップ回数を作る（buildGroupSummary: 純粋関数）
//  - ポップアップのテーブル/タイトル/矢印ボタン/トップ回数エリアの更新（updateGroupSummary）
//  - ポップアップの開閉・グラフ描画・月移動（window.* に登録: index.html の onclick から呼ばれるため）
import { state } from './store.js';
import { parseDateStr, buildDateList } from './dateUtils.js';

// ------------------------------------------
// 状態
// ------------------------------------------
let groupChartInstance = null; // Chart.js のインスタンス（再描画時の破棄用）
let groupSummaryData = null;   // 現在表示中の月のグラフ用データ（月間ビュー以外では null）

// 検証スクリプト等との互換のため、window にも同じ値を反映しておく
const setGroupSummaryData = (data) => {
    groupSummaryData = data;
    window.groupSummaryChartData = data;
};
setGroupSummaryData(null);

// ------------------------------------------
// データ生成（DOMに触れない）
// ------------------------------------------

/**
 * 期間内のログから、日別の合計・その日のトップ・トップ回数を集計する。
 * 歯抜けの日付（0件の日）は補完して連続した日付にする。
 * @param {Array} filteredLogs - 期間内（additional 除外済み）のログ
 * @returns {null | {rows, labels, values, cumulative, topCounts}} データが無ければ null
 */
export const buildGroupSummary = (filteredLogs) => {
    const logDates = [...new Set(filteredLogs.map(l => l.date))].sort();
    if (logDates.length === 0) return null;

    const dates = buildDateList(parseDateStr(logDates[0]), parseDateStr(logDates[logDates.length - 1])).map(x => x.str);

    const dailyData = {};
    filteredLogs.forEach(l => {
        if (!dailyData[l.date]) dailyData[l.date] = { total: 0, members: {} };
        const c = Number(l.count) || 0;
        dailyData[l.date].total += c;
        dailyData[l.date].members[l.name] = (dailyData[l.date].members[l.name] || 0) + c;
    });

    const rows = [];
    const labels = [];
    const values = [];
    const cumulative = [];
    const topCounts = {};
    let cumulativeTotal = 0;

    dates.forEach(date => {
        // データが存在しない日（29日など）は 0件の空オブジェクトを割り当てる
        const data = dailyData[date] || { total: 0, members: {} };
        cumulativeTotal += data.total;

        let topMembers = [];
        let maxCount = 0;
        for (const [name, count] of Object.entries(data.members)) {
            // 0件のメンバーは計算から完全に除外
            if (count === 0) continue;
            if (count > maxCount) {
                maxCount = count;
                topMembers = [name];
            } else if (count === maxCount) {
                topMembers.push(name);
            }
        }
        topMembers.forEach(name => { topCounts[name] = (topCounts[name] || 0) + 1; });

        rows.push({ date, total: data.total, topMembers, maxCount });
        labels.push(date.split('/').pop() + '日');
        values.push(data.total);
        cumulative.push(cumulativeTotal);
    });

    return { rows, labels, values, cumulative, topCounts };
};

// ------------------------------------------
// ポップアップ内容の更新（renderRankingView から呼ばれる）
// ------------------------------------------

const rowHtml = ({ date, total, topMembers, maxCount }) => {
    const topMemberStr = topMembers.length > 0 ? topMembers.join('・') : '-';
    // 誰も送信しなかった日は「(0件)」という表記自体を消す
    const maxCountDisplay = maxCount > 0 ? `(${maxCount}件)` : '';
    return `
                <tr style="border-bottom: 1px solid #eee;">
                    <td style="padding: 10px 8px;">${date}</td>
                    <td style="padding: 10px 8px; font-weight: bold; color: #4b89dc;">${total}</td>
                    <td style="padding: 10px 8px; font-size: 0.9em;">
                        ${topMemberStr} <span style="color:#888; font-size:0.8em; margin-left: 4px;">${maxCountDisplay}</span>
                    </td>
                </tr>
            `;
};

/** メイン画面の矢印ボタンの有効/無効を、ポップアップ側の矢印ボタンの見た目に同期する */
const syncModalNavButton = (mainId, modalId) => {
    const mainBtn = document.getElementById(mainId);
    const modalBtn = document.getElementById(modalId);
    if (!mainBtn || !modalBtn) return;
    // メイン画面のボタンが無効化、または非表示になっているかを判定
    const isDisabled = mainBtn.disabled || mainBtn.style.visibility === 'hidden' || mainBtn.style.display === 'none';
    modalBtn.style.opacity = isDisabled ? '0.2' : '1';
    modalBtn.style.pointerEvents = isDisabled ? 'none' : 'auto';
};

const renderTopCounts = (topCounts) => {
    const area = document.getElementById('groupSummaryTopCountsArea');
    if (!area) return;
    // 回数が多い順にソート
    const sortedTops = Object.entries(topCounts).sort((a, b) => b[1] - a[1]);
    if (sortedTops.length === 0) {
        area.style.display = 'none';
        return;
    }
    let html = '<div style="font-weight: bold; border-bottom: 1px solid #ddd; padding-bottom: 5px; margin-bottom: 8px;">🥇 月間トップ回数</div>';
    html += '<div style="display: flex; flex-wrap: wrap; gap: 8px;">';
    sortedTops.forEach(([name, count]) => {
        html += `<span style="background: #f0f4f8; padding: 4px 8px; border-radius: 4px; border: 1px solid #e1e8ed;">${name}: <strong>${count}回</strong></span>`;
    });
    html += '</div>';
    area.innerHTML = html;
    area.style.display = 'block';
};

/**
 * 月間ビューならポップアップの中身とグラフ用データを更新し、それ以外ならトリガーを隠す。
 * @param {Array} filteredLogs - 期間内（additional 除外済み）のログ
 */
export const updateGroupSummary = (filteredLogs) => {
    const triggerArea = document.getElementById('groupSummaryTriggerArea');
    const summary = state.currentFilter.type === 'month' ? buildGroupSummary(filteredLogs) : null;

    if (!summary) {
        if (triggerArea) triggerArea.style.display = 'none';
        setGroupSummaryData(null);
        return;
    }

    if (triggerArea) triggerArea.style.display = 'block';

    const tableBody = document.getElementById('groupSummaryTableBody');
    if (tableBody) tableBody.innerHTML = summary.rows.map(rowHtml).join('');

    const pageTitleText = document.getElementById('pageTitle')?.textContent || '';
    const titleEl = document.getElementById('groupSummaryModalTitle');
    if (titleEl) titleEl.textContent = `${pageTitleText} グループ全体推移`;

    // 左右の矢印ボタンの表示状態を同期
    syncModalNavButton('btnPrevPeriod', 'modalBtnPrev');
    syncModalNavButton('btnNextPeriod', 'modalBtnNext');

    renderTopCounts(summary.topCounts);

    setGroupSummaryData({
        labels: summary.labels,
        values: summary.values,
        cumulative: summary.cumulative
    });
};

// ------------------------------------------
// グラフ描画
// ------------------------------------------

const buildChartConfig = (d, isMobile) => ({
    data: {
        labels: d.labels,
        datasets: [
            {
                type: 'bar',
                label: '日別合計',
                data: d.values,
                backgroundColor: '#4b89dc',
                borderRadius: 3,
                barPercentage: 0.7,
                yAxisID: 'y'
            },
            {
                type: 'line',
                label: '累計',
                data: d.cumulative,
                borderColor: '#ff9f43',
                backgroundColor: '#ff9f43',
                borderWidth: 2,
                pointRadius: 2,
                fill: false,
                yAxisID: 'y1'
            }
        ]
    },
    options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: { display: true, position: 'top', labels: { boxWidth: 12, font: { size: 11 } } },
            tooltip: { mode: 'index', intersect: false }
        },
        scales: {
            y: { type: 'linear', display: true, position: 'left', beginAtZero: true, grid: { color: '#f0f0f0' }, ticks: { precision: 0 } },
            y1: { type: 'linear', display: true, position: 'right', beginAtZero: true, grid: { drawOnChartArea: false }, ticks: { precision: 0 } },
            x: {
                grid: { display: false },
                ticks: {
                    // スマホなら省略(true)、PCなら全表示(false)
                    autoSkip: isMobile,
                    // スマホの時は最大表示数を制限して見やすくする
                    maxTicksLimit: isMobile ? 15 : undefined,
                    maxRotation: 45,
                    minRotation: 45
                }
            }
        }
    }
});

const renderGroupChart = (d) => {
    try {
        if (typeof Chart === 'undefined') return;
        const canvas = document.getElementById('groupTrendChart');
        if (!canvas) return;

        const existingChart = Chart.getChart(canvas);
        if (existingChart) {
            existingChart.destroy();
        } else if (groupChartInstance) {
            groupChartInstance.destroy();
        }

        // グラフ設定の直前でスマホかどうかを判定
        const isMobile = window.innerWidth <= 768;
        groupChartInstance = new Chart(canvas, buildChartConfig(d, isMobile));
    } catch (error) {
        console.error('グラフ描画エラー:', error);
    }
};

// ------------------------------------------
// ポップアップの開閉・月移動（index.html の onclick から呼ばれるため window に登録）
// ------------------------------------------

/** ポップアップ本体と内側スクロール領域の位置を先頭に戻す */
const resetModalScroll = (modal) => {
    modal.scrollTop = 0;
    const innerScrollArea = modal.querySelector('div[style*="overflow-y: auto"]');
    if (innerScrollArea) innerScrollArea.scrollTop = 0;
};

window.openGroupSummaryModal = () => {
    document.getElementById('modalOverlay').style.display = 'block';
    const modal = document.getElementById('groupSummaryModal');
    modal.style.display = 'block';

    setTimeout(() => resetModalScroll(modal), 30);

    // ポップアップを開いている間は背景のスクロールをロックする
    document.body.style.overflow = 'hidden';

    // モーダルが画面に表示されてからグラフを描画
    if (groupSummaryData) renderGroupChart(groupSummaryData);
};

window.closeGroupSummaryModal = () => {
    document.getElementById('modalOverlay').style.display = 'none';
    const modal = document.getElementById('groupSummaryModal');
    modal.style.display = 'none';

    // 次に開いた時のために、閉じる瞬間にも強制リセットしておく
    resetModalScroll(modal);

    document.body.style.overflow = '';
};

// 背景（オーバーレイ）をクリックしたときにグループ推移ポップアップも閉じる
document.getElementById('modalOverlay')?.addEventListener('click', () => {
    const groupModal = document.getElementById('groupSummaryModal');
    if (groupModal && groupModal.style.display !== 'none') {
        window.closeGroupSummaryModal();
    }
});

// ポップアップ内の「◀ ▶」から月を移動する
window.changeMonthFromModal = (direction) => {
    // 背景にあるメイン画面の「◀」「▶」ボタンをJavaScriptからクリックする
    const btn = document.getElementById(direction === -1 ? 'btnPrevPeriod' : 'btnNextPeriod');
    if (btn) btn.click();

    // メイン画面の再集計が終わるのを一瞬だけ待ってからポップアップを更新
    requestAnimationFrame(() => {
        // 移動先の月にデータが存在すればグラフを描画し直す（データが無い場合はポップアップを閉じる）
        if (groupSummaryData) {
            window.openGroupSummaryModal();
        } else {
            window.closeGroupSummaryModal();
        }
    });
};
