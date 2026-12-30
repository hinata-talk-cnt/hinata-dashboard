// ==========================================
// Xシェアボタン
// ==========================================
// 現在の表示（タブ・期間・メンバー・記録の種類）から投稿文とURLを動的に生成する。
import { state } from './store.js';
import { APP_TITLE, SHARE_BASE_URL, SHARE_SIGNATURE } from './config.js';
import { buildTabParams, isMemberModalOpen } from './urlState.js';

// 絵文字・異体字セレクタ・ZWJ を除去するための正規表現（記録タブのシェア文で使用）
const EMOJI_RE = /[\p{Extended_Pictographic}\uFE0F\u200D]/gu;

/** 記録タブ用タイトル: 「[日次記録: 送信件数 (5期生以降)]」形式 */
const buildRecordsLabel = () => {
    const rtSelect = document.getElementById('recordTypeSelector');
    const selectedOption = rtSelect.options[rtSelect.selectedIndex];

    // 選ばれた項目のテキストから絵文字を除去（前後の空白も削除）
    const rtText = selectedOption.text.replace(EMOJI_RE, '').trim();

    // 親（optgroup）のラベルから「日次記録」などを抽出（"▼" と "(Daily)" 部分を削る）
    let category = '記録';
    const parentOptGroup = selectedOption.parentElement;
    if (parentOptGroup && parentOptGroup.tagName === 'OPTGROUP') {
        category = parentOptGroup.label.replace(/▼\s*|\s*\(.*?\)/g, '').trim();
    }

    const cb = document.getElementById('recordSince5thGen');
    const is5thOnly = !!(cb && cb.checked);
    return ` [${category}: ${rtText}${is5thOnly ? ' (5期生以降)' : ''}]`;
};

/** タブごとのタイトル（アプリ名 + 括弧書き） */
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

/** 投稿本文（タイトル + URL + ハッシュタグ/アカウント）を組み立てる */
export const buildShareText = () => {
    const mode = state.currentAppMode || 'analytics';
    const title = buildShareTitle(mode);

    const paramStr = buildTabParams(mode, { forShare: true }).toString();
    const shareUrl = paramStr ? `${SHARE_BASE_URL}?${paramStr}` : SHARE_BASE_URL;

    let text = `${title}\n${shareUrl}\n\n${SHARE_SIGNATURE}`;
    // 記録タブ時は全体から絵文字が消えるよう置換
    if (mode === 'records') text = text.replace(EMOJI_RE, '');
    return text;
};

/** シェアボタンにクリックイベントを登録 */
export const initShareButton = () => {
    const shareBtn = document.getElementById('dynamicShareBtn');
    if (!shareBtn) return;
    shareBtn.addEventListener('click', (e) => {
        e.preventDefault();
        const encodedText = encodeURIComponent(buildShareText());
        window.open(`https://x.com/intent/tweet?text=${encodedText}`, '_blank', 'noopener,noreferrer');
    });
};
