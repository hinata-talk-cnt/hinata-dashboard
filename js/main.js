import { state, genKanji, formatDateStr } from './store.js';
import { getPeriodAggregate } from './periodStats.js';
import { renderCalendarWidget, shiftCal } from './calendar.js';
import { renderRankingView, renderMemberCatalog, renderRecordPage, syncRecord5thGenControl } from './views.js';
import { openModal, closeModal, openMonthlyRankingModal, openDailyRankingModal, updateModalContent, shiftModalPeriod } from './modal.js';
import { readUrlParams, syncTabUrl, syncPeriodUrl, syncRecordTypeUrl, syncRecordPeriodUrl, syncFifthGenUrl } from './urlState.js';
import { initShareButton } from './share.js';
import { initViewportToggle } from './viewport.js';

const fetchJson = url => fetch(url, { cache: 'no-cache' }).then(res => {
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    return res.json();
});

const waitForChart = (timeoutMs = 5000) => new Promise(resolve => {
    if (window.Chart) return resolve();
    const started = Date.now();
    const timer = setInterval(() => {
        if (window.Chart || Date.now() - started > timeoutMs) {
            clearInterval(timer);
            resolve();
        }
    }, 50);
});

const init = async () => {
    try {
        const [logs, addLogs, members] = await Promise.all([
            fetchJson('data.json'), 
            fetchJson('add_data.json').catch(() => []), 
            fetchJson('members.json'),
            readUrlParams().mem ? waitForChart() : null
        ]);
        
        const processedAddLogs = addLogs.map(l => ({ ...l, additional: true }));
        
        state.allLogs = logs.concat(processedAddLogs); 
        state.baseLogs = state.allLogs.filter(l => !l.additional);
        state.allMembers = members;
        
        state.allMembers.forEach(m => {
            if (!m.color || m.color === "") m.color = "#4b89dc";
            state.memberMap[m.name] = m;
        });
        
        processDataRange();
        initApp();
        renderRecordPage(); 
        bindEvents();
        
        const mask = document.getElementById('loadingMask');
        if (mask) {
            mask.style.opacity = '0';
            setTimeout(() => { mask.style.display = 'none'; }, 500);
        }
    } catch (e) {
        alert("読み込みエラーが発生しました。時間を置いて再度お試しください。\n" + e);
        const mask = document.getElementById('loadingMask');
        if (mask) mask.style.display = 'none';
    }
};

function processDataRange() {
    let maxTs = 0;
    
    state.baseLogs.forEach(l => { 
        const c = Number(l.count) || 0;
        if (l.date && c > 0) { 
            const d = new Date(l.date); 
            d.setHours(0, 0, 0, 0);
            
            if (!state.minDateObj || d < state.minDateObj) state.minDateObj = d;
            if (!state.maxDateObj || d > state.maxDateObj) state.maxDateObj = d;
            
            const t = d.getTime();
            if (t > maxTs) { 
                maxTs = t; 
                state.latestValidDateStr = l.date; 
            }
        } 
    });
    
    if (!state.latestValidDateStr) {
        const now = new Date();
        state.latestValidDateStr = formatDateStr(now);
        if (!state.minDateObj) state.minDateObj = now;
        if (!state.maxDateObj) state.maxDateObj = now;
    }

    state.allMembers.forEach(m => { m.firstLogDate = null; m.lastLogDate = null; });
    state.baseLogs.forEach(l => { 
        const count = Number(l.count) || 0;
        if (count > 0 && state.memberMap[l.name]) {
            const d = new Date(l.date); 
            d.setHours(0, 0, 0, 0);
            const m = state.memberMap[l.name];
            if (!m.firstLogDate || d < m.firstLogDate) m.firstLogDate = d;
            if (!m.lastLogDate || d > m.lastLogDate) m.lastLogDate = d;
        }
    });

    state.allMembers.forEach(m => {
        if (m.joinDate) {
            m.actualStartDate = new Date(m.joinDate); 
            m.actualStartDate.setHours(0, 0, 0, 0);
        } else if (m.firstLogDate) {
            m.actualStartDate = new Date(m.firstLogDate);
        } else {
            m.actualStartDate = new Date(state.minDateObj);
        }
        if (m.actualStartDate < state.minDateObj) m.actualStartDate = new Date(state.minDateObj);

        m.actualEndDate = new Date(state.maxDateObj); 
        m.actualEndDate.setHours(23, 59, 59, 999);
        if (m.gradDate) {
            const gradD = new Date(m.gradDate); 
            gradD.setHours(23, 59, 59, 999);
            if (m.lastLogDate && m.lastLogDate > gradD) {
                m.actualEndDate = new Date(m.lastLogDate); 
                m.actualEndDate.setHours(23, 59, 59, 999);
            } else {
                m.actualEndDate = gradD;
            }
        }
    });
}

