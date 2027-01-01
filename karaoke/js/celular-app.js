// WIL KARAOKÊ — Controle Remoto Mobile (/karaoke/index.html)
(function (global) {
  'use strict';

  global.wilKaraokeAbriu = true;

  var C = global.WilConfig;
  var F = global.WilFrases;
  var escapeHtml = C.escapeHtml;

  var STORAGE_SESSAO = 'wil_karaoke_cel_sessao_v1';
  var STORAGE_RASCUNHO = 'wil_karaoke_rascunho_v1';

  var supabase = null;
  var canalRealtime = null;
  var rootEl = document.getElementById('app-cel');
  var modalRootEl = document.getElementById('celModalRoot');
  var toastRootEl = document.getElementById('celToastRoot');

  var estado = {
    modo: 'inicio', // inicio | comandar | entrar | festa
    aba: 'pedir', // pedir | palco | fila | placar | comandar
    codigoParam: '',
    festaPreview: null,
    festa: null,
    pessoa: null,
    pessoas: [],
    pedidos: [],
    catalogo: [],
    generoAtivo: 'Mais Pedidas',
    termoBusca: '',
    resultadosYt: null,
    buscandoYt: false,
    avisoBusca: '',
    // Selfie temporária e rascunho do formulário (sobrevive à câmera/permissão no Android)
    selfieBlob: null,
    selfiePreviewUrl: '',
    rascunhoApelido: '',
    rascunhoNomeFesta: '',
    // Cooldowns anti-spam
    ultimoEmojiMs: 0,
    ultimoStickerMs: 0,
    ultimaVezNotificadaId: null,
  };

  var timerToast = null;
  var timerSync = null;

  // ===================== TOAST & VIBRAÇÃO =====================
  function mostrarToast(msg) {
    clearTimeout(timerToast);
    toastRootEl.innerHTML = '<div class="cel-toast">' + escapeHtml(msg) + '</div>';
    timerToast = setTimeout(function () {
      toastRootEl.innerHTML = '';
    }, 3200);
  }

  function vibrar(ms) {
    try {
      if (navigator.vibrate) navigator.vibrate(ms || 25);
    } catch (e) {}
  }

  function salvarSessao(festaId, pessoaId) {
    try {
      localStorage.setItem(STORAGE_SESSAO, JSON.stringify({ festaId: festaId, pessoaId: pessoaId }));
    } catch (e) {}
  }

  function lerSessaoSalva() {
    try {
      var raw = localStorage.getItem(STORAGE_SESSAO);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function limparSessao() {
    try { localStorage.removeItem(STORAGE_SESSAO); } catch (e) {}
  }

  function salvarRascunhoForm() {
    try {
      sessionStorage.setItem(
        STORAGE_RASCUNHO,
        JSON.stringify({
          apelido: estado.rascunhoApelido || '',
          nomeFesta: estado.rascunhoNomeFesta || '',
        })
      );
    } catch (e) {}
  }

  function carregarRascunhoForm() {
    try {
      var raw = sessionStorage.getItem(STORAGE_RASCUNHO);
      if (!raw) return;
      var d = JSON.parse(raw);
      if (d && d.apelido && !estado.rascunhoApelido) estado.rascunhoApelido = d.apelido;
      if (d && d.nomeFesta && !estado.rascunhoNomeFesta) estado.rascunhoNomeFesta = d.nomeFesta;
    } catch (e) {}
  }

  function limparRascunhoForm() {
    estado.rascunhoApelido = '';
    estado.rascunhoNomeFesta = '';
    try { sessionStorage.removeItem(STORAGE_RASCUNHO); } catch (e) {}
  }

  // ===================== HELPERS =====================
  function souAnfitriao() {
    return Boolean(estado.festa && estado.pessoa && estado.festa.anfitriao_id === estado.pessoa.id);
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

  function mapaSelfies() {
    var m = {};
    estado.pessoas.forEach(function (p) {
      if (p.avatar_url) m[p.apelido] = p.avatar_url;
    });
    return m;
  }

  function avatarCelHtml(apelido, urlOpcional) {
    var src = urlOpcional || mapaSelfies()[apelido];
    if (src) {
      return '<img class="cel-avatar" src="' + escapeHtml(src) + '" alt="">';
    }
    return '<span class="cel-avatar">' + escapeHtml(C.inicialApelido(apelido)) + '</span>';
  }

  async function subirSelfie(festaId) {
    if (!estado.selfieBlob) return null;
    var nomeArq = festaId + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.webp';
    var up = await supabase.storage
      .from(C.BUCKET_SELFIES)
      .upload(nomeArq, estado.selfieBlob, { contentType: 'image/webp', upsert: true });
    if (up.error) return null;
    var pub = supabase.storage.from(C.BUCKET_SELFIES).getPublicUrl(nomeArq);
    return pub && pub.data ? pub.data.publicUrl : null;
  }

  // ===================== CARREGAMENTO & REALTIME =====================
  async function carregarCatalogo() {
    var res = await supabase
      .from('karaoke_catalogo')
      .select('video_id, titulo, artista, genero, thumbnail, popularidade')
      .eq('embeddable', true)
      .order('popularidade', { ascending: false })
      .limit(220);
    if (!res.error && res.data) {
      estado.catalogo = res.data;
    }
  }

  async function atualizarEstadoFesta() {
    if (!estado.festa) return;
    var fid = estado.festa.id;
    var resF = await supabase.from('karaoke_festas').select('*').eq('id', fid).maybeSingle();
    if (resF.error || !resF.data) return;

    var resP = await supabase.from('karaoke_pessoas').select('*').eq('festa_id', fid).eq('ativo', true).order('criado_em');
    var resQ = await supabase.from('karaoke_pedidos').select('*').eq('festa_id', fid).order('rodada').order('ordem');

    estado.festa = resF.data;
    estado.pessoas = resP.data || [];
    estado.pedidos = resQ.data || [];

    if (estado.pessoa) {
      var eu = estado.pessoas.find(function (p) { return p.id === estado.pessoa.id; });
      if (!eu) {
        // Removido pelo anfitrião
        limparSessao();
        estado.festa = null;
        estado.pessoa = null;
        estado.modo = 'inicio';
        mostrarToast('Você saiu da festa.');
        render();
        return;
      }
      estado.pessoa = eu;
    }

    // Vibra se acabou de chegar a minha vez!
    var atual = pedidoAtual();
    if (
      atual &&
      estado.pessoa &&
      (atual.pessoa_id === estado.pessoa.id || atual.dupla_pessoa_id === estado.pessoa.id) &&
      estado.festa.fase_palco === 'chamando' &&
      estado.ultimaVezNotificadaId !== atual.id
    ) {
      estado.ultimaVezNotificadaId = atual.id;
      vibrar([120, 80, 180]);
      mostrarToast('🎤 É A SUA VEZ! Vai pro palco!');
    }

    // Não recria o DOM inteiro se o usuário estiver digitando (evita fechar o teclado do celular!)
    if (usuarioEstaDigitando()) {
      var btnFila = rootEl.querySelector('[data-aba="fila"] span:last-child');
      if (btnFila) btnFila.textContent = 'Fila (' + filaEsperando().length + ')';
      return;
    }

    render();
  }

  function usuarioEstaDigitando() {
    var el = document.activeElement;
    if (!el || !rootEl.contains(el)) return false;
    var tag = (el.tagName || '').toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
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
        function () { atualizarEstadoFesta(); }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'karaoke_pessoas', filter: 'festa_id=eq.' + festaId },
        function () { atualizarEstadoFesta(); }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'karaoke_pedidos', filter: 'festa_id=eq.' + festaId },
        function () { atualizarEstadoFesta(); }
      )
      .subscribe();

    clearInterval(timerSync);
    timerSync = setInterval(function () {
      if (estado.modo === 'festa' && estado.festa) atualizarEstadoFesta();
    }, 8000);
  }

  async function entrarNaSalaConectada(festa, pessoa) {
    estado.festa = festa;
    estado.pessoa = pessoa;
    estado.modo = 'festa';
    estado.aba = 'pedir';
    estado.selfieBlob = null;
    estado.selfiePreviewUrl = '';
    limparRascunhoForm();
    salvarSessao(festa.id, pessoa.id);
    // Limpa query string da URL para evitar re-envio em F5
    try {
      global.history.replaceState({}, '', global.location.pathname);
    } catch (e) {}
    await carregarCatalogo();
    await atualizarEstadoFesta();
    conectarRealtime(festa.id);
  }

  // ===================== BUSCA YOUTUBE (EDGE FUNCTION) =====================
  async function buscarNoYouTube(queryOuUrl) {
    var texto = (queryOuUrl || '').trim();
    if (texto.length < 2) {
      mostrarToast('Digite o nome da música ou cole um link do YouTube');
      return;
    }
    estado.buscandoYt = true;
    estado.avisoBusca = '';
    render();
    try {
      var res = await fetch(C.EDGE_BUSCA_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: C.SUPABASE_PUBLISHABLE_KEY,
        },
        body: JSON.stringify({ q: texto }),
      });
      var data = await res.json();
      estado.buscandoYt = false;
      if (data.erro) {
        estado.avisoBusca = 'Não foi possível buscar agora: ' + data.erro;
        estado.resultadosYt = [];
      } else {
        estado.resultadosYt = Array.isArray(data.resultados) ? data.resultados : [];
        estado.avisoBusca = data.aviso || (estado.resultadosYt.length === 0 ? 'Esta música não está disponível em versão karaokê no momento.' : '');
      }
      render();
    } catch (err) {
      estado.buscandoYt = false;
      estado.avisoBusca = 'Erro de conexão ao buscar no YouTube.';
      render();
    }
  }

  // ===================== AÇÕES DE PEDIDO, REAÇÕES E HOST =====================
  function abrirModalConfirmarMusica(musica) {
    var outros = estado.pessoas.filter(function (p) { return estado.pessoa && p.id !== estado.pessoa.id; });
    var opcoesDupla = outros
      .map(function (p) {
        return '<option value="' + escapeHtml(p.id) + '">' + escapeHtml(p.apelido) + '</option>';
      })
      .join('');

    modalRootEl.innerHTML =
      '<div class="cel-modal-bg" id="modalBg">' +
      '<div class="cel-modal">' +
      '<h2 class="cel-h2">🎤 Pedir esta música?</h2>' +
      '<div class="cel-musica-item" style="margin-bottom:14px">' +
      '<img class="cel-thumb" src="' + escapeHtml(musica.thumbnail || ('https://i.ytimg.com/vi/' + musica.video_id + '/mqdefault.jpg')) + '" alt="">' +
      '<div class="cel-musica-info"><b>' + escapeHtml(musica.titulo) + '</b><small>' + escapeHtml(musica.artista || '') + '</small></div>' +
      '</div>' +
      (outros.length > 0
        ? '<label class="cel-label" for="selDupla">Quer cantar em dupla? (opcional)</label>' +
          '<select id="selDupla" class="cel-input" style="margin-bottom:14px"><option value="">Vou cantar sozinho(a)</option>' + opcoesDupla + '</select>'
        : '') +
      '<div class="cel-row">' +
      '<button type="button" class="cel-btn cel-btn-sec" id="btnFecharModal">Cancelar</button>' +
      '<button type="button" class="cel-btn" id="btnConfirmarPedido">Entrar na fila!</button>' +
      '</div></div></div>';

    document.getElementById('modalBg').onclick = function (e) {
      if (e.target.id === 'modalBg') modalRootEl.innerHTML = '';
    };
    document.getElementById('btnFecharModal').onclick = function () {
      modalRootEl.innerHTML = '';
    };
    document.getElementById('btnConfirmarPedido').onclick = async function () {
      var btn = this;
      btn.disabled = true;
      btn.textContent = 'Adicionando…';
      var sel = document.getElementById('selDupla');
      var duplaId = sel && sel.value ? sel.value : null;

      var r = await supabase.rpc('karaoke_adicionar_pedido', {
        p_festa_id: estado.festa.id,
        p_pessoa_id: estado.pessoa.id,
        p_video_id: musica.video_id,
        p_titulo: musica.titulo,
        p_artista: musica.artista || '',
        p_thumbnail: musica.thumbnail || ('https://i.ytimg.com/vi/' + musica.video_id + '/mqdefault.jpg'),
        p_dupla_pessoa_id: duplaId,
      });

      modalRootEl.innerHTML = '';
      if (r.error) {
        mostrarToast(r.error.message || 'Não foi possível pedir a música');
        return;
      }
      vibrar(40);
      mostrarToast('🎶 Adicionada na Rodada ' + (r.data ? r.data.rodada : 1) + '!');
      estado.aba = 'fila';
      await atualizarEstadoFesta();
    };
  }

  function enviarEmoji(emoji) {
    var agora = Date.now();
    if (agora - estado.ultimoEmojiMs < 350) return;
    estado.ultimoEmojiMs = agora;
    vibrar(20);
    if (canalRealtime) {
      canalRealtime.send({
        type: 'broadcast',
        event: 'reacao',
        payload: { emoji: emoji, apelido: estado.pessoa ? estado.pessoa.apelido : '' },
      });
    }
    mostrarToast(emoji + ' enviado pra TV!');
  }

  function enviarSticker(stickerId) {
    var agora = Date.now();
    if (agora - estado.ultimoStickerMs < 4000) {
      mostrarToast('Aguarde 4s para mandar outro sticker 😄');
      return;
    }
    estado.ultimoStickerMs = agora;
    vibrar(35);
    if (canalRealtime) {
      canalRealtime.send({
        type: 'broadcast',
        event: 'sticker',
        payload: { stickerId: stickerId, apelido: estado.pessoa ? estado.pessoa.apelido : 'Convidado' },
      });
    }
    mostrarToast('📺 Sticker enviado para a TV!');
  }

  async function hostAcaoPalco(acao, valor) {
    if (!souAnfitriao() || !estado.festa) return;
    var atual = pedidoAtual();

    if (acao === 'pausar' && estado.festa.fase_palco === 'tocando') {
      await supabase.from('karaoke_festas').update({ fase_palco: 'pausado', atualizada_em: new Date().toISOString() }).eq('id', estado.festa.id);
      mostrarToast('⏸️ Música pausada na TV');
    } else if (acao === 'continuar' && estado.festa.fase_palco === 'pausado') {
      await supabase.from('karaoke_festas').update({ fase_palco: 'tocando', atualizada_em: new Date().toISOString() }).eq('id', estado.festa.id);
      mostrarToast('▶️ Música retomada');
    } else if (acao === 'pular' && atual) {
      await supabase.rpc('karaoke_finalizar_musica', {
        p_festa_id: estado.festa.id,
        p_pedido_id: atual.id,
        p_motivo: 'pulado',
        p_emojis: null,
      });
      mostrarToast('⏭️ Pulando para a próxima!');
    } else if (acao === 'seek' && canalRealtime) {
      canalRealtime.send({ type: 'broadcast', event: 'pulo', payload: { segundos: valor } });
      mostrarToast((valor > 0 ? '⏩ +' : '⏪ ') + valor + 's na TV');
    } else if (acao === 'segurar') {
      var novoSeg = !estado.festa.segurando;
      var novaChamada = novoSeg ? estado.festa.chamada_ate : new Date(Date.now() + 8000).toISOString();
      await supabase
        .from('karaoke_festas')
        .update({ segurando: novoSeg, chamada_ate: novaChamada, atualizada_em: new Date().toISOString() })
        .eq('id', estado.festa.id);
      mostrarToast(novoSeg ? '✋ Contagem segurada' : '▶️ Contagem liberada');
    } else if (acao === 'trancar') {
      var trancar = !estado.festa.fila_trancada;
      await supabase.from('karaoke_festas').update({ fila_trancada: trancar, atualizada_em: new Date().toISOString() }).eq('id', estado.festa.id);
      mostrarToast(trancar ? '🔒 Fila trancada (últimas músicas)' : '🔓 Fila liberada novamente');
    } else if (acao === 'encerrar') {
      if (!global.confirm('Encerrar a festa agora e mostrar o Pódio na TV?')) return;
      await supabase
        .from('karaoke_festas')
        .update({ estado: 'encerrada', fase_palco: 'livre', pedido_atual_id: null, atualizada_em: new Date().toISOString() })
        .eq('id', estado.festa.id);
      mostrarToast('🏆 Festa encerrada! Confira o Pódio na TV');
    }
    await atualizarEstadoFesta();
  }

  async function removerPedido(pedidoId) {
    await supabase.from('karaoke_pedidos').update({ status: 'removido' }).eq('id', pedidoId);
    mostrarToast('Música removida da fila');
    await atualizarEstadoFesta();
  }

  async function subirPedido(pedidoId) {
    if (!souAnfitriao()) return;
    await supabase.from('karaoke_pedidos').update({ rodada: 0, ordem: Date.now() - 9999999999 }).eq('id', pedidoId);
    mostrarToast('⬆️ Música movida para o topo da fila!');
    await atualizarEstadoFesta();
  }

  // ===================== GERADOR DE CARD PARA STORIES / WHATSAPP =====================
  function abrirCardStories(tituloTopo, cantor, subtitulo, notaNum, frase) {
    var canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1920;
    var ctx = canvas.getContext('2d');

    // Fundo tinta escura estilo cartaz de bar
    ctx.fillStyle = '#16120f';
    ctx.fillRect(0, 0, 1080, 1920);

    // Lâmpadas de letreiro no topo e na base
    ctx.fillStyle = '#f0b429';
    for (var x = 44; x < 1060; x += 48) {
      ctx.beginPath();
      ctx.arc(x, 38, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, 1882, 8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Sombra dura vermelha + folha de papel creme central
    ctx.fillStyle = '#e2432f';
    ctx.fillRect(92, 134, 924, 1652);
    ctx.fillStyle = '#f1e7d2';
    ctx.fillRect(68, 110, 924, 1652);
    ctx.strokeStyle = '#16120f';
    ctx.lineWidth = 8;
    ctx.strokeRect(68, 110, 924, 1652);

    // Faixa superior escura
    ctx.fillStyle = '#16120f';
    ctx.fillRect(68, 110, 924, 180);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#f1e7d2';
    ctx.font = '400 72px Anton, Impact, sans-serif';
    ctx.fillText(C.MARCA, 530, 218);

    ctx.fillStyle = '#f0b429';
    ctx.font = '700 28px "Space Mono", monospace';
    ctx.fillText(String(tituloTopo || '').toUpperCase(), 530, 266);

    // Nome do cantor
    ctx.fillStyle = '#16120f';
    ctx.font = '400 94px Anton, Impact, sans-serif';
    ctx.fillText(String(cantor || '').toUpperCase().slice(0, 20), 530, 520);

    // Linha tracejada de ingresso
    ctx.setLineDash([16, 12]);
    ctx.strokeStyle = '#a89a86';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(120, 590);
    ctx.lineTo(940, 590);
    ctx.stroke();
    ctx.setLineDash([]);

    // Nota gigante com sombra dura
    if (notaNum) {
      ctx.fillStyle = '#e2432f';
      ctx.font = '400 340px Anton, Impact, sans-serif';
      ctx.fillText(String(notaNum), 544, 964);
      ctx.fillStyle = '#16120f';
      ctx.fillText(String(notaNum), 530, 950);
    } else {
      ctx.fillStyle = '#e2432f';
      ctx.font = '400 180px Anton, Impact, sans-serif';
      ctx.fillText('1º LUGAR', 530, 880);
    }

    // Faixa mostarda da música
    ctx.fillStyle = '#f0b429';
    ctx.fillRect(118, 1070, 824, 110);
    ctx.strokeStyle = '#16120f';
    ctx.lineWidth = 5;
    ctx.strokeRect(118, 1070, 824, 110);

    ctx.fillStyle = '#16120f';
    ctx.font = '800 40px Archivo, Arial, sans-serif';
    ctx.fillText(String(subtitulo || '').slice(0, 34), 530, 1138);

    // Frase
    ctx.fillStyle = '#2d2620';
    ctx.font = '700 40px Archivo, Arial, sans-serif';
    ctx.fillText((frase || '').slice(0, 42), 530, 1320);

    // Rodapé do cartaz
    ctx.fillStyle = '#16120f';
    ctx.fillRect(68, 1620, 924, 142);
    ctx.fillStyle = '#f0b429';
    ctx.font = '700 32px "Space Mono", monospace';
    ctx.fillText((estado.festa ? estado.festa.nome : 'Festa de Karaokê').toUpperCase().slice(0, 28), 530, 1705);

    var dataUrl = canvas.toDataURL('image/png');

    modalRootEl.innerHTML =
      '<div class="cel-modal-bg" id="modalCardBg">' +
      '<div class="cel-modal" style="text-align:center">' +
      '<h2 class="cel-h2">📸 Card pronto pro WhatsApp / Stories</h2>' +
      '<img src="' + dataUrl + '" alt="Card" style="width:100%;max-width:260px;border-radius:16px;border:2px solid var(--border);margin-bottom:14px">' +
      '<div class="cel-row">' +
      '<button type="button" class="cel-btn cel-btn-sec" id="btnFecharCard">Fechar</button>' +
      '<a class="cel-btn" id="btnBaixarCard" download="wil-karaoke-card.png" href="' + dataUrl + '" style="text-decoration:none">⬇️ Baixar PNG</a>' +
      '</div></div></div>';

    document.getElementById('modalCardBg').onclick = function (e) {
      if (e.target.id === 'modalCardBg') modalRootEl.innerHTML = '';
    };
    document.getElementById('btnFecharCard').onclick = function () {
      modalRootEl.innerHTML = '';
    };
  }

  // ===================== RENDERIZAÇÃO DAS TELAS =====================
  function renderSelfiePickerHtml() {
    return (
      '<div class="cel-row" style="margin:12px 0">' +
      '<div id="selfiePreviewSlot">' +
      (estado.selfiePreviewUrl
        ? '<img class="cel-selfie-preview" src="' + escapeHtml(estado.selfiePreviewUrl) + '" alt="Selfie">'
        : '<div class="cel-selfie-preview">🤳</div>') +
      '</div>' +
      '<div style="flex:1">' +
      '<label class="cel-btn cel-btn-sec cel-btn-sm" for="inputSelfie" style="width:100%">📸 Tirar selfie (opcional)</label>' +
      '<input type="file" id="inputSelfie" accept="image/*" capture="user" style="display:none">' +
      '<small style="display:block;color:var(--muted);margin-top:4px;font-size:12px">Aparece na TV no palco e no pódio — você também pode trocar depois!</small>' +
      '</div></div>'
    );
  }

  function render() {
    if (estado.modo === 'inicio') {
      renderInicio();
    } else if (estado.modo === 'comandar') {
      renderComandarForm();
    } else if (estado.modo === 'entrar') {
      renderEntrarForm();
    } else {
      renderFesta();
    }
  }

  function renderInicio() {
    var sessao = lerSessaoSalva();
    rootEl.innerHTML =
      '<div class="cel-shell" style="padding-bottom:24px">' +
      '<div class="cel-header"><div class="cel-brand"><span class="cel-brand-title">🎤 ' + escapeHtml(C.MARCA) + '</span><span class="cel-brand-sub">Controle Remoto</span></div><a class="cel-btn cel-btn-sec cel-btn-sm" href="tv.html" style="text-decoration:none">📺 Abrir TV</a></div>' +
      '<div class="cel-main">' +
      '<div class="cel-card" style="text-align:center">' +
      '<div style="width:110px;height:125px;margin:0 auto 8px">' + C.gerarMascoteSvg('heroi') + '</div>' +
      '<h1 class="cel-h1">Bora soltar a voz!</h1>' +
      '<p class="cel-p">Aponte a câmera do celular para o QR Code na TV ou digite o código abaixo para entrar na festa.</p>' +
      (sessao ? '<button type="button" id="btnRetomarFesta" class="cel-btn cel-btn-cyan" style="margin-bottom:12px">↩️ Voltar para minha festa</button>' : '') +
      '<label class="cel-label" for="txtCodigoSala" style="text-align:left">Código da TV (Sala ou Host)</label>' +
      '<input id="txtCodigoSala" class="cel-input" placeholder="Ex: K7M9P" maxlength="10" style="text-transform:uppercase;letter-spacing:2px;font-weight:800;margin-bottom:12px">' +
      '<button type="button" id="btnEntrarCodigo" class="cel-btn">Entrar na festa ➜</button>' +
      '</div>' +
      '<div class="cel-card">' +
      '<h2 class="cel-h2">📺 Como funciona</h2>' +
      '<p class="cel-p" style="margin-bottom:0">1. Abra <b>/karaoke/tv.html</b> na Smart TV, Mi TV ou notebook no HDMI.<br>2. Escaneie o QR Code na tela.<br>3. Escolha músicas no celular, mande emojis e dispute o pódio!</p>' +
      '</div></div></div>';

    var btnRetomar = document.getElementById('btnRetomarFesta');
    if (btnRetomar && sessao) {
      btnRetomar.onclick = async function () {
        btnRetomar.disabled = true;
        var resF = await supabase.from('karaoke_festas').select('*').eq('id', sessao.festaId).maybeSingle();
        var resP = await supabase.from('karaoke_pessoas').select('*').eq('id', sessao.pessoaId).eq('ativo', true).maybeSingle();
        if (resF.data && resP.data && resF.data.estado !== 'encerrada') {
          await entrarNaSalaConectada(resF.data, resP.data);
        } else {
          limparSessao();
          mostrarToast('A festa anterior já foi encerrada.');
          render();
        }
      };
    }

    document.getElementById('btnEntrarCodigo').onclick = async function () {
      var cod = (document.getElementById('txtCodigoSala').value || '').trim().toUpperCase();
      if (cod.length < 4) {
        mostrarToast('Digite o código exibido na TV');
        return;
      }
      await resolverCodigoManual(cod);
    };
  }

  async function resolverCodigoManual(cod) {
    // Tenta primeiro como codigo de sala (5 chars)
    var rSala = await supabase.from('karaoke_festas').select('*').eq('codigo', cod).maybeSingle();
    if (rSala.data) {
      if (rSala.data.estado === 'encerrada') {
        mostrarToast('Esta festa já foi encerrada.');
        return;
      }
      if (rSala.data.estado === 'aguardando') {
        mostrarToast('Esta sala ainda aguarda o anfitrião escanear o QR de comando!');
        return;
      }
      estado.codigoParam = cod;
      estado.festaPreview = rSala.data;
      estado.modo = 'entrar';
      render();
      return;
    }
    // Tenta como codigo_comando (8 chars)
    var rCmd = await supabase.from('karaoke_festas').select('*').eq('codigo_comando', cod).maybeSingle();
    if (rCmd.data && rCmd.data.estado !== 'encerrada') {
      estado.codigoParam = cod;
      estado.festaPreview = rCmd.data;
      estado.modo = 'comandar';
      render();
      return;
    }
    mostrarToast('Código não encontrado. Confira na tela da TV!');
  }

  function renderComandarForm() {
    carregarRascunhoForm();
    var jaAtiva = estado.festaPreview && estado.festaPreview.estado === 'ativa';
    var valorNomeFesta = estado.rascunhoNomeFesta || (estado.festaPreview && estado.festaPreview.nome) || 'Festa do Wil';
    rootEl.innerHTML =
      '<div class="cel-shell" style="padding-bottom:24px">' +
      '<div class="cel-header"><div class="cel-brand"><span class="cel-brand-title">👑 ' + escapeHtml(C.MARCA) + '</span><span class="cel-brand-sub">Anfitrião da Festa</span></div></div>' +
      '<div class="cel-main"><div class="cel-card">' +
      '<h1 class="cel-h1">' + (jaAtiva ? 'Assumir o comando!' : 'Você comanda a festa! 🎉') + '</h1>' +
      '<p class="cel-p">' + (jaAtiva ? 'A fila e as notas continuam intactas.' : 'Dê um nome pra festa e escolha seu apelido para liberar a TV para a galera.') + '</p>' +
      (!jaAtiva
        ? '<label class="cel-label" for="txtNomeFesta">Nome da festa</label>' +
          '<input id="txtNomeFesta" class="cel-input" maxlength="40" value="' + escapeHtml(valorNomeFesta) + '" placeholder="Ex: Churrasco do Sábado">'
        : '') +
      '<label class="cel-label" for="txtApelidoHost">Seu apelido</label>' +
      '<input id="txtApelidoHost" class="cel-input" maxlength="24" value="' + escapeHtml(estado.rascunhoApelido) + '" placeholder="Ex: Wil">' +
      renderSelfiePickerHtml() +
      '<button type="button" id="btnConfirmarHost" class="cel-btn" style="margin-top:8px">' + (jaAtiva ? 'Assumir controle 👑' : 'Abrir a festa na TV! 🚀') + '</button>' +
      '</div></div></div>';

    var inpNome = document.getElementById('txtNomeFesta');
    if (inpNome) {
      inpNome.oninput = function () {
        estado.rascunhoNomeFesta = inpNome.value;
        salvarRascunhoForm();
      };
    }
    var inpApHost = document.getElementById('txtApelidoHost');
    if (inpApHost) {
      inpApHost.oninput = function () {
        estado.rascunhoApelido = inpApHost.value;
        salvarRascunhoForm();
      };
    }
    ligarInputSelfie();
    document.getElementById('btnConfirmarHost').onclick = async function () {
      var btn = this;
      var apelido = (document.getElementById('txtApelidoHost').value || '').trim();
      var nomeEl = document.getElementById('txtNomeFesta');
      var nomeFesta = nomeEl ? nomeEl.value.trim() : null;
      if (!apelido) {
        mostrarToast('Digite seu apelido!');
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Abrindo a festa…';

      var avatarUrl = null;
      if (estado.selfieBlob && estado.festaPreview) {
        avatarUrl = await subirSelfie(estado.festaPreview.id);
      }

      var r = await supabase.rpc('karaoke_assumir_comando', {
        p_codigo_comando: estado.codigoParam,
        p_apelido: apelido,
        p_nome_festa: nomeFesta || null,
        p_avatar_url: avatarUrl,
      });

      if (r.error || !r.data) {
        btn.disabled = false;
        btn.textContent = 'Tentar novamente';
        mostrarToast(r.error ? r.error.message : 'QR de comando expirado');
        return;
      }

      await entrarNaSalaConectada(r.data.festa, r.data.pessoa);
      mostrarToast('🎉 Festa aberta na TV! Chama a galera!');
    };
  }

  function renderEntrarForm() {
    carregarRascunhoForm();
    var nomeFesta = estado.festaPreview ? estado.festaPreview.nome : 'Festa de Karaokê';
    rootEl.innerHTML =
      '<div class="cel-shell" style="padding-bottom:24px">' +
      '<div class="cel-header"><div class="cel-brand"><span class="cel-brand-title">🎤 ' + escapeHtml(C.MARCA) + '</span><span class="cel-brand-sub">Entrar na sala ' + escapeHtml(estado.codigoParam) + '</span></div></div>' +
      '<div class="cel-main"><div class="cel-card">' +
      '<h1 class="cel-h1">Entrar em <em>' + escapeHtml(nomeFesta) + '</em></h1>' +
      '<p class="cel-p">Escolha seu apelido para pedir músicas e mandar reações na TV.</p>' +
      '<label class="cel-label" for="txtApelidoGuest">Seu apelido</label>' +
      '<input id="txtApelidoGuest" class="cel-input" maxlength="24" value="' + escapeHtml(estado.rascunhoApelido) + '" placeholder="Como a galera te chama?">' +
      renderSelfiePickerHtml() +
      '<button type="button" id="btnConfirmarGuest" class="cel-btn" style="margin-top:8px">Entrar na festa! 🎤</button>' +
      '</div></div></div>';

    var inpApGuest = document.getElementById('txtApelidoGuest');
    if (inpApGuest) {
      inpApGuest.oninput = function () {
        estado.rascunhoApelido = inpApGuest.value;
        salvarRascunhoForm();
      };
    }
    ligarInputSelfie();
    document.getElementById('btnConfirmarGuest').onclick = async function () {
      var btn = this;
      var apelido = (document.getElementById('txtApelidoGuest').value || '').trim();
      if (!apelido) {
        mostrarToast('Digite seu apelido!');
        return;
      }
      if (!estado.festaPreview) {
        mostrarToast('Sala não encontrada.');
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Entrando…';

      var avatarUrl = null;
      if (estado.selfieBlob) {
        avatarUrl = await subirSelfie(estado.festaPreview.id);
      }

      // Verifica se já existe convidado com esse apelido (reconexão limpa)
      var rExist = await supabase
        .from('karaoke_pessoas')
        .select('*')
        .eq('festa_id', estado.festaPreview.id)
        .ilike('apelido', apelido)
        .eq('ativo', true)
        .maybeSingle();

      var pessoa = rExist.data;
      if (pessoa && avatarUrl) {
        var rUpd = await supabase.from('karaoke_pessoas').update({ avatar_url: avatarUrl }).eq('id', pessoa.id).select().single();
        if (rUpd.data) pessoa = rUpd.data;
      } else if (!pessoa) {
        var rIns = await supabase
          .from('karaoke_pessoas')
          .insert({
            festa_id: estado.festaPreview.id,
            apelido: apelido.slice(0, 24),
            avatar_url: avatarUrl,
            e_anfitriao: false,
          })
          .select()
          .single();
        if (rIns.error || !rIns.data) {
          btn.disabled = false;
          btn.textContent = 'Entrar na festa! 🎤';
          mostrarToast('Não foi possível entrar. Tente outro apelido!');
          return;
        }
        pessoa = rIns.data;
      }

      await entrarNaSalaConectada(estado.festaPreview, pessoa);
      mostrarToast('Bem-vindo(a), ' + pessoa.apelido + '! 🎉');
    };
  }

  function ligarInputSelfie() {
    var inp = document.getElementById('inputSelfie');
    if (!inp) return;
    inp.onchange = async function () {
      var file = inp.files && inp.files[0];
      if (!file) return;
      try {
        estado.selfieBlob = await C.comprimirSelfieWebP(file);
        estado.selfiePreviewUrl = URL.createObjectURL(estado.selfieBlob);
        // Atualiza somente o preview sem recriar o formulário (preserva apelido e nome da festa!)
        var slot = document.getElementById('selfiePreviewSlot');
        if (slot) {
          slot.innerHTML = '<img class="cel-selfie-preview" src="' + escapeHtml(estado.selfiePreviewUrl) + '" alt="Selfie">';
        }
        mostrarToast('📸 Selfie pronta!');
      } catch (e) {
        mostrarToast('Não foi possível ler essa foto.');
      }
    };
  }

  function abrirModalPerfilSelfie() {
    if (!estado.festa || !estado.pessoa) return;
    var fotoAtual = estado.pessoa.avatar_url;
    modalRootEl.innerHTML =
      '<div class="cel-modal-bg" id="modalPerfilBg">' +
      '<div class="cel-modal" style="text-align:center">' +
      '<h2 class="cel-h2">📸 Sua foto na TV</h2>' +
      '<p class="cel-p">Sua selfie aparece na tela quando você sobe ao palco e no pódio.</p>' +
      '<div id="perfilSelfieSlot" style="display:flex;justify-content:center;margin:12px 0 16px">' +
      (fotoAtual
        ? '<img class="cel-selfie-preview" style="width:112px;height:112px" src="' + escapeHtml(fotoAtual) + '" alt="Sua selfie">'
        : '<div class="cel-selfie-preview" style="width:112px;height:112px;font-size:44px">' + escapeHtml(C.inicialApelido(estado.pessoa.apelido)) + '</div>') +
      '</div>' +
      '<label class="cel-btn" for="inputSelfieDentro" id="lblSelfieDentro" style="margin-bottom:10px">📸 ' + (fotoAtual ? 'Tirar nova selfie' : 'Tirar selfie') + '</label>' +
      '<input type="file" id="inputSelfieDentro" accept="image/*" capture="user" style="display:none">' +
      '<div class="cel-row">' +
      (fotoAtual ? '<button type="button" class="cel-btn cel-btn-danger" id="btnRemoverSelfieDentro">Remover foto</button>' : '') +
      '<button type="button" class="cel-btn cel-btn-sec" id="btnFecharPerfil">Fechar</button>' +
      '</div></div></div>';

    document.getElementById('modalPerfilBg').onclick = function (e) {
      if (e.target.id === 'modalPerfilBg') modalRootEl.innerHTML = '';
    };
    document.getElementById('btnFecharPerfil').onclick = function () {
      modalRootEl.innerHTML = '';
    };

    var inpDentro = document.getElementById('inputSelfieDentro');
    if (inpDentro) {
      inpDentro.onchange = async function () {
        var file = inpDentro.files && inpDentro.files[0];
        if (!file) return;
        var lbl = document.getElementById('lblSelfieDentro');
        if (lbl) lbl.textContent = '⏳ Enviando selfie…';
        try {
          var blob = await C.comprimirSelfieWebP(file);
          var nomeArq = estado.festa.id + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.webp';
          var up = await supabase.storage
            .from(C.BUCKET_SELFIES)
            .upload(nomeArq, blob, { contentType: 'image/webp', upsert: true });
          if (up.error) throw up.error;
          var pub = supabase.storage.from(C.BUCKET_SELFIES).getPublicUrl(nomeArq);
          var novaUrl = pub && pub.data ? pub.data.publicUrl : null;
          if (!novaUrl) throw new Error('URL inválida');
          var rUpd = await supabase
            .from('karaoke_pessoas')
            .update({ avatar_url: novaUrl })
            .eq('id', estado.pessoa.id)
            .select()
            .single();
          if (rUpd.error) throw rUpd.error;
          estado.pessoa = rUpd.data;
          modalRootEl.innerHTML = '';
          mostrarToast('📸 Selfie atualizada na TV!');
          await atualizarEstadoFesta();
        } catch (err) {
          if (lbl) lbl.textContent = '📸 Tentar novamente';
          mostrarToast('Não foi possível enviar a foto agora.');
        }
      };
    }

    var btnRem = document.getElementById('btnRemoverSelfieDentro');
    if (btnRem) {
      btnRem.onclick = async function () {
        btnRem.disabled = true;
        await supabase.from('karaoke_pessoas').update({ avatar_url: null }).eq('id', estado.pessoa.id);
        estado.pessoa.avatar_url = null;
        modalRootEl.innerHTML = '';
        mostrarToast('Foto removida.');
        await atualizarEstadoFesta();
      };
    }
  }

  // ===================== TELA PRINCIPAL DENTRO DA FESTA =====================
  function renderFesta() {
    var atual = pedidoAtual();
    var fila = filaEsperando();
    var host = souAnfitriao();
    var encerrada = estado.festa.estado === 'encerrada';

    var bannerVez = '';
    if (!encerrada && atual && (atual.pessoa_id === estado.pessoa.id || atual.dupla_pessoa_id === estado.pessoa.id)) {
      bannerVez = '<div class="cel-alerta-vez">🎤 É A SUA VEZ NO PALCO! ' + escapeHtml(atual.titulo) + '</div>';
    } else if (!encerrada && fila[0] && (fila[0].pessoa_id === estado.pessoa.id || fila[0].dupla_pessoa_id === estado.pessoa.id)) {
      bannerVez = '<div class="cel-alerta-vez">🔥 Você é o PRÓXIMO a cantar! Já vai aquecendo a voz!</div>';
    }

    var conteudoAba = '';
    if (encerrada) {
      conteudoAba = renderAbaPlacar(true);
    } else if (estado.aba === 'pedir') {
      conteudoAba = renderAbaPedir();
    } else if (estado.aba === 'palco') {
      conteudoAba = renderAbaPalco(atual);
    } else if (estado.aba === 'fila') {
      conteudoAba = renderAbaFila(atual, fila);
    } else if (estado.aba === 'placar') {
      conteudoAba = renderAbaPlacar(false);
    } else if (estado.aba === 'comandar' && host) {
      conteudoAba = renderAbaComandar(atual);
    }

    var navHtml = encerrada
      ? ''
      : '<nav class="cel-nav">' +
        navBtn('pedir', iconeNav('pedir'), 'Pedir') +
        navBtn('palco', iconeNav('palco'), 'Palco') +
        navBtn('fila', iconeNav('fila'), 'Fila (' + fila.length + ')') +
        navBtn('placar', iconeNav('placar'), 'Placar') +
        (host ? navBtn('comandar', iconeNav('comandar'), 'Host') : '') +
        '</nav>';

    rootEl.innerHTML =
      '<div class="cel-shell">' +
      '<header class="cel-header">' +
      '<div class="cel-brand">' +
      '<span class="cel-brand-title">' + escapeHtml(estado.festa.nome) + '</span>' +
      '<span class="cel-brand-sub">Sala ' + escapeHtml(estado.festa.codigo) + ' · ' + estado.pessoas.length + ' na festa</span>' +
      '</div>' +
      '<button type="button" id="btnMeuPerfil" class="cel-user-pill" title="Tirar ou trocar selfie" style="border:none">' + avatarCelHtml(estado.pessoa.apelido, estado.pessoa.avatar_url) + '<span>' + (host ? '👑 ' : '') + escapeHtml(estado.pessoa.apelido) + (estado.pessoa.avatar_url ? '' : ' 📷') + '</span></button>' +
      '</header>' +
      '<main class="cel-main">' +
      bannerVez +
      conteudoAba +
      '</main>' +
      navHtml +
      '</div>';

    ligarEventosFesta();
  }

  function iconeNav(id) {
    var s = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square" stroke-linejoin="miter"';
    if (id === 'pedir') return '<svg ' + s + '><circle cx="11" cy="11" r="7"/><line x1="16.5" y1="16.5" x2="21" y2="21"/></svg>';
    if (id === 'palco') return '<svg ' + s + '><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="8" y1="22" x2="16" y2="22"/></svg>';
    if (id === 'fila') return '<svg ' + s + '><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="14" y2="18"/></svg>';
    if (id === 'placar') return '<svg ' + s + '><path d="M6 4h12v5a6 6 0 0 1-12 0V4z"/><path d="M6 6H3v2a3 3 0 0 0 3 3"/><path d="M18 6h3v2a3 3 0 0 1-3 3"/><line x1="12" y1="15" x2="12" y2="20"/><line x1="8" y1="20" x2="16" y2="20"/></svg>';
    return '<svg ' + s + '><line x1="4" y1="7" x2="20" y2="7"/><circle cx="9" cy="7" r="2" fill="currentColor"/><line x1="4" y1="12" x2="20" y2="12"/><circle cx="15" cy="12" r="2" fill="currentColor"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="10" cy="17" r="2" fill="currentColor"/></svg>';
  }

  function navBtn(id, ico, label) {
    return (
      '<button type="button" class="cel-nav-btn' + (estado.aba === id ? ' ativo' : '') + '" data-aba="' + id + '">' +
      '<span class="ico">' + ico + '</span><span>' + escapeHtml(label) + '</span></button>'
    );
  }

  function renderAbaPedir() {
    if (estado.festa.fila_trancada) {
      return (
        '<div class="cel-card" style="text-align:center">' +
        '<h2 class="cel-h2">🔒 Fila encerrada</h2>' +
        '<p class="cel-p">O anfitrião fechou novos pedidos para fechar as últimas músicas da festa.</p>' +
        '</div>'
      );
    }

    var termo = (estado.termoBusca || '').trim().toLowerCase();
    var listaCatalogo = estado.catalogo.filter(function (m) {
      if (termo) {
        return (m.titulo + ' ' + m.artista + ' ' + m.genero).toLowerCase().indexOf(termo) !== -1;
      }
      if (estado.generoAtivo === 'Mais Pedidas') return true;
      return m.genero === estado.generoAtivo;
    }).slice(0, 30);

    var chipsHtml = C.GENEROS.map(function (g) {
      return '<button type="button" class="cel-chip' + (estado.generoAtivo === g ? ' ativo' : '') + '" data-genero="' + escapeHtml(g) + '">' + escapeHtml(g) + '</button>';
    }).join('');

    var listaExibir = estado.resultadosYt !== null ? estado.resultadosYt : listaCatalogo;
    var itensHtml = listaExibir
      .map(function (m, idx) {
        return (
          '<div class="cel-musica-item">' +
          '<img class="cel-thumb" loading="lazy" src="' + escapeHtml(m.thumbnail || ('https://i.ytimg.com/vi/' + m.video_id + '/mqdefault.jpg')) + '" alt="">' +
          '<div class="cel-musica-info"><b>' + escapeHtml(m.titulo) + '</b><small>' + escapeHtml(m.artista || m.canal || m.genero || '') + '</small></div>' +
          '<button type="button" class="cel-btn cel-btn-sm" data-pedir-idx="' + idx + '">+ Pedir</button>' +
          '</div>'
        );
      })
      .join('');

    return (
      '<div class="cel-card">' +
      '<form id="formBusca">' +
      '<div class="cel-row" style="margin-bottom:10px">' +
      '<input id="txtBuscaMusica" class="cel-input" value="' + escapeHtml(estado.termoBusca) + '" placeholder="Música, artista ou link do YouTube…">' +
      '<button type="submit" class="cel-btn cel-btn-sm" ' + (estado.buscandoYt ? 'disabled' : '') + '>' + (estado.buscandoYt ? '⏳' : '🔍') + '</button>' +
      '</div></form>' +
      '<div class="cel-row">' +
      '<button type="button" id="btnBuscarYt" class="cel-btn cel-btn-cyan cel-btn-sm" style="flex:1" ' + (estado.buscandoYt ? 'disabled' : '') + '>▶ Buscar no YouTube</button>' +
      '<button type="button" id="btnColarLink" class="cel-btn cel-btn-sec cel-btn-sm">📋 Colar link</button>' +
      '</div>' +
      (estado.resultadosYt !== null
        ? '<button type="button" id="btnLimparYt" class="cel-btn cel-btn-sec cel-btn-sm" style="margin-top:8px;width:100%">⬅️ Voltar ao catálogo da festa</button>'
        : '') +
      '</div>' +
      (estado.resultadosYt === null ? '<div class="cel-chips">' + chipsHtml + '</div>' : '') +
      (estado.avisoBusca ? '<div class="cel-card"><p class="cel-p" style="margin:0;color:var(--yellow)">' + escapeHtml(estado.avisoBusca) + '</p></div>' : '') +
      '<div id="listaResultados">' +
      (estado.buscandoYt
        ? '<div class="cel-card" style="text-align:center"><p class="cel-p" style="margin:0">⏳ Buscando versões karaokê liberadas no YouTube…</p></div>'
        : (itensHtml || '<div class="cel-card" style="text-align:center"><p class="cel-p" style="margin:0">Não achou no catálogo? Toque em <b>▶ Buscar no YouTube</b> ali em cima!</p></div>')) +
      '</div>'
    );
  }

  function renderAbaPalco(atual) {
    if (!atual) {
      return (
        '<div class="cel-card" style="text-align:center">' +
        '<div style="width:96px;height:110px;margin:0 auto 8px">' + C.gerarMascoteSvg('pensando') + '</div>' +
        '<h2 class="cel-h2">Palco livre agora!</h2>' +
        '<p class="cel-p">Assim que alguém começar a cantar, você pode mandar emojis e stickers animados pra TV aqui.</p>' +
        '<button type="button" class="cel-btn" data-aba="pedir">🔍 Escolher uma música</button>' +
        '</div>'
      );
    }

    var nome = F.nomeCantor(atual);
    var emojiBtns = C.EMOJIS.map(function (em) {
      return '<button type="button" class="cel-emoji-btn" data-emoji="' + escapeHtml(em) + '">' + escapeHtml(em) + '</button>';
    }).join('');

    var stickerBtns = C.STICKERS_TV.map(function (st) {
      return (
        '<button type="button" class="cel-sticker-btn" data-sticker="' + escapeHtml(st.id) + '">' +
        '<span>' + escapeHtml(st.emoji) + '</span><span>' + escapeHtml(st.texto) + '</span></button>'
      );
    }).join('');

    return (
      '<div class="cel-card">' +
      '<span class="cel-badge cel-badge-yellow">' + (estado.festa.fase_palco === 'chamando' ? '⏳ Subindo ao palco' : estado.festa.fase_palco === 'pausado' ? '⏸️ Pausado' : '🎤 No palco agora') + '</span>' +
      '<div class="cel-row" style="margin-top:10px">' +
      avatarCelHtml(atual.apelido) +
      '<div class="cel-musica-info"><b>' + escapeHtml(nome) + '</b><small>' + escapeHtml(atual.titulo) + '</small></div>' +
      '</div></div>' +
      '<div class="cel-card">' +
      '<h2 class="cel-h2">🎯 Dê sua nota ao vivo!</h2>' +
      '<p class="cel-p" style="margin-bottom:6px">Os emojis sobem na TV e formam a nota final (60 a 100):</p>' +
      '<div class="cel-emoji-pad">' + emojiBtns + '</div>' +
      '</div>' +
      '<div class="cel-card">' +
      '<h2 class="cel-h2">📺 Mandar sticker na TV</h2>' +
      '<p class="cel-p" style="margin-bottom:10px">Aparece animado na tela com o seu nome:</p>' +
      '<div class="cel-stickers-grid">' + stickerBtns + '</div>' +
      '</div>'
    );
  }

  function renderAbaFila(atual, fila) {
    var host = souAnfitriao();
    var html = '';
    if (atual) {
      html +=
        '<div class="cel-card">' +
        '<span class="cel-badge cel-badge-yellow">🎤 No palco · Rodada ' + escapeHtml(atual.rodada) + '</span>' +
        '<div class="cel-row" style="margin-top:8px">' +
        avatarCelHtml(atual.apelido) +
        '<div class="cel-musica-info"><b>' + escapeHtml(F.nomeCantor(atual)) + '</b><small>' + escapeHtml(atual.titulo) + '</small></div>' +
        '</div></div>';
    }

    if (fila.length === 0) {
      html +=
        '<div class="cel-card" style="text-align:center">' +
        '<h2 class="cel-h2">Fila vazia!</h2>' +
        '<p class="cel-p">Aproveita que não tem ninguém esperando e manda a sua!</p>' +
        '<button type="button" class="cel-btn" data-aba="pedir">🔍 Pedir música</button>' +
        '</div>';
      return html;
    }

    html += '<div class="cel-card"><h2 class="cel-h2">📋 Próximas (' + fila.length + ')</h2>';
    fila.forEach(function (p, i) {
      var minha = p.pessoa_id === estado.pessoa.id;
      html +=
        '<div class="cel-musica-item">' +
        avatarCelHtml(p.apelido) +
        '<div class="cel-musica-info">' +
        '<b>' + (i + 1) + '. ' + escapeHtml(F.nomeCantor(p)) + ' <span class="cel-badge">R' + escapeHtml(p.rodada) + '</span></b>' +
        '<small>' + escapeHtml(p.titulo) + '</small>' +
        '</div>' +
        (host && i > 0 ? '<button type="button" class="cel-btn cel-btn-sec cel-btn-sm" data-subir="' + escapeHtml(p.id) + '" title="Subir para próximo">⬆️</button>' : '') +
        (host || minha ? '<button type="button" class="cel-btn cel-btn-danger cel-btn-sm" data-remover="' + escapeHtml(p.id) + '" title="Remover">✕</button>' : '') +
        '</div>';
    });
    html += '</div>';
    return html;
  }

  function renderAbaPlacar(encerrada) {
    var ranking = C.calcularRanking(estado.pedidos);
    var concluidas = estado.pedidos
      .filter(function (p) { return p.status === 'concluido'; })
      .sort(function (a, b) { return Date.parse(b.concluido_em || 0) - Date.parse(a.concluido_em || 0); });

    var rankHtml = ranking.length === 0
      ? '<p class="cel-p" style="margin:0">Ainda não houve notas nesta festa.</p>'
      : ranking.map(function (r, i) {
          var medalha = i === 0 ? '👑' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i + 1) + 'º';
          return (
            '<div class="cel-musica-item">' +
            '<span style="font-size:22px;width:30px;text-align:center">' + medalha + '</span>' +
            avatarCelHtml(r.apelido) +
            '<div class="cel-musica-info"><b>' + escapeHtml(r.apelido) + '</b><small>' + r.musicas + (r.musicas === 1 ? ' música' : ' músicas') + '</small></div>' +
            '<b style="font-family:var(--font-display);font-size:24px;color:var(--yellow)">' + (r.nota !== null ? escapeHtml(F.formatarNota100(r.nota)) : '—') + '</b>' +
            '</div>'
          );
        }).join('');

    var histHtml = concluidas.slice(0, 20).map(function (p, idx) {
      return (
        '<div class="cel-musica-item">' +
        avatarCelHtml(p.apelido) +
        '<div class="cel-musica-info"><b>' + escapeHtml(F.nomeCantor(p)) + '</b><small>' + escapeHtml(p.titulo) + '</small></div>' +
        '<b style="color:var(--yellow);font-size:20px;margin-right:4px">' + (p.nota !== null ? escapeHtml(F.formatarNota100(p.nota)) : '—') + '</b>' +
        '<button type="button" class="cel-btn cel-btn-sec cel-btn-sm" data-card-idx="' + idx + '">📸</button>' +
        '</div>'
      );
    }).join('');

    return (
      (encerrada
        ? '<div class="cel-card" style="text-align:center"><h1 class="cel-h1">🏆 Festa encerrada!</h1><p class="cel-p">Valeu por cantar no Wil Karaokê! Salve seu card abaixo ou entre em uma nova festa.</p><button type="button" id="btnSairFestaFim" class="cel-btn">Entrar em outra festa</button></div>'
        : '') +
      '<div class="cel-card">' +
      '<div class="cel-row" style="justify-content:space-between;margin-bottom:10px"><h2 class="cel-h2" style="margin:0">🏆 Ranking da Noite</h2>' +
      (ranking[0] ? '<button type="button" id="btnCardPodio" class="cel-btn cel-btn-sec cel-btn-sm">📸 Card do Campeão</button>' : '') +
      '</div>' +
      rankHtml +
      '</div>' +
      (histHtml ? '<div class="cel-card"><h2 class="cel-h2">🎶 Músicas cantadas</h2>' + histHtml + '</div>' : '')
    );
  }

  function renderAbaComandar(atual) {
    var pausado = estado.festa.fase_palco === 'pausado';
    var chamando = estado.festa.fase_palco === 'chamando';
    var pessoasHtml = estado.pessoas.map(function (p) {
      var ehEu = p.id === estado.pessoa.id;
      return (
        '<div class="cel-musica-item">' +
        avatarCelHtml(p.apelido, p.avatar_url) +
        '<div class="cel-musica-info"><b>' + (p.e_anfitriao ? '👑 ' : '') + escapeHtml(p.apelido) + '</b></div>' +
        (!ehEu ? '<button type="button" class="cel-btn cel-btn-danger cel-btn-sm" data-kick="' + escapeHtml(p.id) + '">Remover</button>' : '<span class="cel-badge cel-badge-yellow">Você</span>') +
        '</div>'
      );
    }).join('');

    return (
      '<div class="cel-card">' +
      '<h2 class="cel-h2">🎛️ Controles do Palco</h2>' +
      '<div class="cel-grid-2" style="margin-bottom:10px">' +
      '<button type="button" class="cel-btn ' + (pausado ? 'cel-btn-cyan' : 'cel-btn-sec') + '" data-host="' + (pausado ? 'continuar' : 'pausar') + '" ' + (!atual || chamando ? 'disabled' : '') + '>' + (pausado ? '▶️ Continuar' : '⏸️ Pausar') + '</button>' +
      '<button type="button" class="cel-btn cel-btn-sec" data-host="pular" ' + (!atual ? 'disabled' : '') + '>⏭️ Pular música</button>' +
      '<button type="button" class="cel-btn cel-btn-sec" data-host="seek-back" ' + (!atual || chamando ? 'disabled' : '') + '>⏪ -10s</button>' +
      '<button type="button" class="cel-btn cel-btn-sec" data-host="seek-fwd" ' + (!atual || chamando ? 'disabled' : '') + '>⏩ +10s</button>' +
      '</div>' +
      (chamando
        ? '<button type="button" class="cel-btn cel-btn-cyan" data-host="segurar" style="margin-bottom:10px">' + (estado.festa.segurando ? '▶️ Liberar contagem de 15s' : '✋ Segurar contagem (esperar cantor)') + '</button>'
        : '') +
      '<button type="button" class="cel-btn cel-btn-sec" data-host="trancar" style="margin-bottom:10px">' + (estado.festa.fila_trancada ? '🔓 Reabrir fila de músicas' : '🔒 Trancar fila (últimas músicas)') + '</button>' +
      '<button type="button" id="btnCopiarConvite" class="cel-btn cel-btn-cyan" style="margin-bottom:10px">🔗 Copiar link de convite pros amigos</button>' +
      '<button type="button" class="cel-btn cel-btn-danger" data-host="encerrar">🏆 Encerrar festa e mostrar Pódio</button>' +
      '</div>' +
      '<div class="cel-card"><h2 class="cel-h2">👥 Na festa (' + estado.pessoas.length + ')</h2>' + pessoasHtml + '</div>'
    );
  }

  // ===================== EVENTOS DENTRO DA FESTA =====================
  function ligarEventosFesta() {
    var btnPerfil = document.getElementById('btnMeuPerfil');
    if (btnPerfil) {
      btnPerfil.onclick = function () { abrirModalPerfilSelfie(); };
    }

    rootEl.querySelectorAll('[data-aba]').forEach(function (btn) {
      btn.onclick = function () {
        estado.aba = btn.getAttribute('data-aba');
        render();
      };
    });

    // Busca & Catálogo (atualiza somente #listaResultados sem recriar o input — teclado nunca fecha!)
    var formBusca = document.getElementById('formBusca');
    var txtBusca = document.getElementById('txtBuscaMusica');
    if (txtBusca) {
      txtBusca.oninput = function () {
        estado.termoBusca = txtBusca.value;
        if (estado.resultadosYt !== null && !estado.termoBusca.trim()) {
          estado.resultadosYt = null;
        }
        if (estado.resultadosYt === null) {
          atualizarListaResultadosDom();
        }
      };
    }
    if (formBusca) {
      formBusca.onsubmit = function (e) {
        e.preventDefault();
        buscarNoYouTube(estado.termoBusca);
      };
    }
    var btnYt = document.getElementById('btnBuscarYt');
    if (btnYt) {
      btnYt.onclick = function () { buscarNoYouTube(estado.termoBusca); };
    }
    var btnLimpar = document.getElementById('btnLimparYt');
    if (btnLimpar) {
      btnLimpar.onclick = function () {
        estado.resultadosYt = null;
        estado.avisoBusca = '';
        render();
      };
    }
    var btnColar = document.getElementById('btnColarLink');
    if (btnColar) {
      btnColar.onclick = async function () {
        try {
          var texto = await navigator.clipboard.readText();
          if (texto) {
            estado.termoBusca = texto.trim();
            buscarNoYouTube(estado.termoBusca);
            return;
          }
        } catch (e) {}
        var inp = document.getElementById('txtBuscaMusica');
        if (inp) {
          inp.focus();
          mostrarToast('Cole o link do YouTube no campo de busca!');
        }
      };
    }

    rootEl.querySelectorAll('[data-genero]').forEach(function (ch) {
      ch.onclick = function () {
        estado.generoAtivo = ch.getAttribute('data-genero');
        estado.termoBusca = '';
        estado.resultadosYt = null;
        estado.avisoBusca = '';
        render();
      };
    });

    ligarBotoesPedir();

    // Reações & Stickers
    rootEl.querySelectorAll('[data-emoji]').forEach(function (b) {
      b.onclick = function () { enviarEmoji(b.getAttribute('data-emoji')); };
    });
    rootEl.querySelectorAll('[data-sticker]').forEach(function (b) {
      b.onclick = function () { enviarSticker(b.getAttribute('data-sticker')); };
    });

    // Fila
    rootEl.querySelectorAll('[data-remover]').forEach(function (b) {
      b.onclick = function () { removerPedido(b.getAttribute('data-remover')); };
    });
    rootEl.querySelectorAll('[data-subir]').forEach(function (b) {
      b.onclick = function () { subirPedido(b.getAttribute('data-subir')); };
    });

    // Controles do Host
    rootEl.querySelectorAll('[data-host]').forEach(function (b) {
      b.onclick = function () {
        var cmd = b.getAttribute('data-host');
        if (cmd === 'seek-back') hostAcaoPalco('seek', -10);
        else if (cmd === 'seek-fwd') hostAcaoPalco('seek', 10);
        else hostAcaoPalco(cmd);
      };
    });

    rootEl.querySelectorAll('[data-kick]').forEach(function (b) {
      b.onclick = async function () {
        var pid = b.getAttribute('data-kick');
        await supabase.from('karaoke_pessoas').update({ ativo: false }).eq('id', pid);
        mostrarToast('Participante removido');
        await atualizarEstadoFesta();
      };
    });

    var btnConvite = document.getElementById('btnCopiarConvite');
    if (btnConvite) {
      btnConvite.onclick = async function () {
        var link = C.urlEntrar(estado.festa.codigo);
        var texto = '🎤 Bora cantar no Wil Karaokê! Entra na festa "' + estado.festa.nome + '" por aqui:\n' + link;
        if (navigator.share) {
          try { await navigator.share({ title: estado.festa.nome, text: texto, url: link }); return; } catch (e) {}
        }
        try {
          await navigator.clipboard.writeText(link);
          mostrarToast('🔗 Link da festa copiado! Cole no WhatsApp');
        } catch (e) {
          mostrarToast('Código da sala: ' + estado.festa.codigo);
        }
      };
    }

    // Cards de Stories
    var btnCardPodio = document.getElementById('btnCardPodio');
    if (btnCardPodio) {
      btnCardPodio.onclick = function () {
        var top1 = C.calcularRanking(estado.pedidos)[0];
        if (!top1) return;
        abrirCardStories(
          '👑 1º LUGAR NO PÓDIO',
          top1.apelido,
          top1.musicas + (top1.musicas === 1 ? ' música cantada' : ' músicas cantadas'),
          top1.nota !== null ? F.formatarNota100(top1.nota) : null,
          'Campeão(ã) da noite no Wil Karaokê!'
        );
      };
    }

    var concluidas = estado.pedidos
      .filter(function (p) { return p.status === 'concluido'; })
      .sort(function (a, b) { return Date.parse(b.concluido_em || 0) - Date.parse(a.concluido_em || 0); });

    rootEl.querySelectorAll('[data-card-idx]').forEach(function (b) {
      b.onclick = function () {
        var item = concluidas[Number(b.getAttribute('data-card-idx'))];
        if (!item) return;
        var faixa = F.faixaNota(item.nota);
        abrirCardStories(
          'NOTA DA PLATEIA',
          F.nomeCantor(item),
          item.titulo,
          item.nota !== null ? F.formatarNota100(item.nota) : null,
          F.sortear(faixa)
        );
      };
    });

    var btnSairFim = document.getElementById('btnSairFestaFim');
    if (btnSairFim) {
      btnSairFim.onclick = function () {
        limparSessao();
        estado.festa = null;
        estado.pessoa = null;
        estado.modo = 'inicio';
        render();
      };
    }
  }

  // ===================== INICIALIZAÇÃO =====================
  async function iniciar() {
    supabase = C.criarSupabase();
    var params = new URLSearchParams(global.location.search);
    var cParam = (params.get('c') || '').trim().toUpperCase();
    var sParam = (params.get('s') || '').trim().toUpperCase();

    if (cParam) {
      var rCmd = await supabase.from('karaoke_festas').select('*').eq('codigo_comando', cParam).maybeSingle();
      if (rCmd.data && rCmd.data.estado !== 'encerrada') {
        estado.codigoParam = cParam;
        estado.festaPreview = rCmd.data;
        estado.modo = 'comandar';
        render();
        return;
      }
      mostrarToast('Este QR de comando já foi usado ou expirou.');
    }

    if (sParam) {
      var rSala = await supabase.from('karaoke_festas').select('*').eq('codigo', sParam).maybeSingle();
      if (rSala.data && rSala.data.estado !== 'encerrada') {
        // Se já tem sessão salva nessa MESMA festa, reconecta direto sem pedir apelido de novo!
        var sess = lerSessaoSalva();
        if (sess && sess.festaId === rSala.data.id) {
          var rEu = await supabase.from('karaoke_pessoas').select('*').eq('id', sess.pessoaId).eq('ativo', true).maybeSingle();
          if (rEu.data) {
            await entrarNaSalaConectada(rSala.data, rEu.data);
            return;
          }
        }
        estado.codigoParam = sParam;
        estado.festaPreview = rSala.data;
        estado.modo = 'entrar';
        render();
        return;
      }
      mostrarToast('Festa não encontrada ou já encerrada.');
    }

    estado.modo = 'inicio';
    render();
  }

  function filtrarCatalogoLocal() {
    var termo = (estado.termoBusca || '').trim().toLowerCase();
    return estado.catalogo.filter(function (m) {
      if (termo) return (m.titulo + ' ' + m.artista + ' ' + m.genero).toLowerCase().indexOf(termo) !== -1;
      if (estado.generoAtivo === 'Mais Pedidas') return true;
      return m.genero === estado.generoAtivo;
    }).slice(0, 30);
  }

  function ligarBotoesPedir() {
    var listaAtiva = estado.resultadosYt !== null ? estado.resultadosYt : filtrarCatalogoLocal();
    rootEl.querySelectorAll('[data-pedir-idx]').forEach(function (b) {
      b.onclick = function () {
        var m = listaAtiva[Number(b.getAttribute('data-pedir-idx'))];
        if (m) abrirModalConfirmarMusica(m);
      };
    });
  }

  function atualizarListaResultadosDom() {
    var box = document.getElementById('listaResultados');
    if (!box) return;
    var listaExibir = estado.resultadosYt !== null ? estado.resultadosYt : filtrarCatalogoLocal();
    var itensHtml = listaExibir
      .map(function (m, idx) {
        return (
          '<div class="cel-musica-item">' +
          '<img class="cel-thumb" loading="lazy" src="' + escapeHtml(m.thumbnail || ('https://i.ytimg.com/vi/' + m.video_id + '/mqdefault.jpg')) + '" alt="">' +
          '<div class="cel-musica-info"><b>' + escapeHtml(m.titulo) + '</b><small>' + escapeHtml(m.artista || m.canal || m.genero || '') + '</small></div>' +
          '<button type="button" class="cel-btn cel-btn-sm" data-pedir-idx="' + idx + '">+ Pedir</button>' +
          '</div>'
        );
      })
      .join('');
    box.innerHTML = itensHtml || '<div class="cel-card" style="text-align:center"><p class="cel-p" style="margin:0">Não achou no catálogo? Toque em <b>▶ Buscar no YouTube</b> ali em cima!</p></div>';
    ligarBotoesPedir();
  }

  iniciar();
})(window);
