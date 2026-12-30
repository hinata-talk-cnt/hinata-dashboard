// ==========================================
// ランキング表示の共通ヘルパー
// ==========================================
// views.js / modal.js に約14箇所複製されている「順位付け」「TOP10抽出」「行HTML生成」を共通化するための部品。
// （フェーズ1時点では、まだ既存コードからは参照されません）
import { TOP_N } from './config.js';

// ---------- 文字列エスケープ ----------

export const escapeHtml = (s) =>
    String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

const jsStr = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/**
 * onclick 属性に入れる呼び出し文字列を作る。
 * jsCall('window.openModal', '小坂菜緒', 'all:all') → "window.openModal('小坂菜緒', 'all:all')"
 * 引数内の ' や \ はJS文字列としてエスケープされる（属性としてのエスケープは rankRowHtml が行う）。
 */
export const jsCall = (fn, ...args) => `${fn}(${args.map(jsStr).join(', ')})`;

// ---------- 順位付け ----------

/**
 * 降順に並んだリストへ「同率は同順位、次は人数分スキップ」の順位（1始まり）を振る。
 * @returns {number[]} list と同じ長さの順位配列
 */
export const assignRanks = (list, getValue = (r) => r.count) => {
    const ranks = new Array(list.length);
    let rank = 1;
    list.forEach((item, i) => {
        if (i > 0 && getValue(item) < getValue(list[i - 1])) rank = i + 1;
        ranks[i] = rank;
    });
    return ranks;
};

/** 降順リストから、同率を含めて上位n位までを抽出 */
export const applyTopNWithTies = (list, getValue = (r) => r.count, n = TOP_N) => {
    if (list.length <= n) return list;
    const threshold = getValue(list[n - 1]);
    return list.filter(item => getValue(item) >= threshold);
};

/** 1位を100%としたバー幅(%) */
export const barWidthPct = (value, max) => (max > 0 ? (value / max) * 100 : 0);

// ---------- HTML生成 ----------

/** 1列目（名前欄）でよく使う太字スタイル */
export const LABEL_STYLE_BOLD = 'width:140px;font-weight:bold';

const barCellHtml = ({ widthPct, color, valueText, valueStyle }) => {
    const txtStyle = valueStyle ? ` style="${valueStyle}"` : '';
    return `<div class="bar-wrap"><div class="bar-bg"><div class="bar-fill" style="width:${widthPct}%;background:${color}"></div></div><div class="bar-txt"${txtStyle}>${valueText}</div></div>`;
};

/**
 * ランキング1行分の <tr> を作る。
 * @param {Object}  o
 * @param {?number} o.rank          順位。null なら順位列そのものを出さない（全員達成日リスト用）
 * @param {number}  [o.rankColWidth=40]  順位列の幅(px)。ランキング画面/モーダルは50、記録ページは40
 * @param {string}  o.labelHtml     名前欄の中身（HTML。サブ表記などを含めてよい）
 * @param {string}  [o.labelCellStyle]  名前欄 <td> のstyle
 * @param {string}  [o.onclick]     onclick に入れるJS（jsCall の戻り値）。空なら属性なし
 * @param {number}  o.widthPct      バー幅(%)
 * @param {string}  o.color         バー色
 * @param {string|number} o.valueText   バー右の数値表記
 * @param {string}  [o.valueStyle]  数値欄のstyle（例: 'width:60px'）
 */
export const rankRowHtml = ({
    rank = null,
    rankColWidth = 40,
    labelHtml,
    labelCellStyle = 'width:140px',
    onclick = '',
    widthPct,
    color,
    valueText,
    valueStyle = ''
}) => {
    const onclickAttr = onclick ? ` onclick="${escapeHtml(onclick)}"` : '';
    const rankCell = rank === null
        ? ''
        : `<td style="width:${rankColWidth}px;text-align:center"><span class="rank-num ${rank <= 3 ? `rank-${rank}` : ''}">${rank}</span></td>`;
    return `<tr${onclickAttr}>${rankCell}<td style="${labelCellStyle}">${labelHtml}</td><td>${barCellHtml({ widthPct, color, valueText, valueStyle })}</td></tr>`;
};

/** 行HTML（配列または連結済み文字列）をランキングテーブルで包む */
export const rankTableHtml = (rows) =>
    `<table class="ranking-table"><tbody>${Array.isArray(rows) ? rows.join('') : rows}</tbody></table>`;
