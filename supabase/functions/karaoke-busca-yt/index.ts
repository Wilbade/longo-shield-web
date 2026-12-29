import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function jsonRes(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

function extrairVideoId(input: string): string | null {
  const s = (input || "").trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(s)) return s;
  const patterns = [
    /[?&]v=([a-zA-Z0-9_-]{11})/,
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/(?:embed|shorts|live)\/([a-zA-Z0-9_-]{11})/,
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (m?.[1]) return m[1];
  }
  return null;
}

function parseIsoDurationSeconds(iso: string): number {
  const m = (iso || "").match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
}

function decodificarHtml(str: string): string {
  return (str || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function separarTituloArtista(rawTitle: string, channelTitle: string) {
  const clean = decodificarHtml(rawTitle)
    .replace(/\[?\(?\s*(karaok[eê]|playback|instrumental|letra|lyrics|hd|4k|oficial|official|vers[aã]o karaok[eê]|com letra)\s*\)?\]?/gi, "")
    .replace(/\s*\|\s*.*$/, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-–—|:]+|[\s\-–—|:]+$/g, "")
    .trim();

  const parts = clean.split(/\s+[-–—]\s+/);
  if (parts.length >= 2) {
    return {
      artista: parts[0].trim().slice(0, 80),
      titulo: parts.slice(1).join(" - ").trim().slice(0, 120) || clean.slice(0, 120),
    };
  }
  return {
    titulo: (clean || decodificarHtml(rawTitle)).slice(0, 120),
    artista: decodificarHtml(channelTitle).slice(0, 80),
  };
}

function normalizarTermo(q: string): string {
  return q
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function obterYoutubeKey(supabase: ReturnType<typeof createClient>): Promise<string> {
  const envKey = Deno.env.get("YOUTUBE_API_KEY")?.trim();
  if (envKey) return envKey;

  const { data } = await supabase
    .from("config_privada")
    .select("chave_valor")
    .eq("chave_nome", "YOUTUBE_API_KEY")
    .limit(1)
    .maybeSingle();

  return (data?.chave_valor || "").trim();
}

async function buscarPorIds(ids: string[], apiKey: string, generoDefault = "YouTube") {
  if (!ids.length) return [];
  const vUrl =
    `https://www.googleapis.com/youtube/v3/videos?part=snippet,status,contentDetails` +
    `&id=${encodeURIComponent(ids.join(","))}&key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(vUrl);
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`YouTube videos API ${res.status}: ${errText.slice(0, 200)}`);
  }
  const data = await res.json();
  const items = Array.isArray(data.items) ? data.items : [];
  const out = [];
  for (const item of items) {
    if (item.status?.embeddable !== true) continue;
    const dur = parseIsoDurationSeconds(item.contentDetails?.duration || "");
    if (dur > 0 && (dur < 45 || dur > 720)) continue;
    const sn = item.snippet || {};
    const { titulo, artista } = separarTituloArtista(sn.title || "", sn.channelTitle || "");
    const thumb =
      sn.thumbnails?.medium?.url ||
      sn.thumbnails?.high?.url ||
      sn.thumbnails?.default?.url ||
      `https://i.ytimg.com/vi/${item.id}/mqdefault.jpg`;
    out.push({
      video_id: item.id,
      titulo,
      artista,
      genero: generoDefault,
      thumbnail: thumb,
      duracao_s: dur,
      canal: decodificarHtml(sn.channelTitle || ""),
    });
  }
  return out;
}

async function buscarYoutube(query: string, apiKey: string, maxResults = 12, generoDefault = "YouTube") {
  const temKaraoke = /karaok|playback|instrumental/i.test(query);
  const qFinal = temKaraoke ? query : `${query} karaoke`;
  const sUrl =
    `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video` +
    `&videoEmbeddable=true&maxResults=${maxResults}&relevanceLanguage=pt&regionCode=BR` +
    `&q=${encodeURIComponent(qFinal)}&key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(sUrl);
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`YouTube search API ${res.status}: ${errText.slice(0, 200)}`);
  }
  const data = await res.json();
  const ids: string[] = (data.items || [])
    .map((it: { id?: { videoId?: string } }) => it.id?.videoId)
    .filter((id: string | undefined): id is string => Boolean(id));

  if (!ids.length) return [];
  const validos = await buscarPorIds(ids, apiKey, generoDefault);
  // Preserva ordem de relevância da busca
  const map = new Map(validos.map((v) => [v.video_id, v]));
  return ids.map((id) => map.get(id)).filter((v): v is NonNullable<typeof v> => Boolean(v));
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const supabase = createClient(supabaseUrl, serviceKey);

    let q = "";
    let urlParam = "";
    let seedGenero = "";
    let seedQuery = "";

    const url = new URL(req.url);
    if (req.method === "GET") {
      q = url.searchParams.get("q") || "";
      urlParam = url.searchParams.get("url") || "";
    } else {
      const body = await req.json().catch(() => ({}));
      q = String(body.q || "");
      urlParam = String(body.url || "");
      seedGenero = String(body.seedGenero || "");
      seedQuery = String(body.seedQuery || "");
    }

    const apiKey = await obterYoutubeKey(supabase);

    // 1. Resolver link direto do YouTube (custo 1 unidade ou oEmbed grátis)
    const directId = extrairVideoId(urlParam || q);
    if (directId) {
      if (apiKey) {
        const found = await buscarPorIds([directId], apiKey, "YouTube");
        if (found.length > 0) {
          return jsonRes({ fonte: "youtube_url", resultados: found });
        }
        return jsonRes({
          fonte: "youtube_url",
          resultados: [],
          aviso: "Este vídeo bloqueia reprodução fora do YouTube (embed desativado pelo canal). Tente outra versão!",
        });
      }
      // Fallback oEmbed sem API key
      const oe = await fetch(
        `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${directId}&format=json`
      );
      if (oe.ok) {
        const d = await oe.json();
        const { titulo, artista } = separarTituloArtista(d.title || "", d.author_name || "");
        return jsonRes({
          fonte: "oembed",
          resultados: [{
            video_id: directId,
            titulo,
            artista,
            genero: "YouTube",
            thumbnail: d.thumbnail_url || `https://i.ytimg.com/vi/${directId}/mqdefault.jpg`,
            duracao_s: 0,
            canal: d.author_name || "",
          }],
        });
      }
      return jsonRes({ fonte: "oembed", resultados: [], aviso: "Vídeo não encontrado no YouTube." });
    }

    // 2. Seed controlado de catálogo por gênero
    if (seedGenero && seedQuery && apiKey) {
      const encontrados = await buscarYoutube(seedQuery, apiKey, 10, seedGenero);
      if (encontrados.length > 0) {
        const rows = encontrados.map((item, idx) => ({
          video_id: item.video_id,
          titulo: item.titulo,
          artista: item.artista,
          genero: seedGenero,
          thumbnail: item.thumbnail,
          popularidade: Math.max(50, 100 - idx * 4),
          embeddable: true,
          origem: "curado",
        }));
        await supabase.from("karaoke_catalogo").upsert(rows, { onConflict: "video_id" });
      }
      return jsonRes({ fonte: "seed", genero: seedGenero, inseridos: encontrados.length, resultados: encontrados });
    }

    // 3. Busca textual normal com cache inteligente de 7 dias no Postgres
    const termoNorm = normalizarTermo(q);
    if (termoNorm.length < 2) {
      return jsonRes({ fonte: "vazio", resultados: [] });
    }

    const seteDiasAtras = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data: cached } = await supabase
      .from("karaoke_cache_busca")
      .select("resultados_json, atualizado_em")
      .eq("termo_normalizado", termoNorm)
      .gte("atualizado_em", seteDiasAtras)
      .maybeSingle();

    if (cached && Array.isArray(cached.resultados_json) && cached.resultados_json.length > 0) {
      return jsonRes({ fonte: "cache", resultados: cached.resultados_json });
    }

    if (!apiKey) {
      return jsonRes({
        fonte: "sem_chave",
        resultados: [],
        aviso: "Chave da API do YouTube ainda não configurada. Cole o link direto do YouTube!",
      }, 200);
    }

    const resultados = await buscarYoutube(q.trim(), apiKey, 12, "YouTube");

    if (resultados.length > 0) {
      await supabase.from("karaoke_cache_busca").upsert({
        termo_normalizado: termoNorm,
        resultados_json: resultados,
        atualizado_em: new Date().toISOString(),
      }, { onConflict: "termo_normalizado" });

      // Enriquece catálogo local silenciosamente com os 3 primeiros resultados embeddables
      const topCatalogo = resultados.slice(0, 3).map((item) => ({
        video_id: item.video_id,
        titulo: item.titulo,
        artista: item.artista,
        genero: "YouTube",
        thumbnail: item.thumbnail,
        popularidade: 20,
        embeddable: true,
        origem: "youtube_cache",
      }));
      await supabase
        .from("karaoke_catalogo")
        .upsert(topCatalogo, { onConflict: "video_id", ignoreDuplicates: true });
    }

    return jsonRes({ fonte: "youtube", resultados });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return jsonRes({ erro: msg, resultados: [] }, 500);
  }
});
