import { state, genKanji, isActiveMemberInPeriod } from './store.js';
import { getPeriodAggregate } from './periodStats.js';
import { assignRanks, barWidthPct, rankRowHtml, rankTableHtml, jsCall, escapeHtml, LABEL_STYLE_BOLD } from './rankUi.js';
// グループ全体推移ポップアップ（window.openGroupSummaryModal 等の登録もこのimportで行われる）
import { updateGroupSummary } from './groupSummary.js';
import { getRecordStats } from './recordStats.js';
import { renderRecordRows, MONTHLY_RECORD_TYPES } from './recordRenderers.js';
import { SPECIAL_DAY_NOTICE, SPECIAL_DAY_RECORD_TYPES } from './config.js';

// ==================================================
// 「データ」タブ: ランキング表示
// ==================================================

/**
 * 期生セレクタを「期間内に1件以上送信のあった期」で作り直す（選択中の値は可能な限り維持）
 */
const updateGenSelector = (genSel, savedVal, totals) => {
    const activeGens = new Set();
    state.allMembers.forEach(m => {
        if ((totals[m.name] || 0) > 0) activeGens.add(m.gen);
    });

    genSel.innerHTML = "";
    genSel.appendChild(new Option("全メンバー", "all"));
    Array.from(activeGens).sort().forEach(g => {
        genSel.appendChild(new Option(genKanji[g] || `${g}期生`, g));
    });
    genSel.value = Array.from(genSel.options).some(o => o.value === savedVal) ? savedVal : "all";
};

/**
 * 期生絞り込みと在籍判定を通したメンバーを、件数の多い順に並べる
 */
const buildRanking = (genValue, totals) => {
    return state.allMembers
        .filter(m => {
            if (genValue !== 'all' && String(m.gen) !== String(genValue)) return false;
            return isActiveMemberInPeriod(m);
        })
        .map(m => ({ name: m.name, count: totals[m.name] || 0, color: m.color || '#ccc' }))
        .sort((a, b) => b.count - a.count);
};

const renderRankingTable = (ranking) => {
    const area = document.getElementById('rankingArea');
    if (!ranking.length) {
        area.innerHTML = '<div style="padding:40px; text-align:center; color:#999;">データがありません</div>';
        return;
    }

    const max = ranking[0].count;
    const ranks = assignRanks(ranking);
    const rows = ranking.map((r, i) => rankRowHtml({
        rank: ranks[i],
        rankColWidth: 50,
        labelHtml: r.name,
        labelCellStyle: LABEL_STYLE_BOLD,
        onclick: jsCall('window.openModal', r.name),
        widthPct: barWidthPct(r.count, max),
        color: r.color,
        valueText: r.count.toLocaleString()
    }));
    area.innerHTML = rankTableHtml(rows);
};

/**
 * 「データ」タブのメインビュー（ランキング表）を描画する関数
 */
export const renderRankingView = () => {
    const genSel = document.getElementById('genSelector');
    const currentGen = String(genSel.value);

    // 上部の統計ボックスと同じ期間集計を共有（updateDashboard と二重に計算しない）
    const { totals, filteredLogs } = getPeriodAggregate();

    // グループ全体推移ポップアップ（月間ビューのみ）
    updateGroupSummary(filteredLogs);

    updateGenSelector(genSel, currentGen || "all", totals);

    const ranking = buildRanking(genSel.value, totals);
    state.rankingList = ranking.map(r => r.name);
    renderRankingTable(ranking);
};

/**
 * 「メンバー」タブのカタログ（一覧）ビューを描画する関数
 */
export const renderMemberCatalog = () => {
    const genSelector = document.getElementById('genSelector2');
    const selectedGen = String(genSelector.value);

    state.catalogList = [];
    const container = document.getElementById('memberGrid');
    container.innerHTML = "";

    let gensToShow = selectedGen === 'all'
        ? [...new Set(state.allMembers.map(m => String(m.gen)))].sort()
        : [selectedGen];

    const frag = document.createDocumentFragment();

    gensToShow.forEach(g => {
        const targets = state.allMembers.filter(m => String(m.gen) === g);
        if (targets.length === 0) return;

        targets.forEach(m => state.catalogList.push(m.name));

        const section = document.createElement('div');
        section.className = "gen-section";

        const header = document.createElement('div');
        header.className = "gen-header";
        header.innerText = genKanji[g] || `${g}期生`;
        section.appendChild(header);

        const grid = document.createElement('div');
        grid.className = "grid-container";

        grid.innerHTML = targets.map(m => {
            const tagLink = m.tag ? `<a href="https://x.com/search?q=${encodeURIComponent(m.tag)}" target="_blank" class="x-link" onclick="event.stopPropagation()">${m.tag}</a>` : '';
            const onclick = escapeHtml(jsCall('window.openModal', m.name, 'all:all'));
            return `
                <div class="m-card" style="--c:${m.color || '#ccc'}" onclick="${onclick}">
                    <div class="m-icon">${m.name.charAt(0)}</div>
                    <div class="m-name"><span>${m.name}</span></div>
                    ${tagLink}
                </div>`;
        }).join('');

        section.appendChild(grid);
        frag.appendChild(section);
    });

    container.appendChild(frag);
};

// ==================================================
// 「記録」タブ
// ==================================================

/**
 * 記録の種類に応じて、表の上の情報バー（記録の区分・対象期間・特例の注意書き）を更新する
 */
const renderRecordInfo = (type, periodText) => {
    const isMonthlyRecord = MONTHLY_RECORD_TYPES.includes(type);
    const activePeriodText = isMonthlyRecord ? periodText.monthly : periodText.daily;

    const infoEndDateEl = document.getElementById('info-end-date');
    if (infoEndDateEl) infoEndDateEl.textContent = activePeriodText;

    const infoEl = document.getElementById('recordPeriodInfo');
    if (!infoEl) return;
    infoEl.style.display = 'flex';
    infoEl.style.justifyContent = 'space-between';
    infoEl.style.alignItems = 'center';

    const modeHtml = ['total', 'active_rate'].includes(type) ? "<span style='color:#FF9F43;'>通算記録</span>"
                   : isMonthlyRecord ? "<span style='color:#28c76f;'>月間記録</span>"
                   : type.startsWith('group') ? "<span style='color:#4b89dc;'>グループ記録</span>"
                   : "<span style='color:#4b89dc;'>日次記録</span>";

    // 特例日の影響を受ける記録の種類だけ、注意書きを表示する
    const noticeHtml = SPECIAL_DAY_RECORD_TYPES.includes(type)
        ? `<div style="font-size: 10px; color: #e74c3c; margin-top: 4px; font-weight: normal;">${SPECIAL_DAY_NOTICE}</div>`
        : "";

    infoEl.innerHTML = `
            <span>${modeHtml}</span>
            <div style="text-align: right;">
                <span>${activePeriodText}</span>
                ${noticeHtml}
            </div>
        `;
};

/**
 * 「記録」タブの各種ランキングを描画する関数
 * 重い集計は recordStats.js（5期生以降の切替ごとにメモ化）、行HTMLは recordRenderers.js が担当する。
 */
export const renderRecordPage = () => {
    const type = document.getElementById('recordTypeSelector').value;
    const area = document.getElementById('recordContentArea');
    const isSince5thGen = document.getElementById('recordSince5thGen')?.checked || false;

    const stats = getRecordStats(isSince5thGen);
    renderRecordInfo(type, stats.periodText);
    area.innerHTML = rankTableHtml(renderRecordRows(type, stats));
};
