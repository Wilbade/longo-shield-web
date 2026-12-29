// Fallback em ES5 puro (2009) para Smart TVs com navegador muito antigo
(function () {
  if (window.wilKaraokeAbriu) return;
  if (!/SMART-TV|SmartTV|NetCast|Web0S|HbbTV/i.test(navigator.userAgent)) return;
  var app = document.getElementById('app-tv') || document.getElementById('app-cel');
  if (!app) return;
  app.innerHTML =
    '<div style="max-width:960px;margin:0 auto;padding:6% 5%;color:#fff;font-family:Arial,sans-serif;font-size:28px;line-height:1.45;text-align:center">' +
    '<div style="font-size:72px;margin-bottom:16px">🎤</div>' +
    '<h1 style="font-size:42px;margin:0 0 18px;color:#f6d438">O navegador desta TV é antigo demais para o Wil Karaokê</h1>' +
    '<p style="margin:0 0 16px">Dica rápida: abra pelo <b>Mi TV / Fire Stick</b> (Brave, Firefox ou TV Bro) ou ligue um <b>notebook pelo cabo HDMI</b> e acesse esta página.</p>' +
    '<p style="margin:0;font-size:20px;color:#a6b0cc">Se sua TV for recente, tente atualizar a página.</p>' +
    '</div>';
  document.body.style.background = '#050816';
})();
