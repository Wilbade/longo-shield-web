// Configuração isolada do módulo Wil Karaokê (/karaoke/)
(function (global) {
  'use strict';

  var SUPABASE_URL = 'https://giikoiqpnzgmhcqiuvhs.supabase.co';
  var SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_dtsJRRjhIKGt3OMakg4gUQ_4K0LviLB';
  var EDGE_BUSCA_URL = SUPABASE_URL + '/functions/v1/karaoke-busca-yt';
  var BUCKET_SELFIES = 'karaoke-selfies';
  var MARCA = 'WIL KARAOKÊ';
  var SLOGAN = 'Sua festa. Sua voz.';

  var EMOJIS = ['🙈', '😂', '🙂', '👏', '❤️'];

  var STICKERS_TV = [
    { id: 'fogo', emoji: '🔥', texto: 'Tá pegando fogo!', cor: '#ff6b4a' },
    { id: 'show', emoji: '👏', texto: 'Que show!', cor: '#4ee39c' },
    { id: 'nota100', emoji: '💯', texto: 'Nota 100!', cor: '#f6d438' },
    { id: 'voz', emoji: '🎤', texto: 'Que vozeirão!', cor: '#38e8ff' },
    { id: 'dancar', emoji: '🕺', texto: 'Bora dançar!', cor: '#c084fc' },
    { id: 'sofrencia', emoji: '💔', texto: 'Sofrência pesada!', cor: '#ff5fa2' },
    { id: 'emocao', emoji: '😭', texto: 'Me emocionei!', cor: '#60a5fa' },
    { id: 'errou', emoji: '😂', texto: 'Errou a letra!', cor: '#fbbf24' },
    { id: 'saude', emoji: '🍻', texto: 'Saúde!', cor: '#34d399' },
    { id: 'lenda', emoji: '👑', texto: 'Lenda da festa!', cor: '#f59e0b' },
  ];

  var GENEROS = [
    'Mais Pedidas',
    'Sertanejo',
    'Pagode',
    'Rock Nacional',
    'MPB',
    'Pop',
    'Gospel',
    'Anos 80/90',
    'Infantil',
  ];

  function escapeHtml(str) {
    if (str === null || typeof str === 'undefined') return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function criarSupabase() {
    if (!global.supabase || !global.supabase.createClient) {
      throw new Error('Biblioteca Supabase JS não carregada');
    }
    return global.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      realtime: {
        params: { eventsPerSecond: 15 },
      },
    });
  }

  function baseUrlKaraoke() {
    var path = global.location.pathname;
    var dir = path.replace(/\/[^/]*$/, '/');
    return global.location.origin + dir;
  }

  function urlComandar(codigoComando) {
    return baseUrlKaraoke() + 'index.html?c=' + encodeURIComponent(codigoComando);
  }

  function urlEntrar(codigoFesta) {
    return baseUrlKaraoke() + 'index.html?s=' + encodeURIComponent(codigoFesta);
  }

  function inicialApelido(apelido) {
    var limpo = (apelido || '').trim();
    return limpo ? limpo.charAt(0).toUpperCase() : '?';
  }

  function calcularRanking(pedidos) {
    var mapa = {};
    (pedidos || []).forEach(function (p) {
      if (p.status !== 'concluido') return;
      var nomes = [p.apelido];
      if (p.dupla_apelido) nomes.push(p.dupla_apelido);
      nomes.forEach(function (nome) {
        if (!mapa[nome]) mapa[nome] = { apelido: nome, soma: 0, votos: 0, musicas: 0 };
        mapa[nome].musicas += 1;
        if (p.nota !== null && typeof p.nota !== 'undefined') {
          mapa[nome].soma += Number(p.nota);
          mapa[nome].votos += 1;
        }
      });
    });

    return Object.keys(mapa)
      .map(function (k) {
        var r = mapa[k];
        return {
          apelido: r.apelido,
          nota: r.votos > 0 ? Math.round((r.soma / r.votos) * 10) / 10 : null,
          musicas: r.musicas,
        };
      })
      .sort(function (a, b) {
        if (a.nota === null && b.nota === null) return b.musicas - a.musicas;
        if (a.nota === null) return 1;
        if (b.nota === null) return -1;
        if (b.nota !== a.nota) return b.nota - a.nota;
        return b.musicas - a.musicas;
      });
  }

  // Mascote SVG exclusivo do Wil Karaokê (microfone neon expressivo)
  function gerarMascoteSvg(pose) {
    var p = pose || 'heroi';
    var corBrilho = '#38e8ff';
    var olhos = '<circle cx="52" cy="60" r="4.5" fill="#050816"/><circle cx="76" cy="60" r="4.5" fill="#050816"/>';
    var boca = '<path d="M52 74 Q64 85 76 74" stroke="#050816" stroke-width="4.5" stroke-linecap="round" fill="none"/>';
    var extra = '';

    if (p === 'timido') {
      corBrilho = '#a78bfa';
      boca = '<path d="M55 76 Q64 72 73 76" stroke="#050816" stroke-width="4" stroke-linecap="round" fill="none"/>';
      extra = '<circle cx="44" cy="69" r="5" fill="#ff7aa8" opacity="0.7"/><circle cx="84" cy="69" r="5" fill="#ff7aa8" opacity="0.7"/>';
    } else if (p === 'comemorando' || p === 'cem' || p === 'alta') {
      corBrilho = '#f6d438';
      olhos = '<path d="M46 60 Q52 53 58 60" stroke="#050816" stroke-width="4" stroke-linecap="round" fill="none"/><path d="M70 60 Q76 53 82 60" stroke="#050816" stroke-width="4" stroke-linecap="round" fill="none"/>';
      boca = '<path d="M49 71 Q64 88 79 71 Z" fill="#050816"/>';
      extra = '<text x="16" y="34" font-size="22">✨</text><text x="94" y="34" font-size="22">🎶</text>';
    } else if (p === 'trofeu') {
      corBrilho = '#f6d438';
      olhos = '<path d="M46 60 Q52 54 58 60" stroke="#050816" stroke-width="4" stroke-linecap="round" fill="none"/><path d="M70 60 Q76 54 82 60" stroke="#050816" stroke-width="4" stroke-linecap="round" fill="none"/>';
      extra = '<text x="48" y="26" font-size="28">👑</text>';
    } else if (p === 'suspense') {
      corBrilho = '#ff8a6b';
      olhos = '<circle cx="52" cy="60" r="6" fill="#050816"/><circle cx="76" cy="60" r="6" fill="#050816"/><circle cx="54" cy="58" r="2" fill="#fff"/><circle cx="78" cy="58" r="2" fill="#fff"/>';
      boca = '<ellipse cx="64" cy="76" rx="7" ry="5" fill="#050816"/>';
    } else if (p === 'baixa' || p === 'pensando') {
      corBrilho = '#fb923c';
      boca = '<path d="M53 78 Q64 70 75 78" stroke="#050816" stroke-width="4" stroke-linecap="round" fill="none"/>';
      extra = '<text x="92" y="34" font-size="22">😅</text>';
    } else if (p === 'sem-voto') {
      corBrilho = '#94a3b8';
      boca = '<line x1="54" y1="75" x2="74" y2="75" stroke="#050816" stroke-width="4" stroke-linecap="round"/>';
      extra = '<text x="92" y="36" font-size="22">🦗</text>';
    } else {
      extra = '<text x="94" y="36" font-size="22">🎵</text>';
    }

    return (
      '<svg class="mascote-svg" viewBox="0 0 128 148" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<defs><radialGradient id="mg_' + p + '" cx="35%" cy="28%" r="75%">' +
      '<stop offset="0%" stop-color="#ffffff"/><stop offset="65%" stop-color="#e5ecff"/><stop offset="100%" stop-color="' + corBrilho + '"/></radialGradient></defs>' +
      '<ellipse cx="64" cy="138" rx="34" ry="7" fill="rgba(0,0,0,0.45)"/>' +
      '<rect x="54" y="96" width="20" height="34" rx="10" fill="#1e293b" stroke="' + corBrilho + '" stroke-width="3"/>' +
      '<rect x="42" y="124" width="44" height="10" rx="5" fill="#334155"/>' +
      '<rect x="30" y="22" width="68" height="80" rx="34" fill="url(#mg_' + p + ')" stroke="' + corBrilho + '" stroke-width="4"/>' +
      '<line x1="36" y1="42" x2="92" y2="42" stroke="rgba(5,8,22,0.14)" stroke-width="3" stroke-linecap="round"/>' +
      olhos + boca + extra +
      '</svg>'
    );
  }

  // Converte imagem de input file para WebP pequeno (< 80KB) client-side
  function comprimirSelfieWebP(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('Falha ao ler foto')); };
      reader.onload = function (ev) {
        var img = new Image();
        img.onerror = function () { reject(new Error('Imagem inválida')); };
        img.onload = function () {
          var size = 256;
          var canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          var c = canvas.getContext('2d');
          var minSide = Math.min(img.width, img.height);
          var sx = (img.width - minSide) / 2;
          var sy = (img.height - minSide) / 2;
          c.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
          canvas.toBlob(
            function (blob) {
              if (!blob) reject(new Error('Falha ao comprimir imagem'));
              else resolve(blob);
            },
            'image/webp',
            0.8
          );
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  global.escapeHtml = escapeHtml;
  global.WilConfig = {
    SUPABASE_URL: SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY: SUPABASE_PUBLISHABLE_KEY,
    EDGE_BUSCA_URL: EDGE_BUSCA_URL,
    BUCKET_SELFIES: BUCKET_SELFIES,
    MARCA: MARCA,
    SLOGAN: SLOGAN,
    EMOJIS: EMOJIS,
    STICKERS_TV: STICKERS_TV,
    GENEROS: GENEROS,
    escapeHtml: escapeHtml,
    criarSupabase: criarSupabase,
    urlComandar: urlComandar,
    urlEntrar: urlEntrar,
    inicialApelido: inicialApelido,
    calcularRanking: calcularRanking,
    gerarMascoteSvg: gerarMascoteSvg,
    comprimirSelfieWebP: comprimirSelfieWebP,
  };
})(window);
