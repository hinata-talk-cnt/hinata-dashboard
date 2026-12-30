// ==========================================
// 定数・特例ルールの一元管理
// ==========================================
// 値の変更が必要になったら、ここだけを直せば済むようにまとめています。
// （フェーズ1時点では、まだ既存コードからは参照されません）

// -------------------------
// 1. 特例日（集計除外扱い）
// -------------------------
// 連続記録 / パーフェクト月間 / アクティブ率の分母補正 / 注意書き の4箇所で共通利用
export const SPECIAL_DAY_STR = '2026/07/29';
export const SPECIAL_DAY_KEY = Number(SPECIAL_DAY_STR.replace(/\//g, '')); // 20260729
export const SPECIAL_DAY_TIME = new Date(SPECIAL_DAY_STR).getTime();       // ローカル0時のタイムスタンプ
export const SPECIAL_DAY_NOTICE = `※${SPECIAL_DAY_STR}は特例として集計除外`;
// 注意書きを表示する記録の種類
export const SPECIAL_DAY_RECORD_TYPES = ['streak', 'perfect_months', 'active_rate'];

export const isSpecialDayStr = (dateStr) => dateStr === SPECIAL_DAY_STR;
export const isSpecialDayKey = (key) => key === SPECIAL_DAY_KEY;

// -------------------------
// 2. add_data.json（追加データ）関連
// -------------------------
export const ADD_DATA_MONTHS = ['2023/08', '2023/09', '2023/10'];
export const ADD_DATA_PERIOD_VALUES = ADD_DATA_MONTHS.map(ym => `month:${ym}`);
export const ADD_DATA_GEN = '4';
export const ADD_DATA_EXCLUDED_MEMBERS = ['岸帆夏'];

/** 「全データ」チェックボックスを表示する対象メンバーか */
export const isAddDataTarget = (member) =>
    !!member &&
    String(member.gen) === ADD_DATA_GEN &&
    !ADD_DATA_EXCLUDED_MEMBERS.includes(member.name);

// -------------------------
// 3. 記録ページ
// -------------------------
export const TOP_N = 10;                       // 同率を含めて上位N位まで表示
export const HIGH_VOLUME_THRESHOLD = 10;       // 「高ボリューム日」とみなす件数
export const FIFTH_GEN = '5';                  // 「5期生以降」比較の基準期
export const DEFAULT_RECORD_START_STR = '2023/11/01';

// -------------------------
// 4. Xシェア
// -------------------------
export const APP_TITLE = '日向坂46メッセージ集計';
export const SHARE_BASE_URL = 'https://hinata-talk-cnt.com/';
export const SHARE_SIGNATURE = '#日向坂46メッセージ集計垢\n@hinata_talk_cnt';
