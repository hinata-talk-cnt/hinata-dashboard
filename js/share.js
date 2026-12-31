// ==========================================
// Xシェアボタン
// ==========================================
import { state } from './store.js';
import { APP_TITLE, SHARE_BASE_URL, SHARE_SIGNATURE } from './config.js';
import { buildTabParams, isMemberModalOpen } from './urlState.js';

const EMOJI_RE = /[\p{Extended_Pictographic}\uFE0F\u200D]/gu;

/** 記録タブ用タイトル: 全期間なら「[日次記録: 送信件数]」、期間指定なら「[2026年 年間 / 日次記録: 送信件数]」 */
const buildRecordsLabel = () => {
    const rtSelect = document.getElementById('recordTypeSelector');
    const selectedOption = rtSelect.options[rtSelect.selectedIndex];
    const rtText = selectedOption.text.replace(EMOJI_RE, '').trim();

    let category = '記録';
    const parentOptGroup = selectedOption.parentElement;
    if (parentOptGroup && parentOptGroup.tagName === 'OPTGROUP') {
        category = parentOptGroup.label.replace(/▼\s*|\s*\(.*?\)/g, '').trim();
    }

    const rpSelect = document.getElementById('recordPeriodSelector');
    const rpVal = rpSelect?.value || 'all';
    const rpPrefix = (rpVal !== 'all' && rpSelect.selectedIndex >= 0)
        ? `${rpSelect.options[rpSelect.selectedIndex].text} / `
        : '';

    const cb = document.getElementById('recordSince5thGen');
    const is5thOnly = !!(cb && !cb.disabled && cb.checked);
    return ` [${rpPrefix}${category}: ${rtText}${is5thOnly ? ' (5期生以降)' : ''}]`;
};

const buildShareTitle = (mode) => {
    if (mode === 'analytics') {
        return `${APP_TITLE} [${document.getElementById('pageTitle').innerText}]`;
    }
    if (mode === 'members') {
        return isMemberModalOpen()
            ? `${APP_TITLE} [${state.currentModalMember} 詳細]`
            : `${APP_TITLE} [メンバー一覧]`;
    }
    if (mode === 'records') {
        return `${APP_TITLE}${buildRecordsLabel()}`;
    }
    return APP_TITLE;
};

export const buildShareText = () => {
    const mode = state.currentAppMode || 'analytics';
    const title = buildShareTitle(mode);

    const paramStr = buildTabParams(mode, { forShare: true }).toString();
    const shareUrl = paramStr ? `${SHARE_BASE_URL}?${paramStr}` : SHARE_BASE_URL;

    let text = `${title}\n${shareUrl}\n\n${SHARE_SIGNATURE}`;
    if (mode === 'records') text = text.replace(EMOJI_RE, '');
    return text;
};

export const initShareButton = () => {
    const shareBtn = document.getElementById('dynamicShareBtn');
    if (!shareBtn) return;
    shareBtn.addEventListener('click', (e) => {
        e.preventDefault();
        const encodedText = encodeURIComponent(buildShareText());
        window.open(`https://x.com/intent/tweet?text=${encodedText}`, '_blank', 'noopener,noreferrer');
    });
};