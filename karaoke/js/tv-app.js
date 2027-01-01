// WIL KARAOKÊ — Controlador do Palco da TV (/karaoke/tv.html)
(function (global) {
  'use strict';

  global.wilKaraokeAbriu = true;

  var C = global.WilConfig;
  var F = global.WilFrases;
  var A = global.WilAudio;
  var escapeHtml = C.escapeHtml;

  var STORAGE_FESTA_ID = 'wil_karaoke_tv_festa_id';
  var CHAMADA_MS = 15000;
  var SUSPENSE_MS = 5000;
  var REVELACAO_MS = 7000;

  var supabase = null;
  var canalRealtime = null;
  var ytPlayer = null;
  var ytPronto = false;
  var ytPromise = null;

  var palcoEl = document.getElementById('tvPalco');
  var cenaEl = document.getElementById('tvCena');
  var videoWrapEl = document.getElementById('tvVideoWrap');
  var reacoesEl = document.getElementById('tvReacoes');
  var stickerSlotEl = document.getElementById('tvStickerSlot');
  var connStatusEl = document.getElementById('tvConnStatus');

  var estado = {
    tela: 'abrir', // abrir | carregando | erro | festa
    subTela: 'porta', // porta | menu | comandar | podio
    festa: null,
    pessoas: [],
    pedidos: [],
    comemorandoAbertura: false,
    alternarTop3: false,
    fraseFilaVazia: '',
    fraseChamada: '',
    fraseColuna: '',
    fraseRodape: '',
    ultimoPedidoChamadoId: null,
    // Player YouTube
    videoCarregadoPedidoId: null,
    videoPausadoLocal: false,
    ultimaAssinaturaSnapshot: '',
    videoComecou: false,
    videoAnuncio: false,
    pedirOkPlay: false,
    erroVideoMsg: null,
    // Detector de anúncio e travamento
    ultimoTempoYt: null,
    ticksParadoAnuncio: 0,
    ticksParadoSemIniciar: 0,
    ticksCarregando: 0,
    finalizandoPedidoId: null,
    // Emojis acumulados na música atual (gravados no banco ao concluir)
    emojisMusicaAtual: { '🙈': 0, '😂': 0, '🙂': 0, '👏': 0, '❤️': 0 },
    // Suspense e revelação da nota
    notaEmExibicao: null, // { notaObj, modo, revelada, inicioMs, frase, fraseSuspense }
    ultimaNotaVistaId: null,
    ultimoModoSuspense: 'emojis',
    // Menu focus index
    menuIdx: 0,
  };

  var timerTick = null;
  var timerSync = null;
  var timerTop3 = null;
  var timerSticker = null;

  // ===================== AUTO-ESCALA 960x540 =====================
  function ajustarEscala() {
    var sw = global.innerWidth / 960;
    var sh = global.innerHeight / 540;
    var s = Math.min(sw, sh);
    var left = (global.innerWidth - 960 * s) / 2;
    var top = (global.innerHeight - 540 * s) / 2;
    palcoEl.style.transform = 'translate(' + left + 'px, ' + top + 'px) scale(' + s + ')';
  }
  ajustarEscala();
  global.addEventListener('resize', ajustarEscala);

  function pedirWakeLock() {
    try {
      if (document.visibilityState === 'visible' && navigator.wakeLock && navigator.wakeLock.request) {
        navigator.wakeLock.request('screen').catch(function () {});
      }
    } catch (e) {}
  }
  document.addEventListener('visibilitychange', pedirWakeLock);

  function pedirFullscreen() {
    try {
      var el = document.documentElement;
      if (!document.fullscreenElement && el.requestFullscreen) {
        el.requestFullscreen().catch(function () {});
      }
    } catch (e) {}
  }

  // ===================== YOUTUBE IFRAME API =====================
  function carregarYouTubeAPI() {
    if (ytPromise) return ytPromise;
    ytPromise = new Promise(function (resolve) {
      if (global.YT && global.YT.Player) {
        resolve(global.YT);
        return;
      }
      global.onYouTubeIframeAPIReady = function () {
        if (global.YT) resolve(global.YT);
      };
      var sc = document.createElement('script');
      sc.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(sc);
    });
    return ytPromise;
  }

  function inicializarPlayer() {
    return carregarYouTubeAPI().then(function (YT) {
      if (ytPlayer) return;
      return new Promise(function (resolve) {
        ytPlayer = new YT.Player('ytPlayerMount', {
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 1,
            controls: 1,
            fs: 0,
            rel: 0,
            playsinline: 1,
            iv_load_policy: 3,
            modestbranding: 1,
            origin: global.location.origin,
          },
          events: {
            onReady: function () {
              ytPronto = true;
              resolve();
            },
            onStateChange: function (ev) {
              if (ev.data === 0) {
                aoTerminarVideo();
              } else if (ev.data === 5 && estado.festa && estado.festa.fase_palco === 'tocando') {
                // Se o vídeo ficou apenas "cued" (enfileirado), força o play automático
                try { ytPlayer.unMute(); ytPlayer.playVideo(); } catch (e) {}
              }
            },
            onError: function (ev) {
              aoErroVideo(ev.data);
            },
          },
        });
      });
    });
  }

  function tocarVideo(videoId) {
    inicializarPlayer().then(function () {
      if (!ytPlayer || !ytPronto) return;
      try {
        ytPlayer.unMute();
        ytPlayer.setVolume(100);
        ytPlayer.loadVideoById(videoId);
        setTimeout(function () {
          try {
            if (!ytPlayer || !ytPronto) return;
            var st = ytPlayer.getPlayerState();
            if (st === -1 || st === 5 || st === 2) {
              ytPlayer.unMute();
              ytPlayer.playVideo();
            }
          } catch (e) {}
        }, 350);
      } catch (e) {}
    });
  }

  function pararVideo() {
    if (!ytPlayer || !ytPronto) return;
    try { ytPlayer.stopVideo(); } catch (e) {}
  }

  function pausarVideo() {
    if (!ytPlayer || !ytPronto) return;
    try { ytPlayer.pauseVideo(); } catch (e) {}
  }

  function continuarVideo() {
    if (!ytPlayer || !ytPronto) return;
    try { ytPlayer.playVideo(); } catch (e) {}
  }

  function pularTrecho(deltaSegundos) {
    if (!ytPlayer || !ytPronto || !estado.videoComecou || estado.videoAnuncio) return;
    try {
      var atual = ytPlayer.getCurrentTime() || 0;
      var dur = ytPlayer.getDuration() || 0;
      var destino = Math.max(0, atual + deltaSegundos);
      if (dur > 15) destino = Math.min(destino, dur - 8);
      ytPlayer.seekTo(destino, true);
    } catch (e) {}
  }

  // ===================== HELPERS DE ESTADO =====================
  function mapaSelfies() {
    var m = {};
    estado.pessoas.forEach(function (p) {
      if (p.avatar_url) m[p.apelido] = p.avatar_url;
    });
    return m;
  }

  function avatarHtml(apelido, tamanho, extraClass) {
    var selfies = mapaSelfies();
    var src = selfies[apelido];
    var sz = tamanho + 'px';
    if (src) {
      return '<img class="tv-avatar ' + (extraClass || '') + '" src="' + escapeHtml(src) + '" alt="" style="width:' + sz + ';height:' + sz + '">';
    }
    return '<span class="tv-avatar ' + (extraClass || '') + '" style="width:' + sz + ';height:' + sz + ';font-size:' + Math.round(tamanho * 0.45) + 'px">' + escapeHtml(C.inicialApelido(apelido)) + '</span>';
  }

  function avatarCantorHtml(item, tamanho) {
    if (!item) return '';
    var dupla = item.dupla_apelido || item.dupla;
    if (!dupla) return avatarHtml(item.apelido, tamanho);
    return (
      '<span class="tv-dupla-avatars">' +
      avatarHtml(item.apelido, tamanho) +
      avatarHtml(dupla, Math.round(tamanho * 0.85)) +
      '</span>'
    );
  }

  function pedidoAtual() {
    if (!estado.festa || !estado.festa.pedido_atual_id) return null;
    return estado.pedidos.find(function (p) { return p.id === estado.festa.pedido_atual_id; }) || null;
  }

  function filaEsperando() {
    return estado.pedidos
      .filter(function (p) { return p.status === 'fila'; })
      .sort(function (a, b) {
        if (a.rodada !== b.rodada) return a.rodada - b.rodada;
        return Number(a.ordem) - Number(b.ordem);
      });
  }

  function segundosChamadaRestantes() {
    if (!estado.festa || !estado.festa.chamada_ate) return 0;
    var diff = Date.parse(estado.festa.chamada_ate) - Date.now();
    return Math.max(0, Math.ceil(diff / 1000));
  }

  function mostrarConfeteHtml() {
    var cores = ['#f0b429', '#e2432f', '#f1e7d2', '#2f8f83', '#d99c14'];
    var html = '<div class="confete" aria-hidden="true">';
    for (var i = 0; i < 28; i += 1) {
      var left = (i * 37) % 100;
      var delay = ((i * 7) % 15) * 0.14;
      var cor = cores[i % cores.length];
      html += '<i style="left:' + left + '%;animation-delay:' + delay.toFixed(2) + 's;background:' + cor + '"></i>';
    }
    html += '</div>';
    return html;
  }

  // ===================== REAÇÕES & STICKERS NA TV =====================
  function dispararEmojiNaTela(emoji, contar) {
    if (contar && C.EMOJIS.indexOf(emoji) !== -1) {
      estado.emojisMusicaAtual[emoji] = (estado.emojisMusicaAtual[emoji] || 0) + 1;
    }
    var span = document.createElement('span');
    span.className = 'tv-reacao-item';
    span.textContent = emoji;
    span.style.left = Math.floor(8 + Math.random() * 72) + '%';
    reacoesEl.appendChild(span);
    setTimeout(function () {
      if (span.parentNode) span.parentNode.removeChild(span);
    }, 2650);
  }

  function mostrarStickerNaTv(stickerId, apelido) {
    var st = C.STICKERS_TV.find(function (s) { return s.id === stickerId; });
    if (!st) return;
    // Reflete o card diretamente na pontuação da música atual (peso definido no card)
    if (Array.isArray(st.votos)) {
      st.votos.forEach(function (em) {
        if (C.EMOJIS.indexOf(em) !== -1) {
          estado.emojisMusicaAtual[em] = (estado.emojisMusicaAtual[em] || 0) + 1;
        }
      });
    }
    A.campainha();
    clearTimeout(timerSticker);
    stickerSlotEl.innerHTML =
      '<div class="tv-sticker-pop" style="--sticker-cor:' + escapeHtml(st.cor) + '">' +
      '<div class="tv-sticker-emoji">' + escapeHtml(st.emoji) + '</div>' +
      '<div>' +
      '<div class="tv-sticker-quem">📺 ' + escapeHtml(apelido || 'Convidado') + ' mandou</div>' +
      '<div class="tv-sticker-texto">' + escapeHtml(st.texto) + '</div>' +
      '</div></div>';
    timerSticker = setTimeout(function () {
      stickerSlotEl.innerHTML = '';
    }, 5200);
  }

  // ===================== FLUXO DE BANCO & REALTIME =====================
  async function carregarEstadoFesta(festaId) {
    var resF = await supabase.from('karaoke_festas').select('*').eq('id', festaId).maybeSingle();
    if (resF.error || !resF.data) return null;
    var resP = await supabase.from('karaoke_pessoas').select('*').eq('festa_id', festaId).eq('ativo', true).order('criado_em');
    var resQ = await supabase.from('karaoke_pedidos').select('*').eq('festa_id', festaId).order('rodada').order('ordem');

    aplicarSnapshot(resF.data, resP.data || [], resQ.data || []);
    return resF.data;
  }

  function aplicarSnapshot(festaNova, pessoasNovas, pedidosNovos) {
    var estadoAnterior = estado.festa ? estado.festa.estado : null;
    var anfitriaoAnterior = estado.festa ? estado.festa.anfitriao_id : null;

    estado.festa = festaNova;
    if (pessoasNovas) estado.pessoas = pessoasNovas;
    if (pedidosNovos) estado.pedidos = pedidosNovos;

    // Transição aguardando -> ativa: celebração de abertura!
    if (estadoAnterior === 'aguardando' && festaNova.estado === 'ativa') {
      estado.comemorandoAbertura = true;
      A.campainha();
      setTimeout(function () {
        estado.comemorandoAbertura = false;
        render();
      }, 3000);
    }

    // Se estava na tela de trocar anfitrião e o anfitrião mudou, volta pro palco
    if (estado.subTela === 'comandar' && anfitriaoAnterior && festaNova.anfitriao_id !== anfitriaoAnterior) {
      estado.subTela = 'porta';
      A.campainha();
    }

    // Festa encerrada -> exibe pódio automaticamente se houver notas
    if (estadoAnterior !== 'encerrada' && festaNova.estado === 'encerrada') {
      pararVideo();
      estado.subTela = 'podio';
      A.resultado('alta');
    }

    // Nova nota revelada?
    var un = festaNova.ultima_nota_json;
    if (un && un.pedidoId && un.pedidoId !== estado.ultimaNotaVistaId) {
      estado.ultimaNotaVistaId = un.pedidoId;
      iniciarAnimacaoNota(un);
    }

    // Evita re-renderizar o DOM da TV se nada mudou no snapshot (zero travadas durante o vídeo!)
    var assinatura = [
      festaNova.estado,
      festaNova.nome,
      festaNova.anfitriao_id,
      festaNova.codigo_comando,
      festaNova.fila_trancada,
      festaNova.pedido_atual_id,
      festaNova.fase_palco,
      festaNova.segurando,
      festaNova.ultima_nota_json ? festaNova.ultima_nota_json.pedidoId : '',
      estado.pessoas.length,
      estado.pedidos.map(function (p) { return p.id + ':' + p.status + ':' + p.rodada; }).join(','),
    ].join('|');

    if (assinatura === estado.ultimaAssinaturaSnapshot) {
      return;
    }
    estado.ultimaAssinaturaSnapshot = assinatura;

    // Renderiza primeiro para tornar o container do vídeo visível ANTES de chamar loadVideoById
    render();
    sincronizarPlayerComEstado();
  }

  function iniciarAnimacaoNota(notaObj) {
    var faixa = F.faixaNota(notaObj.nota);
    var temVoto = notaObj.nota !== null && typeof notaObj.nota !== 'undefined';
    var modo = null;
    if (temVoto) {
      modo = estado.ultimoModoSuspense === 'rufar' ? 'emojis' : 'rufar';
      estado.ultimoModoSuspense = modo;
    }

    estado.notaEmExibicao = {
      notaObj: notaObj,
      modo: modo,
      revelada: !temVoto,
      inicioMs: Date.now(),
      frase: F.sortear(faixa),
      fraseSuspense: F.sortear('suspense'),
      faixa: faixa,
    };

    if (temVoto) {
      A.rufar(SUSPENSE_MS);
      setTimeout(function () {
        if (!estado.notaEmExibicao || estado.notaEmExibicao.notaObj.pedidoId !== notaObj.pedidoId) return;
        estado.notaEmExibicao.revelada = true;
        A.pararRufar();
        A.resultado(faixa);
        render();
      }, SUSPENSE_MS);
    } else {
      A.resultado('sem-voto');
    }

    var totalMs = (temVoto ? SUSPENSE_MS : 0) + REVELACAO_MS;
    setTimeout(function () {
      if (!estado.notaEmExibicao || estado.notaEmExibicao.notaObj.pedidoId !== notaObj.pedidoId) return;
      estado.notaEmExibicao = null;
      // Garante 15s completos de chamada para o próximo cantor após a revelação da nota
      if (estado.festa && estado.festa.fase_palco === 'chamando' && !estado.festa.segurando) {
        var novoLimite = new Date(Date.now() + CHAMADA_MS).toISOString();
        estado.festa.chamada_ate = novoLimite;
        supabase
          .from('karaoke_festas')
          .update({ chamada_ate: novoLimite, atualizada_em: new Date().toISOString() })
          .eq('id', estado.festa.id)
          .then(function () {});
      }
      render();
    }, totalMs);
  }

  function sincronizarPlayerComEstado() {
    var atual = pedidoAtual();
    var fase = estado.festa ? estado.festa.fase_palco : 'livre';

    if (!atual || estado.festa.estado !== 'ativa' || fase === 'livre' || fase === 'chamando') {
      if (estado.videoCarregadoPedidoId !== null) {
        estado.videoCarregadoPedidoId = null;
        estado.videoComecou = false;
        estado.videoAnuncio = false;
        estado.pedirOkPlay = false;
        pararVideo();
      }
      if (atual && fase === 'chamando' && estado.ultimoPedidoChamadoId !== atual.id) {
        estado.ultimoPedidoChamadoId = atual.id;
        estado.fraseChamada = F.sortear('chamada');
        estado.fraseColuna = F.sortear('coluna');
        var fila = filaEsperando();
        var chaveRodape = estado.pessoas.length <= 1 ? 'rodapeSozinho' : fila.length === 0 ? 'rodapeUltima' : 'rodapeProxima';
        estado.fraseRodape = F.sortear(chaveRodape);
        A.campainha();
      }
      return;
    }

    // Fase tocando ou pausado
    if (estado.videoCarregadoPedidoId !== atual.id) {
      estado.videoCarregadoPedidoId = atual.id;
      estado.videoPausadoLocal = false;
      estado.videoComecou = false;
      estado.videoAnuncio = false;
      estado.pedirOkPlay = false;
      estado.ultimoTempoYt = null;
      estado.ticksParadoAnuncio = 0;
      estado.ticksParadoSemIniciar = 0;
      estado.ticksCarregando = 0;
      estado.finalizandoPedidoId = null;
      estado.emojisMusicaAtual = { '🙈': 0, '😂': 0, '🙂': 0, '👏': 0, '❤️': 0 };
      tocarVideo(atual.video_id);
    } else if (fase === 'pausado' && !estado.videoPausadoLocal) {
      estado.videoPausadoLocal = true;
      pausarVideo();
    } else if (fase === 'tocando' && estado.videoPausadoLocal) {
      estado.videoPausadoLocal = false;
      continuarVideo();
    }
  }

  async function iniciarMusicaDoChamado() {
    if (!estado.festa || estado.festa.fase_palco !== 'chamando' || !estado.festa.pedido_atual_id) return;
    if (estado.festa.segurando) return;
    if (estado.notaEmExibicao) return; // Aguarda terminar revelação da nota anterior!

    var pid = estado.festa.pedido_atual_id;
    estado.festa.fase_palco = 'tocando';
    estado.festa.chamada_ate = null;
    render();
    sincronizarPlayerComEstado();

    await supabase.from('karaoke_pedidos').update({ status: 'tocando' }).eq('id', pid);
    await supabase
      .from('karaoke_festas')
      .update({ fase_palco: 'tocando', chamada_ate: null, atualizada_em: new Date().toISOString() })
      .eq('id', estado.festa.id)
      .eq('pedido_atual_id', pid);
  }

  async function aoTerminarVideo() {
    var atual = pedidoAtual();
    if (!atual || estado.finalizandoPedidoId === atual.id) return;
    estado.finalizandoPedidoId = atual.id;
    pararVideo();
    await supabase.rpc('karaoke_finalizar_musica', {
      p_festa_id: estado.festa.id,
      p_pedido_id: atual.id,
      p_motivo: 'concluido',
      p_emojis: estado.emojisMusicaAtual,
    });
    await carregarEstadoFesta(estado.festa.id);
  }

  async function aoErroVideo(codigo) {
    var atual = pedidoAtual();
    if (!atual || estado.finalizandoPedidoId === atual.id) return;
    estado.finalizandoPedidoId = atual.id;
    pararVideo();
    estado.erroVideoMsg =
      'O YouTube bloqueou este vídeo (código ' + codigo + '). Pulando para a próxima sem atrapalhar a festa!';
    render();
    // Só desativa no catálogo se for bloqueio definitivo do YouTube (100/101/150), nunca por timeout/rede
    if (codigo === 100 || codigo === 101 || codigo === 150) {
      supabase.from('karaoke_catalogo').update({ embeddable: false }).eq('video_id', atual.video_id).then(function () {});
    }
    setTimeout(async function () {
      estado.erroVideoMsg = null;
      await supabase.rpc('karaoke_finalizar_musica', {
        p_festa_id: estado.festa.id,
        p_pedido_id: atual.id,
        p_motivo: 'erro',
        p_emojis: null,
      });
      await carregarEstadoFesta(estado.festa.id);
    }, 3800);
  }

  function conectarRealtime(festaId) {
    if (canalRealtime) {
      supabase.removeChannel(canalRealtime);
      canalRealtime = null;
    }

    canalRealtime = supabase
      .channel('wil-karaoke:' + festaId, { config: { broadcast: { self: false } } })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'karaoke_festas', filter: 'id=eq.' + festaId },
        function () { carregarEstadoFesta(festaId); }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'karaoke_pessoas', filter: 'festa_id=eq.' + festaId },
        function () { carregarEstadoFesta(festaId); }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'karaoke_pedidos', filter: 'festa_id=eq.' + festaId },
        function () { carregarEstadoFesta(festaId); }
      )
      .on('broadcast', { event: 'reacao' }, function (msg) {
        var payload = msg.payload || {};
        if (payload.emoji) dispararEmojiNaTela(payload.emoji, true);
      })
      .on('broadcast', { event: 'sticker' }, function (msg) {
        var payload = msg.payload || {};
        if (payload.stickerId) mostrarStickerNaTv(payload.stickerId, payload.apelido);
      })
      .on('broadcast', { event: 'pulo' }, function (msg) {
        var payload = msg.payload || {};
        if (typeof payload.segundos === 'number') pularTrecho(payload.segundos);
      })
      .subscribe(function (status) {
        connStatusEl.style.display = status === 'SUBSCRIBED' ? 'none' : 'block';
      });
  }

  async function abrirOuCriarFesta(forcarNova) {
    estado.tela = 'carregando';
    estado.subTela = 'porta';
    estado.notaEmExibicao = null;
    estado.ultimaNotaVistaId = null;
    render();

    try {
      var salvoId = !forcarNova ? localStorage.getItem(STORAGE_FESTA_ID) : null;
      var festa = null;
      if (salvoId) {
        var existente = await carregarEstadoFesta(salvoId);
        if (existente && existente.estado !== 'encerrada') {
          festa = existente;
        }
      }
      if (!festa) {
        var res = await supabase.rpc('karaoke_criar_festa');
        if (res.error || !res.data) throw new Error(res.error ? res.error.message : 'Erro ao criar sala');
        festa = res.data;
        localStorage.setItem(STORAGE_FESTA_ID, festa.id);
        aplicarSnapshot(festa, [], []);
      }

      estado.tela = 'festa';
      estado.fraseFilaVazia = F.sortear('filaVazia');
      conectarRealtime(festa.id);
      iniciarLoops();
      render();
    } catch (err) {
      console.error('Erro Wil Karaokê TV:', err);
      estado.tela = 'erro';
      render();
      setTimeout(function () { abrirOuCriarFesta(false); }, 5000);
    }
  }

  var timerYtMonitor = null;

  function iniciarLoops() {
    clearInterval(timerTick);
    clearInterval(timerYtMonitor);
    clearInterval(timerSync);
    clearInterval(timerTop3);

    // Loop rápido (350ms): somente contagem de 15s e animação de suspense (não roda durante o vídeo!)
    timerTick = setInterval(function () {
      if (estado.tela !== 'festa' || !estado.festa) return;

      if (estado.notaEmExibicao && !estado.notaEmExibicao.revelada) {
        render();
        return;
      }

      if (estado.festa.estado === 'ativa' && estado.festa.fase_palco === 'chamando') {
        var seg = segundosChamadaRestantes();
        if (seg <= 0 && !estado.festa.segurando && !estado.notaEmExibicao) {
          iniciarMusicaDoChamado();
        } else {
          render();
        }
      }
    }, 350);

    // Monitor leve do YouTube Player (1x por segundo — zero sobrecarga ou falsos disparos)
    timerYtMonitor = setInterval(function () {
      if (estado.tela !== 'festa' || !estado.festa) return;
      if (estado.festa.fase_palco !== 'tocando' || !ytPlayer || !ytPronto || !estado.videoCarregadoPedidoId) return;

      try {
        var st = ytPlayer.getPlayerState();
        var tempo = ytPlayer.getCurrentTime() || 0;

        if (st === 0) {
          aoTerminarVideo();
          return;
        }

        if (!estado.videoComecou && (st === -1 || st === 5)) {
          estado.ticksParadoSemIniciar += 1;
          if (estado.ticksParadoSemIniciar >= 4 && !estado.pedirOkPlay) {
            estado.pedirOkPlay = true;
            render();
          }
        } else {
          estado.ticksParadoSemIniciar = 0;
        }

        if (st === 1) {
          var avancou = estado.ultimoTempoYt !== null && tempo > estado.ultimoTempoYt + 0.25;
          estado.ultimoTempoYt = tempo;
          estado.ticksCarregando = 0;
          if (avancou) {
            var mudou = !estado.videoComecou || estado.videoAnuncio || estado.pedirOkPlay;
            estado.videoComecou = true;
            estado.videoAnuncio = false;
            estado.pedirOkPlay = false;
            estado.ticksParadoAnuncio = 0;
            if (mudou) render();
          } else if (!estado.videoComecou) {
            // Anúncio pre-roll antes da música começar: aguarda 3s reais parado em st=1
            estado.ticksParadoAnuncio += 1;
            if (estado.ticksParadoAnuncio >= 3 && !estado.videoAnuncio) {
              estado.videoAnuncio = true;
              render();
            }
          }
        } else if (st === 3 && !estado.videoComecou) {
          // Só considera travado se nunca chegou a iniciar após 60 segundos reais
          estado.ticksCarregando += 1;
          if (estado.ticksCarregando >= 60) {
            aoErroVideo('timeout');
          }
        }
      } catch (e) {}
    }, 1000);

    // Fallback de sincronização a cada 15s (Realtime já entrega em tempo real; diff evita re-render ocioso)
    timerSync = setInterval(function () {
      if (estado.tela === 'festa' && estado.festa) {
        carregarEstadoFesta(estado.festa.id);
      }
    }, 15000);

    // Alterna QR de entrada com Top 3 quando a fila está vazia
    timerTop3 = setInterval(function () {
      if (estado.tela === 'festa' && estado.festa && estado.festa.estado === 'ativa' && estado.festa.fase_palco === 'livre') {
        estado.fraseFilaVazia = F.sortear('filaVazia');
        var ranking = C.calcularRanking(estado.pedidos).filter(function (r) { return r.nota !== null; });
        estado.alternarTop3 = ranking.length > 0 ? !estado.alternarTop3 : false;
        render();
      }
    }, 16000);
  }

  // ===================== RENDERIZAÇÃO DAS TELAS =====================
  function mostrarVideoPalco() {
    var atual = pedidoAtual();
    return Boolean(
      estado.tela === 'festa' &&
      estado.festa &&
      estado.festa.estado === 'ativa' &&
      estado.subTela === 'porta' &&
      atual &&
      (estado.festa.fase_palco === 'tocando' || estado.festa.fase_palco === 'pausado') &&
      !estado.erroVideoMsg &&
      !estado.notaEmExibicao
    );
  }

  function render() {
    var emPalco = mostrarVideoPalco();
    videoWrapEl.classList.toggle('escondido', !emPalco);
    cenaEl.classList.toggle('em-palco', emPalco);
    if (!emPalco) stickerSlotEl.innerHTML = '';

    var html = '';
    var focoSeletor = null;

    if (estado.tela === 'abrir') {
      html =
        '<section class="tv-tela">' +
        '<div class="tv-logo"><span class="tv-logo-nome">' + escapeHtml(C.MARCA) + '</span><span class="tv-logo-balao">Palco TV</span></div>' +
        '<div class="tv-centro">' +
        '<div class="tv-mascote">' + C.gerarMascoteSvg('timido') + '</div>' +
        '<div class="tv-pilha">' +
        '<h1 class="tv-grande">Aperte <em>OK</em> para<br>abrir o palco!</h1>' +
        '<p class="tv-medio">A TV vira o karaokê e cada amigo escolhe as músicas pelo celular.</p>' +
        '<button type="button" id="btnAbrirTv" class="tv-botao">OK · Abrir o Wil Karaokê</button>' +
        '</div></div>' +
        '<p class="tv-rodape">Está no celular? <a href="index.html">Abrir o controle do celular</a></p>' +
        '</section>';
      focoSeletor = '#btnAbrirTv';
    } else if (estado.tela === 'carregando') {
      html =
        '<section class="tv-tela">' +
        '<div class="tv-logo"><span class="tv-logo-nome">' + escapeHtml(C.MARCA) + '</span></div>' +
        '<div class="tv-centro"><div class="tv-pilha" style="text-align:center"><h1 class="tv-grande">Preparando o palco… 🎤</h1><p class="tv-medio">Conectando a sala em tempo real</p></div></div>' +
        '<p class="tv-rodape">' + escapeHtml(C.SLOGAN) + '</p>' +
        '</section>';
    } else if (estado.tela === 'erro') {
      html =
        '<section class="tv-tela">' +
        '<div class="tv-logo"><span class="tv-logo-nome">' + escapeHtml(C.MARCA) + '</span></div>' +
        '<div class="tv-centro"><div class="tv-pilha" style="text-align:center"><h1 class="tv-grande">Sem conexão agora…</h1><p class="tv-medio">Tentando reconectar automaticamente em segundos.</p></div></div>' +
        '<p class="tv-rodape">Verifique o Wi-Fi da TV</p>' +
        '</section>';
    } else if (estado.festa.estado === 'aguardando') {
      var linkHost = C.urlComandar(estado.festa.codigo_comando);
      html =
        '<section class="tv-tela">' +
        '<div class="tv-logo"><span class="tv-logo-nome">' + escapeHtml(C.MARCA) + '</span><span class="tv-logo-balao">Nova Festa</span></div>' +
        '<div class="tv-centro">' +
        '<div class="tv-qr-box" style="width:290px;height:290px">' + global.WilQR.svg(linkHost) + '</div>' +
        '<div class="tv-pilha">' +
        '<h1 class="tv-grande">Quem vai<br><em>comandar</em><br>a festa?</h1>' +
        '<p class="tv-medio">Aponte a câmera do celular para o QR Code</p>' +
        '<p class="tv-pequeno">Os convidados entram logo depois.</p>' +
        '<div class="tv-codigo-pill">CÓDIGO HOST: ' + escapeHtml(estado.festa.codigo_comando) + '</div>' +
        '</div>' +
        '<div class="tv-mascote tv-mascote-media">' + C.gerarMascoteSvg('heroi') + '</div>' +
        '</div>' +
        '<p class="tv-rodape">' + escapeHtml(C.SLOGAN) + '</p>' +
        '</section>';
    } else if (estado.comemorandoAbertura) {
      html =
        '<section class="tv-tela">' +
        mostrarConfeteHtml() +
        '<div class="tv-logo"><span class="tv-logo-nome">' + escapeHtml(C.MARCA) + '</span></div>' +
        '<div class="tv-centro">' +
        '<div class="tv-mascote">' + C.gerarMascoteSvg('comemorando') + '</div>' +
        '<div class="tv-pilha">' +
        '<h1 class="tv-grande">Festa <em>aberta!</em> 🎉</h1>' +
        '<p class="tv-medio">' + escapeHtml(estado.festa.nome) + ' — agora chama a galera!</p>' +
        '</div></div>' +
        '<p class="tv-rodape">Anfitrião: ' + escapeHtml(estado.festa.anfitriao_apelido || '') + '</p>' +
        '</section>';
    } else if (estado.erroVideoMsg) {
      html =
        '<section class="tv-tela">' +
        '<div class="tv-logo"><span class="tv-logo-nome">' + escapeHtml(C.MARCA) + '</span></div>' +
        '<div class="tv-centro">' +
        '<div class="tv-mascote tv-mascote-media">' + C.gerarMascoteSvg('pensando') + '</div>' +
        '<div class="tv-pilha">' +
        '<h1 class="tv-grande">Ops… vídeo indisponível!</h1>' +
        '<p class="tv-medio">' + escapeHtml(estado.erroVideoMsg) + '</p>' +
        '</div></div>' +
        '<p class="tv-rodape">Avançando automaticamente…</p>' +
        '</section>';
    } else if (estado.notaEmExibicao && !emPalco) {
      html = renderTelaNota(estado.notaEmExibicao);
    } else if (estado.festa.estado === 'encerrada' || estado.subTela === 'podio') {
      html = renderTelaPodio();
      focoSeletor = '#btnNovaFesta';
    } else if (estado.subTela === 'menu') {
      html =
        '<section class="tv-tela">' +
        '<div class="tv-logo"><span class="tv-logo-nome">' + escapeHtml(estado.festa.nome) + '</span><span class="tv-logo-balao">Menu da TV</span></div>' +
        '<div class="tv-centro">' +
        '<div class="tv-pilha">' +
        '<h1 class="tv-grande">Menu da TV</h1>' +
        '<div class="tv-opcoes">' +
        '<button type="button" class="tv-opcao" data-menu="0" id="btnMenuVoltar">⬅️ Voltar para a festa</button>' +
        '<button type="button" class="tv-opcao" data-menu="1" id="btnMenuTrocar">👑 Trocar quem comanda</button>' +
        '<button type="button" class="tv-opcao perigo" data-menu="2" id="btnMenuEncerrar">🏆 Encerrar festa e ver Pódio</button>' +
        '</div></div></div>' +
        '<p class="tv-rodape">Use as setas ↑ ↓ e aperte OK no controle</p>' +
        '</section>';
      focoSeletor = '[data-menu="' + estado.menuIdx + '"]';
    } else if (estado.subTela === 'comandar') {
      var linkTroca = C.urlComandar(estado.festa.codigo_comando);
      html =
        '<section class="tv-tela">' +
        '<div class="tv-logo"><span class="tv-logo-nome">' + escapeHtml(estado.festa.nome) + '</span></div>' +
        '<button type="button" class="tv-canto" id="btnVoltarPorta">OK · Voltar</button>' +
        '<div class="tv-centro">' +
        '<div class="tv-qr-box" style="width:280px;height:280px">' + global.WilQR.svg(linkTroca) + '</div>' +
        '<div class="tv-pilha">' +
        '<h1 class="tv-grande">Quem vai<br><em>comandar</em> agora?</h1>' +
        '<p class="tv-medio">Aponte a câmera do celular para assumir o controle.</p>' +
        '<p class="tv-pequeno">A fila e as notas continuam intactas.</p>' +
        '<div class="tv-codigo-pill">HOST: ' + escapeHtml(estado.festa.codigo_comando) + '</div>' +
        '</div></div>' +
        '<p class="tv-rodape">Anfitrião atual: ' + escapeHtml(estado.festa.anfitriao_apelido || '') + '</p>' +
        '</section>';
      focoSeletor = '#btnVoltarPorta';
    } else if (estado.festa.fase_palco === 'chamando' && pedidoAtual()) {
      html = renderTelaChamando(pedidoAtual());
      focoSeletor = '#btnAbrirMenu';
    } else if (emPalco && pedidoAtual()) {
      html = renderTelaTocando(pedidoAtual());
      if (estado.pedirOkPlay) focoSeletor = '#btnForcarPlay';
      else if (estado.festa.fase_palco === 'pausado') focoSeletor = '#btnAbrirMenu';
    } else {
      html = renderTelaPortaOuTop3();
      focoSeletor = '#btnAbrirMenu';
    }

    cenaEl.innerHTML = html;
    ligarEventosTela();

    if (focoSeletor) {
      var btn = cenaEl.querySelector(focoSeletor);
      if (btn && document.activeElement !== btn) {
        try { btn.focus(); } catch (e) {}
      }
    }
  }

  function renderTelaPortaOuTop3() {
    var ranking = C.calcularRanking(estado.pedidos).filter(function (r) { return r.nota !== null; }).slice(0, 3);
    if (estado.alternarTop3 && ranking.length > 0) {
      var degrausHtml = ranking
        .map(function (r, idx) {
          var pos = idx + 1;
          return (
            '<div class="tv-degrau tv-degrau-' + pos + '">' +
            (pos === 1 ? '<div style="font-size:28px;line-height:1">👑</div>' : '') +
            avatarHtml(r.apelido, pos === 1 ? 74 : 60) +
            '<div class="tv-degrau-nome">' + escapeHtml(r.apelido) + '</div>' +
            '<div class="tv-degrau-nota">' + escapeHtml(F.formatarNota100(r.nota)) + '</div>' +
            '<div class="tv-degrau-bloco">' + pos + '</div>' +
            '</div>'
          );
        })
        .join('');

      return (
        '<section class="tv-tela">' +
        '<div class="tv-logo"><span class="tv-logo-nome">' + escapeHtml(estado.festa.nome) + '</span><span class="tv-logo-balao">Top 3 da Noite</span></div>' +
        '<button type="button" class="tv-canto" id="btnAbrirMenu">OK · Menu</button>' +
        '<div class="tv-podio-wrap">' +
        '<h1 class="tv-grande">Quem tá <em>mandando bem</em> 🏆</h1>' +
        '<div class="tv-degraus">' + degrausHtml + '</div>' +
        '</div>' +
        '<p class="tv-rodape">Escaneie o QR no celular para pedir a próxima música!</p>' +
        '</section>'
      );
    }

    var linkSala = C.urlEntrar(estado.festa.codigo);
    var totalPedidos = estado.pedidos.filter(function (p) { return p.status !== 'removido'; }).length;
    var rodape = totalPedidos > 0
      ? '<span class="tv-mascote-mini">' + C.gerarMascoteSvg('pensando') + '</span> ' + escapeHtml(estado.fraseFilaVazia || F.sortear('filaVazia'))
      : 'Ninguém na fila ainda. Escaneie o QR e solte a voz! 🎤';

    return (
      '<section class="tv-tela">' +
      '<div class="tv-logo"><span class="tv-logo-nome">' + escapeHtml(C.MARCA) + '</span><span class="tv-logo-balao">' + escapeHtml(estado.pessoas.length) + ' na festa</span></div>' +
      '<button type="button" class="tv-canto" id="btnAbrirMenu">OK · Menu</button>' +
      '<div class="tv-centro">' +
      '<div class="tv-qr-box" style="width:280px;height:280px">' + global.WilQR.svg(linkSala) + '</div>' +
      '<div class="tv-pilha">' +
      '<h1 class="tv-grande">Bora cantar em<br><em>' + escapeHtml(estado.festa.nome) + '</em>?</h1>' +
      '<p class="tv-medio">Aponte a câmera do celular para entrar na fila</p>' +
      '<div class="tv-codigo-pill">SALA: ' + escapeHtml(estado.festa.codigo) + '</div>' +
      '</div>' +
      '<div class="tv-mascote tv-mascote-media">' + C.gerarMascoteSvg('heroi') + '</div>' +
      '</div>' +
      '<p class="tv-rodape">' + rodape + '</p>' +
      '</section>'
    );
  }

  function renderTelaChamando(atual) {
    var seg = segundosChamadaRestantes();
    var pct = Math.min(100, (seg * 1000 / CHAMADA_MS) * 100);
    var nome = F.nomeCantor(atual);
    var chamadaTexto = (estado.fraseChamada || 'Agora é a vez de {nome}! 🎤').replace('{nome}', '<em>' + escapeHtml(nome) + '</em>');
    var fila = filaEsperando();
    var prox = fila[0] ? F.nomeCantor(fila[0]) : null;
    var sozinho = estado.pessoas.length <= 1;

    return (
      '<section class="tv-tela">' +
      '<div class="tv-logo"><span class="tv-logo-nome">' + escapeHtml(estado.festa.nome) + '</span><span class="tv-logo-balao">Rodada ' + escapeHtml(atual.rodada) + '</span></div>' +
      '<button type="button" class="tv-canto" id="btnAbrirMenu">OK · Menu</button>' +
      '<div class="tv-chamada">' +
      avatarCantorHtml(atual, sozinho ? 140 : 190) +
      '<div class="tv-pilha">' +
      '<h1 class="tv-vez">' + chamadaTexto + '</h1>' +
      '<div class="tv-musica-box">' +
      '<span class="tv-musica-titulo">🎵 ' + escapeHtml(atual.titulo) + '</span>' +
      (atual.artista ? '<span class="tv-musica-artista">' + escapeHtml(atual.artista) + '</span>' : '') +
      '</div></div>' +
      (sozinho
        ? '<div style="text-align:center"><div class="tv-qr-box" style="width:190px;height:190px">' + global.WilQR.svg(C.urlEntrar(estado.festa.codigo)) + '</div><div class="tv-pequeno" style="margin-top:6px">Sala ' + escapeHtml(estado.festa.codigo) + '</div></div>'
        : '') +
      '</div>' +
      '<div class="tv-contagem' + (estado.festa.segurando ? ' parada' : '') + '">' +
      '<span class="tv-contagem-num">' + (estado.festa.segurando ? '⏸️' : seg + 's') + '</span>' +
      '<span class="tv-contagem-barra"><i style="width:' + pct.toFixed(1) + '%"></i></span>' +
      '</div>' +
      '<p class="tv-rodape">' +
      (prox ? 'Depois: <b style="color:#fff">' + escapeHtml(prox) + '</b> · ' : '') +
      escapeHtml(estado.festa.segurando ? 'Anfitrião segurando a contagem…' : estado.fraseRodape) +
      '</p>' +
      '</section>'
    );
  }

  function renderTelaTocando(atual) {
    var fila = filaEsperando();
    var nome = F.nomeCantor(atual);
    var linkSala = C.urlEntrar(estado.festa.codigo);
    var pausado = estado.festa.fase_palco === 'pausado';

    var proximosHtml = fila
      .slice(0, 3)
      .map(function (p, i) {
        return (
          '<div>' +
          '<div class="tv-coluna-rot">' + (i === 0 ? 'Próximo' : 'Depois') + '</div>' +
          '<div class="tv-prox-nome' + (i > 0 ? ' tv-prox-depois' : '') + '">' + escapeHtml(F.nomeCantor(p)) + '</div>' +
          '</div>'
        );
      })
      .join('');

    var faixaEsq = '';
    if (estado.pedirOkPlay && !pausado) {
      faixaEsq =
        '<button type="button" id="btnForcarPlay" class="tv-botao" style="margin:0;padding:6px 16px;font-size:16px">OK · Iniciar vídeo</button>' +
        '<span class="tv-faixa-texto"><em>' + escapeHtml(nome) + '</em> · ' + escapeHtml(atual.titulo) + '</span>';
    } else if (pausado) {
      faixaEsq = '<span class="tv-faixa-texto">⏸️ Pausado por <em>' + escapeHtml(estado.festa.anfitriao_apelido || 'Anfitrião') + '</em> · ' + escapeHtml(nome) + ' continua já já</span>';
    } else if (estado.videoAnuncio) {
      faixaEsq = '<span class="tv-faixa-texto">📺 Intervalo comercial · já já <em>' + escapeHtml(nome) + '</em> solta a voz!</span>';
    } else {
      faixaEsq =
        avatarCantorHtml(atual, 36) +
        '<span class="tv-faixa-texto"><em>' + escapeHtml(nome) + '</em> — ' + escapeHtml(atual.titulo) + '</span>';
    }

    return (
      '<section class="tv-tela em-palco" style="padding:0">' +
      '<div class="tv-coluna">' +
      '<div class="tv-qr-box" style="width:108px;height:108px;padding:6px;border-radius:14px">' + global.WilQR.svg(linkSala) + '</div>' +
      '<div class="tv-coluna-convite">' + escapeHtml(estado.fraseColuna || 'Bora cantar! 🎤') + '</div>' +
      '<div class="tv-coluna-cod">' + escapeHtml(estado.festa.codigo) + '</div>' +
      '<div class="tv-proximos">' +
      (estado.festa.fila_trancada
        ? '<div class="tv-coluna-rot tv-fila-fechada">🔒 Últimas ' + (fila.length + 1) + '</div>'
        : '<div class="tv-coluna-rot">Rodada ' + escapeHtml(atual.rodada) + '</div>') +
      (proximosHtml || '<div class="tv-prox-depois">Palco livre depois!</div>') +
      '</div></div>' +
      '<div class="tv-faixa">' +
      '<div class="tv-faixa-esq">' + faixaEsq + '</div>' +
      (pausado
        ? '<button type="button" class="tv-canto" style="position:static" id="btnAbrirMenu">OK · Menu</button>'
        : '<span class="tv-faixa-badge">🎉 Mande emojis pelo celular!</span>') +
      '</div>' +
      '</section>'
    );
  }

  function renderTelaNota(n) {
    var obj = n.notaObj;
    var nome = F.nomeCantor(obj);
    var notaAlvo = obj.nota !== null ? Number(F.formatarNota100(obj.nota)) : null;

    if (!n.revelada) {
      var decorrido = Date.now() - n.inicioMs;
      var prog = Math.min(1, decorrido / SUSPENSE_MS);
      var ease = 1 - Math.pow(1 - prog, 3);

      if (n.modo === 'emojis') {
        var alturaPct = Math.round(((60 + (notaAlvo - 60) * ease) - 55) / 45 * 100);
        var contagem = Math.round((obj.totalVotos || 1) * Math.min(1, prog * 1.15));
        return (
          '<section class="tv-tela">' +
          '<div class="tv-logo"><span class="tv-logo-nome">' + escapeHtml(C.MARCA) + '</span></div>' +
          '<div class="tv-centro">' +
          '<div class="tv-pilha">' +
          avatarCantorHtml(obj, 96) +
          '<div class="tv-nota-quem">Contando os emojis<br>de <em>' + escapeHtml(nome) + '</em>…</div>' +
          '<div style="font-size:34px;letter-spacing:6px">🙈 😂 🙂 👏 ❤️</div>' +
          '<div style="font-size:26px;font-weight:800;color:var(--cyan)">' + contagem + ' reações</div>' +
          '</div>' +
          '<div class="tv-mascote tv-treme">' + C.gerarMascoteSvg('suspense') + '</div>' +
          '<div class="tv-termo-wrap"><div class="tv-termo">' +
          '<div class="tv-termo-tubo"><i style="height:' + Math.max(8, Math.min(100, alturaPct)) + '%"></i></div>' +
          '<div class="tv-termo-bulbo"></div>' +
          '</div></div></div>' +
          '<p class="tv-rodape">Segura a emoção…</p>' +
          '</section>'
        );
      }

      // Modo Roleta + Rufar de Tambores
      var numRoleta = decorrido > SUSPENSE_MS - 450 ? notaAlvo : 60 + Math.floor(Math.random() * 41);
      var fraseSusp = (n.fraseSuspense || 'E a nota de {nome} é…').replace('{nome}', '<em>' + escapeHtml(nome) + '</em>');
      return (
        '<section class="tv-tela">' +
        '<div class="tv-logo"><span class="tv-logo-nome">' + escapeHtml(C.MARCA) + '</span></div>' +
        '<div class="tv-centro">' +
        '<div class="tv-mascote tv-treme">' + C.gerarMascoteSvg('suspense') + '</div>' +
        '<div class="tv-pilha">' +
        avatarCantorHtml(obj, 88) +
        '<div class="tv-nota-quem">' + fraseSusp + '</div>' +
        '<div class="tv-nota-num">' + numRoleta + '</div>' +
        '<div style="font-size:42px">🥁</div>' +
        '</div></div>' +
        '<p class="tv-rodape">Rufem os tambores!</p>' +
        '</section>'
      );
    }

    // Nota revelada!
    var confete = obj.nota !== null && Number(obj.nota) >= 9 ? mostrarConfeteHtml() : '';
    return (
      '<section class="tv-tela">' +
      confete +
      '<div class="tv-logo"><span class="tv-logo-nome">' + escapeHtml(C.MARCA) + '</span></div>' +
      '<div class="tv-centro">' +
      '<div class="tv-mascote">' + C.gerarMascoteSvg(n.faixa) + '</div>' +
      '<div class="tv-pilha">' +
      avatarCantorHtml(obj, 84) +
      (obj.nota === null
        ? '<div class="tv-nota-quem"><em>' + escapeHtml(nome) + '</em> cantou!</div>'
        : '<div class="tv-nota-quem"><em>' + escapeHtml(nome) + '</em> tirou</div><div class="tv-nota-num">' + escapeHtml(F.formatarNota100(obj.nota)) + '</div>') +
      '<p class="tv-nota-frase">' + escapeHtml(n.frase) + '</p>' +
      '</div></div>' +
      '<p class="tv-rodape">🎵 ' + escapeHtml(obj.titulo || '') + '</p>' +
      '</section>'
    );
  }

  function renderTelaPodio() {
    var ranking = C.calcularRanking(estado.pedidos).filter(function (r) { return r.nota !== null; }).slice(0, 3);
    var p1 = ranking[0];
    var p2 = ranking[1];
    var p3 = ranking[2];
    var ordem = [
      { item: p2, pos: 2 },
      { item: p1, pos: 1 },
      { item: p3, pos: 3 },
    ];

    var degrausHtml = ordem
      .filter(function (o) { return Boolean(o.item); })
      .map(function (o) {
        return (
          '<div class="tv-degrau tv-degrau-' + o.pos + '">' +
          (o.pos === 1 ? '<div style="font-size:34px;line-height:1">👑</div>' : '') +
          avatarHtml(o.item.apelido, o.pos === 1 ? 92 : 72) +
          '<div class="tv-degrau-nome">' + escapeHtml(o.item.apelido) + '</div>' +
          '<div class="tv-degrau-nota">' + escapeHtml(F.formatarNota100(o.item.nota)) + '</div>' +
          '<div class="tv-degrau-bloco">' + o.pos + '</div>' +
          '</div>'
        );
      })
      .join('');

    return (
      '<section class="tv-tela">' +
      mostrarConfeteHtml() +
      '<div class="tv-logo"><span class="tv-logo-nome">' + escapeHtml(C.MARCA) + '</span><span class="tv-logo-balao">Fim da Festa</span></div>' +
      '<button type="button" class="tv-canto" id="btnNovaFesta">OK · Nova festa</button>' +
      '<div class="tv-podio-wrap">' +
      '<h1 class="tv-grande">Pódio de <em>' + escapeHtml(estado.festa ? estado.festa.nome : 'Hoje') + '</em> 🏆</h1>' +
      (degrausHtml
        ? '<div class="tv-degraus">' + degrausHtml + '</div>'
        : '<div class="tv-centro"><div class="tv-mascote">' + C.gerarMascoteSvg('comemorando') + '</div><div class="tv-pilha"><h2 class="tv-grande">Acabou! Os vizinhos <em>agradecem</em> 😂</h2><p class="tv-medio">Valeu pela festa!</p></div></div>') +
      '</div>' +
      '<p class="tv-rodape">O card do pódio está liberado no celular para salvar e mandar no grupo! 📱</p>' +
      '</section>'
    );
  }

  // ===================== EVENTOS & CONTROLE REMOTO TV =====================
  function ligarEventosTela() {
    var btnAbrir = document.getElementById('btnAbrirTv');
    if (btnAbrir) {
      btnAbrir.onclick = function () {
        A.desbloquear();
        pedirFullscreen();
        pedirWakeLock();
        inicializarPlayer();
        abrirOuCriarFesta(false);
      };
    }

    var btnMenu = document.getElementById('btnAbrirMenu');
    if (btnMenu) {
      btnMenu.onclick = function () {
        estado.subTela = 'menu';
        estado.menuIdx = 0;
        render();
      };
    }

    var btnVoltar = document.getElementById('btnVoltarPorta') || document.getElementById('btnMenuVoltar');
    if (btnVoltar) {
      btnVoltar.onclick = function () {
        estado.subTela = 'porta';
        render();
      };
    }

    var btnTrocar = document.getElementById('btnMenuTrocar');
    if (btnTrocar) {
      btnTrocar.onclick = function () {
        estado.subTela = 'comandar';
        render();
      };
    }

    var btnEncerrar = document.getElementById('btnMenuEncerrar');
    if (btnEncerrar) {
      btnEncerrar.onclick = async function () {
        if (!estado.festa) return;
        pararVideo();
        await supabase
          .from('karaoke_festas')
          .update({ estado: 'encerrada', fase_palco: 'livre', pedido_atual_id: null, atualizada_em: new Date().toISOString() })
          .eq('id', estado.festa.id);
        await carregarEstadoFesta(estado.festa.id);
      };
    }

    var btnNova = document.getElementById('btnNovaFesta');
    if (btnNova) {
      btnNova.onclick = function () {
        localStorage.removeItem(STORAGE_FESTA_ID);
        abrirOuCriarFesta(true);
      };
    }

    var btnPlay = document.getElementById('btnForcarPlay');
    if (btnPlay) {
      btnPlay.onclick = function () {
        estado.pedirOkPlay = false;
        continuarVideo();
        render();
      };
    }
  }

  // Navegação D-Pad de controle remoto da TV (Setas + Voltar)
  document.addEventListener('keydown', function (ev) {
    if (estado.subTela === 'menu') {
      if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        estado.menuIdx = Math.min(2, estado.menuIdx + 1);
        render();
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        estado.menuIdx = Math.max(0, estado.menuIdx - 1);
        render();
      } else if (ev.key === 'Escape' || ev.key === 'Backspace') {
        ev.preventDefault();
        estado.subTela = 'porta';
        render();
      }
    } else if (estado.subTela === 'comandar' && (ev.key === 'Escape' || ev.key === 'Backspace')) {
      ev.preventDefault();
      estado.subTela = 'porta';
      render();
    }
  });

  // Inicialização
  supabase = C.criarSupabase();
  render();
})(window);
