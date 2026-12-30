// ==========================================
// 日付・期間ユーティリティ
// ==========================================
// 日付文字列は "YYYY/MM/DD"（ゼロ埋め）が前提です。
// 「日付キー」= y*10000 + m*100 + d の数値。数値比較だけで期間判定ができ、Date生成が不要になります。
// （フェーズ1時点では、まだ既存コードからは参照されません）

export const pad2 = (n) => String(n).padStart(2, '0');

/** Date → "YYYY/MM/DD" */
export const formatDateStr = (d) =>
    `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}`;

/** (年, 月1-12, 日) → 日付キー */
export const dateKey = (y, m, d) => y * 10000 + m * 100 + d;

/** "YYYY/MM/DD" → 日付キー */
export const dateStrToKey = (str) => {
    const [y, m, d] = str.split('/').map(Number);
    return dateKey(y, m, d);
};

/** Date → 日付キー */
export const dateToKey = (d) => dateKey(d.getFullYear(), d.getMonth() + 1, d.getDate());

/** "YYYY/MM/DD" → ローカル0時のDate */
export const parseDateStr = (str) => {
    const [y, m, d] = str.split('/').map(Number);
    return new Date(y, m - 1, d);
};

// ==========================================
// 集計期間（フィルター）
// ==========================================

/**
 * フィルター { type, value } から期間の範囲を1回だけ計算する。
 * @returns {null | {invalid: true} | {startKey, endKey, start: Date, end: Date}}
 *   null        : 全期間（無制限）
 *   {invalid}   : 未知のtype（isDateInPeriod では常に false 扱い）
 *   それ以外    : startKey/endKey は日付キー、start は0:00:00.000、end は23:59:59.999
 */
export const getPeriodRange = ({ type, value }) => {
    if (type === 'all') return null;

    const mk = (sy, sm, sd, ey, em, ed) => ({
        startKey: dateKey(sy, sm, sd),
        endKey: dateKey(ey, em, ed),
        start: new Date(sy, sm - 1, sd, 0, 0, 0, 0),
        end: new Date(ey, em - 1, ed, 23, 59, 59, 999)
    });

    switch (type) {
        case 'day': {
            const [y, m, d] = String(value).split('/').map(Number);
            return mk(y, m, d, y, m, d);
        }
        case 'month': {
            const [y, m] = String(value).split('/').map(Number);
            return mk(y, m, 1, y, m, new Date(y, m, 0).getDate());
        }
        case 'year': {
            const y = Number(value);
            return mk(y, 1, 1, y, 12, 31);
        }
        case 'h1': {
            const y = Number(value);
            return mk(y, 1, 1, y, 6, 30);
        }
        case 'h2': {
            const y = Number(value);
            return mk(y, 7, 1, y, 12, 31);
        }
        case 'custom': {
            const [s, e] = String(value).split('_');
            if (!s || !e) return { invalid: true }; // 形式不正（従来は例外で落ちていたケース）
            const [sy, sm, sd] = s.split('/').map(Number);
            const [ey, em, ed] = e.split('/').map(Number);
            return mk(sy, sm, sd, ey, em, ed);
        }
        default:
            return { invalid: true };
    }
};

/** 日付キーが範囲に含まれるか（null=全期間は常にtrue、invalidは常にfalse） */
export const isKeyInRange = (key, range) => {
    if (range === null) return true;
    if (range.invalid) return false;
    return key >= range.startKey && key <= range.endKey;
};

/**
 * 期間判定関数を1回の範囲計算で作る（ログ全件ループ向け）。
 * 従来の isDateInPeriod と同じく、dateStr が空なら（全期間でも）false。
 */
export const makePeriodMatcher = (filter) => {
    const range = getPeriodRange(filter);
    return (dateStr) => !!dateStr && isKeyInRange(dateStrToKey(dateStr), range);
};

/**
 * 期間と在籍期間（start〜end）が1日でも重なるか。
 * 従来の isActiveMemberInPeriod と同じく、全期間・未知のtypeは true。
 */
export const rangeOverlaps = (range, start, end) => {
    if (range === null || range.invalid) return true;
    return range.end >= start && range.start <= end;
};

// ==========================================
// 「完了月」の境界（最新データが月末でなければ、当月は集計対象外）
// ==========================================

/**
 * @param {Date} maxD - データ上の最新日
 * @returns {{year:number, month0:number, month:number, ym0:number, ymStr:string, isEndOfMonth:boolean}}
 *   month0: 0始まり（views.js の compM 相当）、month: 1始まり（modal.js の compM 相当）
 *   ym0   : year*100+month0（views.js の compYM 相当）
 *   ymStr : "YYYY/MM"（modal.js の compYMStr 相当）
 */
export const getCompletedMonthBoundary = (maxD) => {
    const isEndOfMonth = new Date(maxD.getFullYear(), maxD.getMonth() + 1, 0).getDate() === maxD.getDate();
    let year = maxD.getFullYear();
    let month0 = maxD.getMonth();
    if (!isEndOfMonth) {
        month0--;
        if (month0 < 0) { month0 = 11; year--; }
    }
    return {
        year,
        month0,
        month: month0 + 1,
        ym0: year * 100 + month0,
        ymStr: `${year}/${pad2(month0 + 1)}`,
        isEndOfMonth
    };
};

// ==========================================
// 連続した日付リスト
// ==========================================

/**
 * start〜end（両端含む）の全日付を返す。Dateの再生成を避けたい呼び出し側向けに
 * 文字列・日付キー・Dateをセットで持たせる。
 * @returns {Array<{str: string, key: number, date: Date}>}
 */
export const buildDateList = (start, end) => {
    const list = [];
    const y = start.getFullYear(), m = start.getMonth(), d = start.getDate();
    for (let i = 0; ; i++) {
        const date = new Date(y, m, d + i);
        if (date > end) break;
        list.push({ str: formatDateStr(date), key: dateToKey(date), date });
    }
    return list;
};
