// Banco original de frases divertidas do Wil Karaokê (com baralho sem repetição)
(function (global) {
  'use strict';

  var FRASES = {
    chamada: [
      'Solta o gogó, {nome}! 🎤',
      'Palco liberado pra {nome}! 🔥',
      'Chegou a hora de {nome} brilhar! ✨',
      'Faz barulho pra {nome}! 👏',
      'Sem fugir agora, {nome}! 😏',
      'O microfone chamou: {nome}! 🎶',
      'Prepara a plateia, lá vem {nome}! 🚀',
      'Agora o show é com {nome}! ⭐',
      'Aumenta o volume que {nome} vai destruir o refrão! 🔥',
      'Segura o copo que é a vez de {nome}! 🍻',
      'Sem desculpa de dor de garganta, {nome}! 😂',
      'Larga o celular e vem pro palco, {nome}! 📱',
      'Atenção, vizinhança: {nome} pegou o microfone! 📢',
    ],
    filaVazia: [
      'A fila zerou! Quem vai ser o próximo corajoso? 😏',
      'Silêncio na sala… alguém salva esse microfone! 🎤',
      'Microfone livre, palco aceso, zero desculpas! 🔥',
      'Quem disse "daqui a pouco eu canto"? Chegou a hora! 👀',
      'Só mais uma… a gente sabe que nunca é só uma 😂',
      'Aponta pra alguém na sala. Pronto, é essa pessoa! 👉',
      'O palco tá com saudade de um modão ou rockzinho! 🎶',
      'Quem não cantar hoje paga a próxima rodada! 🍻',
      'Microfone esfriando… cadê o artista da turma? 🎤',
    ],
    suspense: [
      'E a nota de {nome} é…',
      'A bancada da sala decidiu…',
      'Segura o coração, {nome}…',
      'Respira fundo, {nome}…',
      'O VAR da afinação analisou {nome}…',
    ],
    coluna: [
      'Bora cantar! 🎤',
      'Entra na fila!',
      'Escolhe a sua!',
      'Sua vez agora!',
    ],
    rodapeProxima: [
      'Já vai aquecendo a voz! 🔥',
      'Toma uma água e vem! 💧',
      'Fica por perto do palco! 👀',
      'Dá tempo de ensaiar o refrão! 🎶',
    ],
    rodapeUltima: [
      'Última da fila! Quem entra depois? 👀',
      'Tem vaga na fila — pega o celular! 📱',
      'A próxima música pode ser a sua! 🎤',
      'Não deixa o palco esfriar! 🔥',
    ],
    rodapeSozinho: [
      'Chama a galera pra escanear o QR! 📱',
      'Cantar com plateia é muito mais divertido! 🎉',
      'Mostra esse QR pro povo da sala! 🎤',
    ],
    cem: [
      'CEM! Parou a festa inteira! 💯',
      'Nota máxima! Pode emoldurar esse momento! 🏆',
      '100 cravado! A casa veio abaixo! 🚀',
      'Perfeição! Pode largar o microfone e sair andando! 🎤⬇️',
      'CEM! Hoje a festa já tem dono! 👑',
      'Nota 100! Os vizinhos vão pedir bis! 🎉',
      'Alguém liga pro Rock in Rio! 🎸',
      'Profissional infiltrado na sala — assim não vale! 🎤',
    ],
    alta: [
      'Mandou muito! Já pode fechar turnê! 🎤',
      'A sala inteira foi à loucura! 🙌',
      'Cadê o contrato com a gravadora? 🏆',
      'Isso não foi karaokê, foi show particular! 🌟',
      'Arrepiou geral! Merece bis! 🔁',
      'Disco de ouro garantido hoje! 🥇',
      'Até o Wi-Fi ficou mais forte depois dessa! 📶',
      'Show de bola! Já pode cobrar couvert artístico! 💸',
      'A caixa de som pediu autógrafo! ✍️',
    ],
    media: [
      'Mandou bem demais! 👏',
      'Aprovado pela bancada da sala! ✅',
      'Tá esquentando! Na próxima bate 100! 🔥',
      'A galera curtiu, hein! 😎',
      'Já garantiu o convite da próxima festa! 🎟️',
      'Deu pra sentir a emoção no refrão! ✨',
      'Mais uma gelada e já vira show internacional! 🍻',
      'Passou de ano com louvor! 🎓',
    ],
    baixa: [
      'O importante é a coragem — e disso sobrou! 😂',
      'A letra correu na frente, mas a luta foi bonita! 🏃',
      'Coragem nota 100, afinação a gente conversa depois! 🙈',
      'O microfone sobreviveu, tá ótimo! 🎤',
      'Aquecimento feito! Bora pra revanche? 🔄',
      'História garantida pro grupo dos amigos! 😅',
      'Só por Jesus, mas a gente ama! 🤦😂',
      'Os vizinhos já tão digitando no grupo da vizinhança… 📱',
      'Chama o VAR da afinação! 📺',
      'Cantar no tom é opcional, o importante é a emoção! 😂',
      'Pelo menos ninguém desligou o disjuntor da casa! ⚡',
    ],
    'sem-voto': [
      'Ninguém votou… a plateia tava comendo salgadinho! 🥟',
      'Todo mundo cantou junto e esqueceu de votar! 🎶',
      'Os jurados foram buscar gelo! 🧊',
      'Plateia hipnotizada, esqueceu o celular! 📱',
      'Nota secreta: só a TV sabe o quanto foi bom! 🤫',
      'Os jurados tavam abastecendo o copo! 🍻',
    ],
  };

  var historico = {};

  function sortear(chave) {
    var lista = FRASES[chave] || [''];
    if (!historico[chave]) historico[chave] = [];
    if (historico[chave].length >= lista.length) {
      historico[chave] = lista.length > 1 ? historico[chave].slice(-1) : [];
    }
    var disponiveis = lista.filter(function (f) {
      return historico[chave].indexOf(f) === -1;
    });
    var escolhida = disponiveis[Math.floor(Math.random() * disponiveis.length)] || lista[0];
    historico[chave].push(escolhida);
    return escolhida;
  }

  function faixaNota(nota) {
    if (nota === null || typeof nota === 'undefined') return 'sem-voto';
    var n = Number(nota);
    if (n >= 10) return 'cem';
    if (n >= 9) return 'alta';
    if (n >= 7.5) return 'media';
    return 'baixa';
  }

  function formatarNota100(nota) {
    if (nota === null || typeof nota === 'undefined') return '';
    return String(Math.round(Number(nota) * 10));
  }

  function nomeCantor(item) {
    if (!item) return '';
    return item.dupla_apelido || item.dupla
      ? item.apelido + ' & ' + (item.dupla_apelido || item.dupla)
      : item.apelido;
  }

  global.WilFrases = {
    sortear: sortear,
    faixaNota: faixaNota,
    formatarNota100: formatarNota100,
    nomeCantor: nomeCantor,
  };
})(window);