function initApp() {
    const months = new Set(), years = new Set();
    let grandTotal = 0;
    
    const monthTotals = {}, yearTotals = {};
    state.baseLogs.forEach(l => { 
        const c = Number(l.count) || 0;
        if (l.date && c > 0) { 
            const p = l.date.split('/'); 
            months.add(`${p[0]}/${p[1]}`); 
            years.add(p[0]); 
            grandTotal += c; 
        } 
        const [ly, lm] = l.date.split('/').map(Number);
        monthTotals[ly * 100 + lm] = (monthTotals[ly * 100 + lm] || 0) + c;
        const yt = yearTotals[ly] || (yearTotals[ly] = { tY: 0, tH1: 0, tH2: 0 });
        yt.tY += c;
        if (lm <= 6) yt.tH1 += c; else yt.tH2 += c;
    });
    
    const sortedMonths = Array.from(months).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
    const sortedYears = Array.from(years).sort().reverse();

    // --- 月別アーカイブリストの生成 ---
    const archiveList = document.getElementById('archiveList');
    sortedMonths.forEach(ym => {
        const [y, m] = ym.split('/').map(Number);
        const count = monthTotals[y * 100 + m] || 0;
        const li = document.createElement('li'); 
        li.className = 'archive-item';
        li.innerHTML = `<span>${ym.replace('/', '年')}月</span><span class="archive-count">${count.toLocaleString()}件</span>`;
        li.onclick = () => selectPeriod('month', ym); 
        archiveList.appendChild(li);
    });

    // --- 期間アーカイブリスト & 記録タブの期間プルダウン生成 ---
    const periodList = document.getElementById('periodList');
    const recordPeriodSel = document.getElementById('recordPeriodSelector');
    if (recordPeriodSel) {
        recordPeriodSel.innerHTML = '';
        recordPeriodSel.appendChild(new Option('全期間', 'all'));
    }

    const allLi = document.createElement('li'); 
    allLi.className = 'archive-item';
    allLi.innerHTML = `<span>全期間</span><span class="archive-count">${grandTotal.toLocaleString()}件</span>`;
    allLi.onclick = () => selectPeriod('all', 'all'); 
    periodList.appendChild(allLi);

    sortedYears.forEach(yStr => {
        const yNum = Number(yStr);
        const { tY, tH1, tH2 } = yearTotals[yNum] || { tY: 0, tH1: 0, tH2: 0 };
        
        const addItem = (type, label, count) => {
            const li = document.createElement('li'); 
            li.className = 'archive-item';
            li.innerHTML = `<span>${yStr}年 ${label}</span><span class="archive-count">${count.toLocaleString()}件</span>`;
            li.onclick = () => selectPeriod(type, yStr); 
            periodList.appendChild(li);
        };
        addItem('year', '年間', tY); 
        if (tH1 > 0) addItem('h1', '上半期', tH1); 
        if (tH2 > 0) addItem('h2', '下半期', tH2);

        if (recordPeriodSel) {
            if (tY > 0) recordPeriodSel.appendChild(new Option(`${yStr}年 年間`, yStr));
            if (tH1 > 0) recordPeriodSel.appendChild(new Option(`${yStr}年 上半期`, `${yStr}-h1`));
            if (tH2 > 0) recordPeriodSel.appendChild(new Option(`${yStr}年 下半期`, `${yStr}-h2`));
        }
    });

    // --- プルダウン（期別絞り込み）の初期化 ---
    const genSel = document.getElementById('genSelector');
    const genSel2 = document.getElementById('genSelector2');
    let genHtml = '<option value="all">全メンバー</option>';
    ['1', '2', '3', '4', '5'].forEach(g => { 
        genHtml += `<option value="${g}">${genKanji[g]}</option>`; 
    });
    genSel.innerHTML = genHtml; 
    genSel2.innerHTML = genHtml;

    // --- アプリの初期表示 ---
    const {
        tab: tabParam, t: tParam, v: vParam,
        mem: memParam, gen: genParam,
        rt: rtParam, rp: rpParam, fifth: fifthParam
    } = readUrlParams();

    if (tParam && vParam) {
        selectPeriod(tParam, vParam);
    } else if (state.latestValidDateStr) {
        selectPeriod('day', state.latestValidDateStr);
    } else if (sortedMonths.length > 0) {
        selectPeriod('month', sortedMonths[0]);
    }

    if (tabParam === 'members') {
        if (!memParam && genParam) document.getElementById('genSelector2').value = genParam;
        setAppMode('members');
        if (memParam && state.memberMap[memParam]) {
            openModal(memParam, vParam || 'all:all');
        }
    } else if (tabParam === 'records') {
        const rtSel = document.getElementById('recordTypeSelector');
        if (rtParam && rtSel && Array.from(rtSel.options).some(o => o.value === rtParam)) {
            rtSel.value = rtParam;
        }
        if (rpParam && recordPeriodSel && Array.from(recordPeriodSel.options).some(o => o.value === rpParam)) {
            recordPeriodSel.value = rpParam;
        }
        if (fifthParam === '1') {
            const cb = document.getElementById('recordSince5thGen');
            if (cb) cb.checked = true;
        }
        syncRecord5thGenControl(recordPeriodSel?.value || 'all');
        setAppMode('records');
    }

    renderMemberCatalog();

    const latestDateDisplay = document.getElementById('latestDateDisplay');
    if (latestDateDisplay && state.maxDateObj) {
        latestDateDisplay.innerText = formatDateStr(state.maxDateObj);
    }

    if (state.latestValidDateStr) {
        const maxDateStr = state.latestValidDateStr.replace(/\//g, '-');
        const startInput = document.getElementById('customStartDate');
        const endInput = document.getElementById('customEndDate');
        if (startInput) startInput.setAttribute('max', maxDateStr);
        if (endInput) endInput.setAttribute('max', maxDateStr);
    }
}

export function selectPeriod(type, value) {
    state.currentFilter = { type, value };
    
    if (type === 'day' || type === 'month') { 
        const p = value.split('/').map(Number); 
        state.calYear = p[0]; 
        state.calMonth = p[1] - 1; 
    } else if (type === 'custom') {
        const [startStr, endStr] = value.split('_');
        const targetDate = endStr || startStr;
        const parts = targetDate.split('/');
        state.calYear = parseInt(parts[0], 10);
        state.calMonth = parseInt(parts[1], 10) - 1;

        const startInput = document.getElementById('customStartDate');
        const endInput = document.getElementById('customEndDate');
        if (startInput && startStr) startInput.value = startStr.replace(/\//g, '-');
        if (endInput && endStr) endInput.value = endStr.replace(/\//g, '-');
    }
    
    const sidebar = document.getElementById('sidebar');
    if (sidebar && sidebar.classList.contains('open')) closeSidebar();
    
    setAppMode('analytics');
    
    requestAnimationFrame(() => { 
        updateDashboard(); 
        window.scrollTo({ top: 0, behavior: 'smooth' }); 
    });

    syncPeriodUrl(type, value);
}

function setAppMode(m) {
    state.currentAppMode = m; 
    
    document.getElementById('navAnalytics').classList.toggle('active', m === 'analytics');
    document.getElementById('navMembers').classList.toggle('active', m === 'members');
    document.getElementById('navRecords').classList.toggle('active', m === 'records'); 
    
    document.getElementById('topStatsRow').style.display = m === 'analytics' ? 'grid' : 'none';
    
    document.getElementById('viewAnalytics').classList.toggle('active', m === 'analytics');
    document.getElementById('viewMembers').classList.toggle('active', m === 'members');
    document.getElementById('viewRecords').classList.toggle('active', m === 'records'); 

    syncTabUrl(m);
}

function updateDashboard() {
    const { total, activeDayCount, totals: memTotal } = getPeriodAggregate();

    let maxCount = 0, topMembers = [];
    for (let m in memTotal) { 
        if (memTotal[m] > maxCount) maxCount = memTotal[m]; 
    }
    if (maxCount > 0) { 
        for (let m in memTotal) { 
            if (memTotal[m] === maxCount) topMembers.push(m); 
        } 
    }
    
    const topMemEl = document.getElementById('valStat2');
    if (topMembers.length > 0) {
        topMemEl.innerText = topMembers.length === 1 ? topMembers[0] : topMembers.join(" ");
        topMemEl.classList.toggle('multi', topMembers.length > 1);
        topMemEl.setAttribute('title', topMembers.join(" "));
    } else { 
        topMemEl.innerText = "-"; 
        topMemEl.classList.remove('multi'); 
    }

    let titleText = state.currentFilter.value;
    if (state.currentFilter.type === 'all') titleText = "全期間";
    else if (state.currentFilter.type === 'year') titleText = `${state.currentFilter.value}年 年間`;
    else if (state.currentFilter.type === 'h1') titleText = `${state.currentFilter.value}年 上半期`;
    else if (state.currentFilter.type === 'h2') titleText = `${state.currentFilter.value}年 下半期`;
    else if (state.currentFilter.type === 'custom') {
        const [startStr, endStr] = state.currentFilter.value.split('_');
        titleText = `${startStr} ～ ${endStr}`;
    }
    
    document.getElementById('pageTitle').innerText = titleText;
    document.getElementById('valStat1').innerText = total.toLocaleString();
    document.getElementById('valStat3').innerText = `${activeDayCount}日`;
    document.getElementById('valStat4').innerText = activeDayCount ? (total / activeDayCount).toFixed(1) : 0.0;
    
    const subStat2 = document.getElementById('subStat2');
    if (subStat2) subStat2.innerText = `${maxCount.toLocaleString()}件`;

    const statsRowEl = document.getElementById('topStatsRow');
    if (statsRowEl) {
        statsRowEl.classList.toggle('daily-mode', state.currentFilter.type === 'day');
        document.querySelector('.stat-box.blue .stat-sub').innerText = state.currentFilter.type === 'day' ? '合計' : '期間合計';
    }

    const btnPrev = document.getElementById('btnPrevPeriod');
    const btnNext = document.getElementById('btnNextPeriod');
    btnPrev.disabled = false; 
    btnNext.disabled = false;
    
    if (state.currentFilter.type === 'custom') {
        btnPrev.disabled = true;
        btnNext.disabled = true;
    } else if (state.currentFilter.type === 'month') {
        const [y, mo] = state.currentFilter.value.split('/').map(Number);
        if (new Date(y, mo - 1, 0) < state.minDateObj) btnPrev.disabled = true;
        if (new Date(y, mo, 1) > state.maxDateObj) btnNext.disabled = true;
    } else if (state.currentFilter.type === 'day') {
        const [y, mo, dd] = state.currentFilter.value.split('/').map(Number);
        if (new Date(y, mo - 1, dd - 1) < state.minDateObj) btnPrev.disabled = true;
        if (new Date(y, mo - 1, dd + 1) > state.maxDateObj) btnNext.disabled = true;
    } else if (['year', 'h1', 'h2'].includes(state.currentFilter.type)) {
        const y = Number(state.currentFilter.value);
        if ((state.currentFilter.type === 'h1' ? new Date(y - 1, 5, 30) : new Date(y - 1, 11, 31)) < state.minDateObj) btnPrev.disabled = true;
        if ((state.currentFilter.type === 'h2' ? new Date(y + 1, 6, 1) : new Date(y + 1, 0, 1)) > state.maxDateObj) btnNext.disabled = true;
    }

    renderCalendarWidget(); 
    renderRankingView();
}

function bindEvents() {
    document.getElementById('navAnalytics').onclick = () => setAppMode('analytics');
    document.getElementById('navMembers').onclick = () => setAppMode('members');
    document.getElementById('navRecords').onclick = () => setAppMode('records'); 
    
    document.getElementById('btnPrevMonth').onclick = () => shiftCal(-1);
    document.getElementById('btnNextMonth').onclick = () => shiftCal(1);
    document.getElementById('btnLatest').onclick = () => { 
        if (state.latestValidDateStr) selectPeriod('day', state.latestValidDateStr); 
        else alert("データがありません"); 
    };
    
    document.getElementById('btnPrevPeriod').onclick = () => shiftPeriod(-1);
    document.getElementById('btnNextPeriod').onclick = () => shiftPeriod(1);
    
    const btnCustomPeriod = document.getElementById('btnCustomPeriod');
    if (btnCustomPeriod) {
        btnCustomPeriod.onclick = () => {
            const startVal = document.getElementById('customStartDate').value;
            const endVal = document.getElementById('customEndDate').value;
            
            if (!startVal || !endVal) {
                alert('開始日と終了日を両方入力してください。');
                return;
            }
            if (new Date(startVal) > new Date(endVal)) {
                alert('開始日は終了日より前の日付にしてください。');
                return;
            }
            
            const startStr = startVal.replace(/-/g, '/');
            const endStr = endVal.replace(/-/g, '/');
            selectPeriod('custom', `${startStr}_${endStr}`);
        };
    }
    
    document.getElementById('btnModalPrev').onclick = () => switchModalMember(-1);
    document.getElementById('btnModalNext').onclick = () => switchModalMember(1);
    document.getElementById('modalOverlay').onclick = closeModal;
    document.getElementById('modalPeriodSelector').onchange = updateModalContent;

    const addDataChk = document.getElementById('modalIncludeAddData');
    if (addDataChk) addDataChk.onchange = updateModalContent;
    
    document.getElementById('genSelector').onchange = renderRankingView;
    document.getElementById('genSelector2').onchange = renderMemberCatalog;
    document.getElementById('recordTypeSelector').onchange = () => {
        renderRecordPage();
        syncRecordTypeUrl(document.getElementById('recordTypeSelector').value);
    };

    const recordPeriodSelector = document.getElementById('recordPeriodSelector');
    if (recordPeriodSelector) {
        recordPeriodSelector.onchange = () => {
            renderRecordPage();
            syncRecordPeriodUrl(recordPeriodSelector.value);
        };
    }

    const recordSince5thGen = document.getElementById('recordSince5thGen');
    if (recordSince5thGen) recordSince5thGen.onchange = () => {
        renderRecordPage();
        syncFifthGenUrl(recordSince5thGen.checked);
    };

    document.getElementById('miniCalendar').addEventListener('click', (e) => {
        const target = e.target.closest('.cal-day');
        if (!target || target.classList.contains('empty') || target.classList.contains('disabled')) return;
        if (target.dataset.date) selectPeriod('day', target.dataset.date);
    });

    const hamburgerBtn = document.getElementById('hamburgerBtn'), 
          sidebar = document.getElementById('sidebar'), 
          sidebarOverlay = document.getElementById('sidebarOverlay'), 
          closeSidebarBtn = document.getElementById('closeSidebarBtn');
          
    if (hamburgerBtn) {
        hamburgerBtn.onclick = () => { 
            sidebar.classList.add('open'); 
            sidebarOverlay.classList.add('open'); 
            document.body.classList.add('no-scroll'); 
        };
    }
    if (closeSidebarBtn) closeSidebarBtn.onclick = closeSidebar;
    if (sidebarOverlay) sidebarOverlay.onclick = closeSidebar;
}

function shiftPeriod(offset) {
    if (state.currentFilter.type === 'all') return;
    
    const { type, value } = state.currentFilter;
    
    if (type === 'month') {
        let [y, m] = value.split('/').map(Number); 
        m += offset;
        if (m > 12) { m = 1; y++; } 
        if (m < 1) { m = 12; y--; }
        if (new Date(y, m, 0) < state.minDateObj || new Date(y, m - 1, 1) > state.maxDateObj) return;
        selectPeriod('month', `${y}/${String(m).padStart(2, '0')}`);
        
    } else if (type === 'day') {
        const d = new Date(value); 
        d.setDate(d.getDate() + offset);
        if (d < state.minDateObj || d > state.maxDateObj) return;
        selectPeriod('day', formatDateStr(d));
        
    } else if (['year', 'h1', 'h2'].includes(type)) {
        let y = Number(value) + offset, pStart, pEnd;
        if (type === 'h1') { pStart = new Date(y, 0, 1); pEnd = new Date(y, 5, 30); } 
        else if (type === 'h2') { pStart = new Date(y, 6, 1); pEnd = new Date(y, 11, 31); } 
        else { pStart = new Date(y, 0, 1); pEnd = new Date(y, 11, 31); }
        if (pEnd < state.minDateObj || pStart > state.maxDateObj) return;
        selectPeriod(type, y.toString());
    }
}

function closeSidebar() {
    const sidebar = document.getElementById('sidebar');
    const sidebarOverlay = document.getElementById('sidebarOverlay');
    sidebar.classList.remove('open');
    sidebarOverlay.classList.remove('open');
    document.body.classList.remove('no-scroll');
}

function switchModalMember(offset) {
    const targetList = state.currentAppMode === 'analytics' || state.currentAppMode === 'records' ? state.rankingList : state.catalogList;
    if (!targetList || targetList.length === 0) return;
    
    let currentIndex = targetList.indexOf(state.currentModalMember);
    if (currentIndex === -1) return;
    
    let newIndex = currentIndex + offset;
    if (newIndex < 0) newIndex = targetList.length - 1;
    if (newIndex >= targetList.length) newIndex = 0;
    
    openModal(targetList[newIndex], document.getElementById('modalPeriodSelector').value);
}

function exposeGlobals() {
    window.openModal = openModal;
    window.closeModal = closeModal;
    window.openMonthlyRankingModal = openMonthlyRankingModal;
    window.openDailyRankingModal = openDailyRankingModal;
    window.selectPeriod = selectPeriod;
    window.shiftModalPeriod = shiftModalPeriod;
    window.updateModalContent = updateModalContent;
}

function setupEscapeKey() {
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const overlay = document.getElementById('modalOverlay');
        if (!overlay || overlay.style.display !== 'block') return;
        closeModal();
        if (window.closeGroupSummaryModal) window.closeGroupSummaryModal();
    });
}

initViewportToggle();
initShareButton();
exposeGlobals();
setupEscapeKey();
init();