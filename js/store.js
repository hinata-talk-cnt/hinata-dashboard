import { makePeriodMatcher, getPeriodRange, rangeOverlaps } from './dateUtils.js';

// ==========================================
// グローバル状態（State）の管理
// ==========================================

/**
 * アプリケーション全体の共有状態（State）
 * 各モジュール（ビュー、カレンダー、モーダル等）から参照・更新される単一のデータソース
 */
export const state = {
    // -------------------------
    // 1. マスターデータ
    // -------------------------
    allLogs: [],           // data.json から取得した全メッセージ集計データ
    baseLogs: [],          // allLogs から add_data.json 由来（additional: true）を除いた、通常の集計対象ログ
    allMembers: [],        // members.json から取得した全メンバーの基本情報
    memberMap: {},         // メンバー名をキーとした、メンバー情報への高速アクセス用辞書

    // -------------------------
    // 2. UI・表示状態
    // -------------------------
    chartInstance: null,   // モーダル内に描画している Chart.js のインスタンス（再描画時の破棄用）
    currentFilter: { type: 'month', value: '' }, // 現在選択されている集計期間（例: { type: 'year', value: '2024' }）
    currentAppMode: 'analytics',                 // 現在表示中のタブ（'analytics' | 'members' | 'records'）
    
    // -------------------------
    // 3. カレンダー用状態
    // -------------------------
    calYear: 0,            // 左サイドバーのカレンダーで表示中の「年」
    calMonth: 0,           // 左サイドバーのカレンダーで表示中の「月」（※0始まり: 0=1月, 11=12月）
    
    // -------------------------
    // 4. モーダル用状態
    // -------------------------
    currentModalMember: "", // 現在モーダルで詳細を表示しているメンバーの名前
    rankingList: [],        // 現在のランキング画面に表示されているメンバー順（モーダルの「次へ/前へ」で使用）
    catalogList: [],        // メンバー一覧画面に表示されているメンバー順（モーダルの「次へ/前へ」で使用）
    
    // -------------------------
    // 5. データ範囲・境界値
    // -------------------------
    minDateObj: null,       // 読み込んだ全データの中で最も古い日付（Dateオブジェクト）
    maxDateObj: null,       // 読み込んだ全データの中で最も新しい日付（Dateオブジェクト）
    latestValidDateStr: ""  // データが存在する最新の日付文字列（例: "2024/02/14"）。初期表示に使用
};

/**
 * 期別の数値（1〜5）を漢字表記（一期生〜）に変換するためのマッピング
 */
export const genKanji = { '1': '一期生', '2': '二期生', '3': '三期生', '4': '四期生', '5': '五期生' };

// ==========================================
// 共通ヘルパー関数
// ==========================================
// 日付・期間の実処理は dateUtils.js に集約。ここは従来の公開名（import元）を維持するための窓口。

/**
 * Dateオブジェクトを「YYYY/MM/DD」形式の文字列に変換
 * @param {Date} dObj - 変換したいDateオブジェクト
 * @returns {string} フォーマットされた日付文字列 (例: "2024/01/05")
 */
export { formatDateStr } from './dateUtils.js';

/**
 * 指定した日付文字列が、指定した集計期間（フィルター）に含まれているかを判定
 * ※ 大量のログを繰り返し判定する場合は、dateUtils.makePeriodMatcher で判定関数を1回だけ作って使う
 * @param {string} dateStr - 判定対象の日付文字列 (例: "2024/01/05")
 * @param {Object} filter - 判定基準となるフィルターオブジェクト ({ type, value })
 * @returns {boolean} 期間に含まれていれば true、そうでなければ false
 */
export const isDateInPeriod = (dateStr, filter) => makePeriodMatcher(filter)(dateStr);

/**
 * 指定したメンバーが、現在選択されている集計期間において「活動中（在籍中）」であったかを判定
 * （加入前の期間や、卒業後の期間のランキングから除外するために使用）
 * @param {Object} member - 判定対象のメンバーオブジェクト
 * @returns {boolean} 期間中に1日でも在籍していれば true
 */
export const isActiveMemberInPeriod = (member) =>
    rangeOverlaps(getPeriodRange(state.currentFilter), member.actualStartDate, member.actualEndDate);
