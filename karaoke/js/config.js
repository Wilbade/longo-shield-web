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
    { id: 'fogo', emoji: '🔥', texto: 'Tá pegando fogo!', cor: '#e2432f', votos: ['❤️', '❤️'] },
    { id: 'show', emoji: '👏', texto: 'Show de Bola!', cor: '#2f8f83', votos: ['👏', '👏'] },
    { id: 'nota100', emoji: '💯', texto: 'Nota 100!', cor: '#f0b429', votos: ['❤️', '❤️'] },
    { id: 'voz', emoji: '🎤', texto: 'Profissional não vale!', cor: '#2f8f83', votos: ['❤️', '❤️'] },
    { id: 'dancar', emoji: '🤦', texto: 'Só por Jesus!', cor: '#e2432f', votos: ['🙈', '🙈'] },
    { id: 'sofrencia', emoji: '💔', texto: 'Sofrência pesada!', cor: '#e2432f', votos: ['👏', '🙂'] },
    { id: 'emocao', emoji: '😭', texto: 'Me emocionei!', cor: '#2f8f83', votos: ['👏', '👏'] },
    { id: 'errou', emoji: '😂', texto: 'Errou a letra!', cor: '#f0b429', votos: ['😂', '🙈'] },
    { id: 'saude', emoji: '😭', texto: 'Se chorar, a pontuação dobra!', cor: '#f0b429', votos: ['❤️', '❤️'] },
    { id: 'lenda', emoji: '👑', texto: 'Lenda da festa!', cor: '#f0b429', votos: ['❤️', '❤️'] },
  ];

  var GENEROS = [
    'Mais Pedidas',
    'Sertanejo',
    'Pagode',
    'Rock Nacional',
    'Rock Internacional',
    'MPB',
    'Pop',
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

  // Ilustração própria: microfone retrô chapado (sem rostinho, sem brilho)
  function gerarMascoteSvg(pose) {
    var p = pose || 'heroi';
    var INK = '#16120f';
    var PAPER = '#f1e7d2';
    var RED = '#e2432f';
    var MUSTARD = '#f0b429';
    var TEAL = '#2f8f83';

    var faixa = RED;
    var corpo = MUSTARD;
    var fundo = '';
    var extra = '';
    var giro = 0;

    if (p === 'comemorando' || p === 'cem' || p === 'alta' || p === 'trofeu') {
      fundo = '<polygon points="64,2 74,22 96,12 92,36 118,38 100,56 120,74 96,78 102,102 80,92 64,112 48,92 26,102 32,78 8,74 28,56 10,38 36,36 32,12 54,22" fill="' + RED + '" opacity="0.9"/>';
      faixa = MUSTARD;
      corpo = PAPER;
      if (p === 'trofeu') {
        extra = '<polygon points="44,10 52,0 64,8 76,0 84,10 80,18 48,18" fill="' + MUSTARD + '" stroke="' + INK + '" stroke-width="3" stroke-linejoin="round"/>';
      }
    } else if (p === 'timido') {
      giro = -9;
      faixa = TEAL;
      extra = '<circle cx="104" cy="30" r="3.5" fill="' + PAPER + '"/><circle cx="112" cy="22" r="2.5" fill="' + PAPER + '" opacity=".7"/>';
    } else if (p === 'suspense') {
      extra =
        '<path d="M14 30 l12 8 M10 52 h14 M14 74 l12 -8" stroke="' + MUSTARD + '" stroke-width="4" stroke-linecap="round"/>' +
        '<path d="M114 30 l-12 8 M118 52 h-14 M114 74 l-12 -8" stroke="' + MUSTARD + '" stroke-width="4" stroke-linecap="round"/>';
    } else if (p === 'pensando' || p === 'baixa' || p === 'media') {
      giro = p === 'baixa' ? 8 : 0;
      faixa = p === 'media' ? TEAL : RED;
      extra = '<text x="98" y="38" font-family="Anton, Impact, sans-serif" font-size="34" fill="' + MUSTARD + '">' + (p === 'media' ? '!' : '?') + '</text>';
    } else if (p === 'sem-voto') {
      faixa = '#6b6055';
      corpo = '#a89a86';
      extra = '<text x="92" y="34" font-family="Space Mono, monospace" font-size="15" font-weight="700" fill="' + PAPER + '" opacity=".75">zzz</text>';
    } else {
      extra =
        '<path d="M102 30 q9 16 0 32" stroke="' + MUSTARD + '" stroke-width="4" fill="none" stroke-linecap="round"/>' +
        '<path d="M112 22 q14 24 0 48" stroke="' + MUSTARD + '" stroke-width="4" fill="none" stroke-linecap="round" opacity=".6"/>' +
        '<path d="M26 30 q-9 16 0 32" stroke="' + MUSTARD + '" stroke-width="4" fill="none" stroke-linecap="round"/>';
    }

    var grade =
      '<rect x="38" y="16" width="52" height="62" rx="26" fill="' + PAPER + '" stroke="' + INK + '" stroke-width="4"/>' +
      '<g stroke="' + INK + '" stroke-width="2.5" opacity=".5">' +
      '<line x1="50" y1="27" x2="78" y2="27"/><line x1="43" y1="36" x2="85" y2="36"/>' +
      '<line x1="41" y1="45" x2="87" y2="45"/><line x1="41" y1="54" x2="87" y2="54"/>' +
      '<line x1="43" y1="63" x2="85" y2="63"/><line x1="64" y1="18" x2="64" y2="76"/></g>';

    return (
      '<svg class="mascote-svg" viewBox="0 0 128 148" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      fundo +
      '<g transform="rotate(' + giro + ' 64 140)">' +
      grade +
      '<rect x="34" y="74" width="60" height="12" rx="2" fill="' + faixa + '" stroke="' + INK + '" stroke-width="4"/>' +
      '<path d="M44 86 H84 L75 114 H53 Z" fill="' + corpo + '" stroke="' + INK + '" stroke-width="4" stroke-linejoin="round"/>' +
      '<rect x="59" y="114" width="10" height="18" fill="' + PAPER + '" stroke="' + INK + '" stroke-width="3"/>' +
      '<rect x="38" y="130" width="52" height="10" rx="2" fill="' + PAPER + '" stroke="' + INK + '" stroke-width="3"/>' +
      '</g>' +
      extra +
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
