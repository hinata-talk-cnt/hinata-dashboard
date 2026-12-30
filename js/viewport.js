// ==========================================
// PC表示 / スマホ表示の切り替え
// ==========================================
// 選択はlocalStorage（キー: isPCView）に保存する。

export const initViewportToggle = () => {
    const toggleBtn = document.getElementById('toggleViewBtn');
    const viewportMeta = document.querySelector('meta[name="viewport"]');
    const warningBanner = document.getElementById('mobileWarningBanner');
    const warningText = document.getElementById('warningText');

    // 記憶している設定を読み込む
    let isPCView = false;
    try { isPCView = localStorage.getItem('isPCView') === 'true'; } catch (e) {}

    // 表示を切り替える関数
    const applyView = () => {
        if (isPCView) {
            // PC表示モード
            viewportMeta.setAttribute('content', 'width=1200');
            if (toggleBtn) toggleBtn.innerHTML = '📱 スマホ表示';
            if (warningText) warningText.innerHTML = '💡 現在PCレイアウトで表示中';

            // 画面幅が1200pxになるとCSSでバナーが消えてしまうのを防ぐ
            if (warningBanner) warningBanner.style.display = 'flex';
        } else {
            // スマホ表示モード（通常）
            viewportMeta.setAttribute('content', 'width=device-width, initial-scale=1.0');
            if (toggleBtn) toggleBtn.innerHTML = '💻 PC表示';
            if (warningText) warningText.innerHTML = '⚠️ 当サイトはPC環境での閲覧を推奨しています';

            // スタイルを空にして、CSSの本来のルール（PCなら隠す、スマホなら出す）に戻す
            if (warningBanner) warningBanner.style.display = '';
        }
    };

    // ページ読み込み時に実行
    applyView();

    // ボタンが押された時の処理
    if (toggleBtn) {
        toggleBtn.addEventListener('click', () => {
            isPCView = !isPCView; // 状態を反転
            try { localStorage.setItem('isPCView', isPCView); } catch (e) {}
            applyView(); // 画面に反映
        });
    }
};
