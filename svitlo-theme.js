/* Тема «Тю і де світло?» — застосовується в <head> до показу сторінки (lists.svitlo.theme: classic | xmas | easter) */
(function () {
  window.SvitloTheme = function (t) {
    if (t === undefined) { try { t = (JSON.parse(localStorage.getItem('lists.svitlo') || 'null') || {}).theme; } catch (_) { t = ''; } }
    if (t === 'xmas' || t === 'easter') document.documentElement.setAttribute('data-sv', t);
    else document.documentElement.removeAttribute('data-sv');
    return t === 'xmas' || t === 'easter' ? t : 'classic';
  };
  window.SvitloTheme();
})();
