import { state, genKanji, isActiveMemberInPeriod } from './store.js';
import { getPeriodAggregate } from './periodStats.js';
import { assignRanks, barWidthPct, rankRowHtml, rankTableHtml, jsCall, escapeHtml, LABEL_STYLE_BOLD } from './rankUi.js';
import { updateGroupSummary } from './groupSummary.js';
import { getRecordStats, canCompareSince5thGen } from './recordStats.js';
import { renderRecordRows, MONTHLY_RECORD_TYPES } from './recordRenderers.js';
import { SPECIAL_DAY_NOTICE, SPECIAL_DAY_RECORD_TYPES } from './config.js';

// ==================================================
// 「データ」タブ: ランキング表示
// ==================================================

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

export const renderRankingView = () => {
    const genSel = document.getElementById('genSelector');
    const currentGen = String(genSel.value);

    const { totals, filteredLogs } = getPeriodAggregate();
    updateGroupSummary(filteredLogs);

    updateGenSelector(genSel, currentGen || "all", totals);

    const ranking = buildRanking(genSel.value, totals);
    state.rankingList = ranking.map(r => r.name);
    renderRankingTable(ranking);
};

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

/** 選択期間に応じて「五期生開始以降で比較」チェックボックスの有効/無効を同期 */
export const syncRecord5thGenControl = (periodKey) => {
    const cb = document.getElementById('recordSince5thGen');
    const wrap = document.getElementById('recordSince5thGenWrap');
    if (!cb) return;

    const canUse = canCompareSince5thGen(periodKey);
    cb.disabled = !canUse;
    if (!canUse) cb.checked = false;
    if (wrap) wrap.classList.toggle('is-disabled', !canUse);
};

const renderRecordInfo = (type, stats) => {
    const isMonthlyRecord = MONTHLY_RECORD_TYPES.includes(type);
    const activePeriodText = isMonthlyRecord ? stats.periodText.monthly : stats.periodText.daily;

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

    // 特例日の影響を受ける記録種別かつ、選択期間に特例日が含まれる場合のみ注意書きを表示
    const noticeHtml = (SPECIAL_DAY_RECORD_TYPES.includes(type) && stats.includesSpecialDay)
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

export const renderRecordPage = () => {
    const type = document.getElementById('recordTypeSelector').value;
    const periodKey = document.getElementById('recordPeriodSelector')?.value || 'all';
    const area = document.getElementById('recordContentArea');

    syncRecord5thGenControl(periodKey);
    const isSince5thGen = document.getElementById('recordSince5thGen')?.checked || false;

    const stats = getRecordStats(isSince5thGen, periodKey);
    renderRecordInfo(type, stats);

    const rowsHtml = renderRecordRows(type, stats);
    area.innerHTML = rankTableHtml(
        rowsHtml || `<tr><td colspan="3" style="text-align:center; padding: 20px; color: #888;">該当データがありません</td></tr>`
    );
};