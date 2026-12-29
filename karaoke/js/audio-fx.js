// Sintetizador de efeitos sonoros 100% Web Audio API (zero MP3s externos)
(function (global) {
  'use strict';

  var ctx = null;
  var rufarGain = null;

  function getCtx() {
    var AudioCtx = global.AudioContext || global.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(function () {});
    }
    return ctx;
  }

  function criarRuido(audioCtx, duracao) {
    var buffer = audioCtx.createBuffer(1, Math.ceil(audioCtx.sampleRate * duracao), audioCtx.sampleRate);
    var data = buffer.getChannelData(0);
    for (var i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    var src = audioCtx.createBufferSource();
    src.buffer = buffer;
    return src;
  }

  function tocarNotaOsc(audioCtx, destino, freq, inicio, duracao, ganho, tipo) {
    var osc = audioCtx.createOscillator();
    var g = audioCtx.createGain();
    osc.type = tipo || 'triangle';
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, inicio);
    g.gain.exponentialRampToValueAtTime(ganho, inicio + 0.02);
    g.gain.setValueAtTime(ganho, inicio + duracao * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, inicio + duracao);
    osc.connect(g).connect(destino);
    osc.start(inicio);
    osc.stop(inicio + duracao + 0.03);
    return osc;
  }

  function prato(audioCtx, inicio, duracao, ganho) {
    var src = criarRuido(audioCtx, duracao);
    var hp = audioCtx.createBiquadFilter();
    var g = audioCtx.createGain();
    hp.type = 'highpass';
    hp.frequency.value = 5000;
    g.gain.setValueAtTime(ganho, inicio);
    g.gain.exponentialRampToValueAtTime(0.0001, inicio + duracao);
    src.connect(hp).connect(g).connect(audioCtx.destination);
    src.start(inicio);
    src.stop(inicio + duracao);
  }

  function batidaCaixa(audioCtx, destino, quando, forca) {
    var src = criarRuido(audioCtx, 0.09);
    var bp = audioCtx.createBiquadFilter();
    var g = audioCtx.createGain();
    bp.type = 'bandpass';
    bp.frequency.value = 1800;
    bp.Q.value = 0.7;
    g.gain.setValueAtTime(forca, quando);
    g.gain.exponentialRampToValueAtTime(0.0001, quando + 0.08);
    src.connect(bp).connect(g).connect(destino);
    src.start(quando);
    src.stop(quando + 0.09);

    var osc = audioCtx.createOscillator();
    var og = audioCtx.createGain();
    osc.frequency.setValueAtTime(190, quando);
    osc.frequency.exponentialRampToValueAtTime(120, quando + 0.06);
    og.gain.setValueAtTime(forca * 0.55, quando);
    og.gain.exponentialRampToValueAtTime(0.0001, quando + 0.07);
    osc.connect(og).connect(destino);
    osc.start(quando);
    osc.stop(quando + 0.08);
  }

  function pararRufar() {
    try {
      if (rufarGain) rufarGain.disconnect();
    } catch (e) {}
    rufarGain = null;
  }

  function tocarRufarTambores(duracaoMs) {
    try {
      var audioCtx = getCtx();
      if (!audioCtx) return;
      pararRufar();
      var g = audioCtx.createGain();
      g.connect(audioCtx.destination);
      rufarGain = g;
      var totalS = (duracaoMs || 4800) / 1000;
      var agora = audioCtx.currentTime;
      var t = 0;
      while (t < totalS) {
        var p = t / totalS;
        var forca = Math.round((0.05 + 0.28 * p * p) * 1000) / 1000;
        batidaCaixa(audioCtx, g, agora + t, forca);
        t += 1 / (10 + 18 * p);
      }
    } catch (e) {}
  }

  function tocarResultadoNota(faixa) {
    try {
      var audioCtx = getCtx();
      if (!audioCtx) return;
      var a = audioCtx.currentTime + 0.02;

      if (faixa === 'cem' || faixa === 'alta') {
        prato(audioCtx, a, 1.5, 0.32);
        var fanfarra = [[523.3, 0, 0.14], [659.3, 0.14, 0.14], [784, 0.28, 0.14], [1046.5, 0.42, 0.72]];
        fanfarra.forEach(function (n) {
          tocarNotaOsc(audioCtx, audioCtx.destination, n[0], a + n[1], n[2], 0.16, 'triangle');
          tocarNotaOsc(audioCtx, audioCtx.destination, n[0] / 2, a + n[1], n[2], 0.07, 'square');
        });
        if (faixa === 'cem') {
          [[784, 1.18, 0.12], [1046.5, 1.3, 0.12], [1318.5, 1.42, 0.65]].forEach(function (n) {
            tocarNotaOsc(audioCtx, audioCtx.destination, n[0], a + n[1], n[2], 0.14, 'triangle');
          });
        }
      } else if (faixa === 'media') {
        prato(audioCtx, a, 0.7, 0.2);
        tocarNotaOsc(audioCtx, audioCtx.destination, 587.3, a, 0.12, 0.15, 'triangle');
        tocarNotaOsc(audioCtx, audioCtx.destination, 784, a + 0.16, 0.5, 0.15, 'triangle');
      } else if (faixa === 'baixa') {
        var lp = audioCtx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 900;
        lp.connect(audioCtx.destination);
        var notas = [[311.1, 0, 0.38], [293.7, 0.42, 0.38], [277.2, 0.84, 0.38], [261.6, 1.26, 1.1]];
        notas.forEach(function (n, idx) {
          var osc = tocarNotaOsc(audioCtx, lp, n[0], a + n[1], n[2], 0.12, 'sawtooth');
          if (idx === notas.length - 1) {
            var vib = audioCtx.createOscillator();
            var vg = audioCtx.createGain();
            vib.frequency.value = 6;
            vg.gain.value = 6;
            vib.connect(vg).connect(osc.frequency);
            vib.start(a + n[1]);
            vib.stop(a + n[1] + n[2]);
          }
        });
      } else {
        // Grilo cri-cri-cri (sem voto)
        for (var r = 0; r < 3; r += 1) {
          for (var s = 0; s < 3; s += 1) {
            tocarNotaOsc(audioCtx, audioCtx.destination, 4400, a + r * 0.68 + s * 0.06, 0.045, 0.05, 'sine');
          }
        }
      }
    } catch (e) {}
  }

  function tocarCampainha() {
    try {
      var audioCtx = getCtx();
      if (!audioCtx) return;
      var agora = audioCtx.currentTime;
      [[1318.5, 0], [1760, 0.11]].forEach(function (pair) {
        tocarNotaOsc(audioCtx, audioCtx.destination, pair[0], agora + pair[1], 0.45, 0.11, 'sine');
      });
    } catch (e) {}
  }

  global.WilAudio = {
    desbloquear: getCtx,
    rufar: tocarRufarTambores,
    pararRufar: pararRufar,
    resultado: tocarResultadoNota,
    campainha: tocarCampainha,
  };
})(window);
