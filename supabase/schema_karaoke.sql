-- ============================================================================
-- WIL KARAOKÊ — Schema Isolado (Supabase Postgres + Realtime + Storage + Cron)
-- Módulo totalmente independente de /os/, /ofertas/, /manutencao/ e raiz.
-- ============================================================================

-- 1. TABELA DE FESTAS (SALAS)
CREATE TABLE IF NOT EXISTS public.karaoke_festas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo text NOT NULL UNIQUE,
  codigo_comando text NOT NULL,
  nome text NOT NULL DEFAULT 'Festa de Karaokê',
  estado text NOT NULL DEFAULT 'aguardando'
    CHECK (estado IN ('aguardando', 'ativa', 'encerrada')),
  anfitriao_id uuid,
  anfitriao_apelido text,
  fila_trancada boolean NOT NULL DEFAULT false,
  pedido_atual_id uuid,
  fase_palco text NOT NULL DEFAULT 'livre'
    CHECK (fase_palco IN ('livre', 'chamando', 'tocando', 'pausado')),
  chamada_ate timestamptz,
  segurando boolean NOT NULL DEFAULT false,
  tv_token text NOT NULL DEFAULT encode(extensions.gen_random_bytes(16), 'hex'),
  ultima_nota_json jsonb,
  criada_em timestamptz NOT NULL DEFAULT now(),
  atualizada_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_karaoke_festas_codigo ON public.karaoke_festas (codigo);
CREATE INDEX IF NOT EXISTS idx_karaoke_festas_comando ON public.karaoke_festas (codigo_comando);
CREATE INDEX IF NOT EXISTS idx_karaoke_festas_atualizada ON public.karaoke_festas (atualizada_em);

-- 2. TABELA DE PARTICIPANTES
CREATE TABLE IF NOT EXISTS public.karaoke_pessoas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  festa_id uuid NOT NULL REFERENCES public.karaoke_festas(id) ON DELETE CASCADE,
  apelido text NOT NULL,
  avatar_url text,
  e_anfitriao boolean NOT NULL DEFAULT false,
  ativo boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_karaoke_pessoas_festa ON public.karaoke_pessoas (festa_id, ativo);
CREATE UNIQUE INDEX IF NOT EXISTS idx_karaoke_pessoas_apelido_ativo
  ON public.karaoke_pessoas (festa_id, lower(apelido))
  WHERE ativo = true;

-- 3. TABELA DE PEDIDOS / FILA / HISTÓRICO DE NOTAS
CREATE TABLE IF NOT EXISTS public.karaoke_pedidos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  festa_id uuid NOT NULL REFERENCES public.karaoke_festas(id) ON DELETE CASCADE,
  pessoa_id uuid NOT NULL REFERENCES public.karaoke_pessoas(id) ON DELETE CASCADE,
  apelido text NOT NULL,
  dupla_pessoa_id uuid REFERENCES public.karaoke_pessoas(id) ON DELETE SET NULL,
  dupla_apelido text,
  video_id text NOT NULL,
  titulo text NOT NULL,
  artista text NOT NULL DEFAULT '',
  thumbnail text NOT NULL DEFAULT '',
  rodada integer NOT NULL DEFAULT 1,
  ordem bigint NOT NULL DEFAULT (extract(epoch FROM now()) * 1000)::bigint,
  status text NOT NULL DEFAULT 'fila'
    CHECK (status IN ('fila', 'chamando', 'tocando', 'concluido', 'pulado', 'erro', 'removido')),
  nota numeric(4,1),
  emojis_json jsonb NOT NULL DEFAULT '{"🙈":0,"😂":0,"🙂":0,"👏":0,"❤️":0}'::jsonb,
  criado_em timestamptz NOT NULL DEFAULT now(),
  concluido_em timestamptz
);

CREATE INDEX IF NOT EXISTS idx_karaoke_pedidos_fila
  ON public.karaoke_pedidos (festa_id, status, rodada, ordem);
CREATE INDEX IF NOT EXISTS idx_karaoke_pedidos_pessoa
  ON public.karaoke_pedidos (festa_id, pessoa_id, status);

-- 4. CATÁLOGO CURADO DE MÚSICAS KARAOKÊ (EMBEDDABLE VERIFICADO)
CREATE TABLE IF NOT EXISTS public.karaoke_catalogo (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  video_id text NOT NULL UNIQUE,
  titulo text NOT NULL,
  artista text NOT NULL DEFAULT '',
  genero text NOT NULL DEFAULT 'Pop',
  thumbnail text NOT NULL DEFAULT '',
  popularidade integer NOT NULL DEFAULT 10,
  embeddable boolean NOT NULL DEFAULT true,
  origem text NOT NULL DEFAULT 'curado',
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_karaoke_catalogo_genero
  ON public.karaoke_catalogo (genero, popularidade DESC);
CREATE INDEX IF NOT EXISTS idx_karaoke_catalogo_pop
  ON public.karaoke_catalogo (popularidade DESC)
  WHERE embeddable = true;

-- 5. CACHE INTERNO DE BUSCAS YOUTUBE (EXCLUSIVO SERVICE ROLE / EDGE FUNCTION)
CREATE TABLE IF NOT EXISTS public.karaoke_cache_busca (
  termo_normalizado text PRIMARY KEY,
  resultados_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================================
ALTER TABLE public.karaoke_festas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.karaoke_pessoas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.karaoke_pedidos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.karaoke_catalogo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.karaoke_cache_busca ENABLE ROW LEVEL SECURITY;

-- Permissões explícitas de API para anon e authenticated
GRANT SELECT, INSERT, UPDATE, DELETE ON public.karaoke_festas TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.karaoke_pessoas TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.karaoke_pedidos TO anon, authenticated;
GRANT SELECT ON public.karaoke_catalogo TO anon, authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

-- Políticas de acesso (modo festa aberta sem login; cache interno bloqueado para anon)
DROP POLICY IF EXISTS "karaoke_festas_all" ON public.karaoke_festas;
CREATE POLICY "karaoke_festas_all"
  ON public.karaoke_festas FOR ALL TO anon, authenticated
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "karaoke_pessoas_all" ON public.karaoke_pessoas;
CREATE POLICY "karaoke_pessoas_all"
  ON public.karaoke_pessoas FOR ALL TO anon, authenticated
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "karaoke_pedidos_all" ON public.karaoke_pedidos;
CREATE POLICY "karaoke_pedidos_all"
  ON public.karaoke_pedidos FOR ALL TO anon, authenticated
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "karaoke_catalogo_select" ON public.karaoke_catalogo;
CREATE POLICY "karaoke_catalogo_select"
  ON public.karaoke_catalogo FOR SELECT TO anon, authenticated
  USING (embeddable = true);

-- karaoke_cache_busca: intencionalmente SEM policy para anon/authenticated (somente service_role)

-- ============================================================================
-- FUNÇÕES RPC (ATÔMICAS, SECURITY INVOKER, SEARCH_PATH TRAVADO)
-- ============================================================================

-- Gera código curto sem letras ambíguas (0/O/1/I)
CREATE OR REPLACE FUNCTION public.karaoke_gerar_codigo(p_tamanho integer DEFAULT 5)
RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_chars text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_out text := '';
  v_i integer;
BEGIN
  FOR v_i IN 1..GREATEST(4, LEAST(p_tamanho, 12)) LOOP
    v_out := v_out || substr(v_chars, 1 + floor(random() * length(v_chars))::integer, 1);
  END LOOP;
  RETURN v_out;
END;
$$;

-- Cria nova sala na TV
CREATE OR REPLACE FUNCTION public.karaoke_criar_festa()
RETURNS public.karaoke_festas
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_codigo text;
  v_cmd text;
  v_row public.karaoke_festas;
  v_tentativas integer := 0;
BEGIN
  LOOP
    v_tentativas := v_tentativas + 1;
    v_codigo := public.karaoke_gerar_codigo(5);
    v_cmd := public.karaoke_gerar_codigo(8);
    BEGIN
      INSERT INTO public.karaoke_festas (codigo, codigo_comando)
      VALUES (v_codigo, v_cmd)
      RETURNING * INTO v_row;
      RETURN v_row;
    EXCEPTION WHEN unique_violation THEN
      IF v_tentativas > 10 THEN
        RAISE EXCEPTION 'Nao foi possivel gerar codigo unico de festa';
      END IF;
    END;
  END LOOP;
END;
$$;

-- Adiciona música à fila respeitando sistema justo de rodadas (round-robin)
CREATE OR REPLACE FUNCTION public.karaoke_adicionar_pedido(
  p_festa_id uuid,
  p_pessoa_id uuid,
  p_video_id text,
  p_titulo text,
  p_artista text DEFAULT '',
  p_thumbnail text DEFAULT '',
  p_dupla_pessoa_id uuid DEFAULT NULL
)
RETURNS public.karaoke_pedidos
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_festa public.karaoke_festas;
  v_pessoa public.karaoke_pessoas;
  v_dupla public.karaoke_pessoas;
  v_rodada_min integer;
  v_cantadas_ou_fila integer;
  v_rodada integer;
  v_pedido public.karaoke_pedidos;
BEGIN
  SELECT * INTO v_festa FROM public.karaoke_festas WHERE id = p_festa_id FOR UPDATE;
  IF NOT FOUND OR v_festa.estado <> 'ativa' THEN
    RAISE EXCEPTION 'Festa nao esta ativa';
  END IF;
  IF v_festa.fila_trancada THEN
    RAISE EXCEPTION 'Fila trancada pelo anfitriao';
  END IF;

  SELECT * INTO v_pessoa FROM public.karaoke_pessoas
   WHERE id = p_pessoa_id AND festa_id = p_festa_id AND ativo = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Participante nao encontrado na festa';
  END IF;

  IF p_dupla_pessoa_id IS NOT NULL AND p_dupla_pessoa_id <> p_pessoa_id THEN
    SELECT * INTO v_dupla FROM public.karaoke_pessoas
     WHERE id = p_dupla_pessoa_id AND festa_id = p_festa_id AND ativo = true;
  END IF;

  -- Rodada base = menor rodada atualmente na fila (ou 1 se fila vazia)
  SELECT COALESCE(MIN(rodada), 1) INTO v_rodada_min
    FROM public.karaoke_pedidos
   WHERE festa_id = p_festa_id AND status IN ('fila', 'chamando', 'tocando');

  -- Quantas músicas esta pessoa já tem esperando/no palco na rodada atual ou acima
  SELECT COUNT(*) INTO v_cantadas_ou_fila
    FROM public.karaoke_pedidos
   WHERE festa_id = p_festa_id
     AND pessoa_id = p_pessoa_id
     AND status IN ('fila', 'chamando', 'tocando')
     AND rodada >= v_rodada_min;

  v_rodada := v_rodada_min + v_cantadas_ou_fila;

  INSERT INTO public.karaoke_pedidos (
    festa_id, pessoa_id, apelido, dupla_pessoa_id, dupla_apelido,
    video_id, titulo, artista, thumbnail, rodada, status
  )
  VALUES (
    p_festa_id, p_pessoa_id, v_pessoa.apelido,
    CASE WHEN v_dupla.id IS NOT NULL THEN v_dupla.id ELSE NULL END,
    CASE WHEN v_dupla.id IS NOT NULL THEN v_dupla.apelido ELSE NULL END,
    trim(p_video_id), left(trim(p_titulo), 140), left(COALESCE(trim(p_artista), ''), 100),
    COALESCE(p_thumbnail, ''), v_rodada, 'fila'
  )
  RETURNING * INTO v_pedido;

  -- Se o palco estava livre, chama imediatamente esta música!
  IF v_festa.fase_palco = 'livre' AND v_festa.pedido_atual_id IS NULL THEN
    UPDATE public.karaoke_pedidos SET status = 'chamando' WHERE id = v_pedido.id
    RETURNING * INTO v_pedido;

    UPDATE public.karaoke_festas
       SET pedido_atual_id = v_pedido.id,
           fase_palco = 'chamando',
           chamada_ate = now() + interval '15 seconds',
           segurando = false,
           atualizada_em = now()
     WHERE id = p_festa_id;
  ELSE
    UPDATE public.karaoke_festas SET atualizada_em = now() WHERE id = p_festa_id;
  END IF;

  RETURN v_pedido;
END;
$$;

-- Avança o palco para a próxima música da fila (ou deixa livre)
CREATE OR REPLACE FUNCTION public.karaoke_avancar_palco(p_festa_id uuid)
RETURNS public.karaoke_festas
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_prox public.karaoke_pedidos;
  v_festa public.karaoke_festas;
BEGIN
  SELECT * INTO v_festa FROM public.karaoke_festas WHERE id = p_festa_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Festa nao encontrada';
  END IF;

  IF v_festa.estado <> 'ativa' THEN
    RETURN v_festa;
  END IF;

  SELECT * INTO v_prox
    FROM public.karaoke_pedidos
   WHERE festa_id = p_festa_id AND status = 'fila'
   ORDER BY rodada ASC, ordem ASC, criado_em ASC
   LIMIT 1
   FOR UPDATE;

  IF FOUND THEN
    UPDATE public.karaoke_pedidos SET status = 'chamando' WHERE id = v_prox.id;
    UPDATE public.karaoke_festas
       SET pedido_atual_id = v_prox.id,
           fase_palco = 'chamando',
           chamada_ate = now() + interval '15 seconds',
           segurando = false,
           atualizada_em = now()
     WHERE id = p_festa_id
     RETURNING * INTO v_festa;
  ELSE
    UPDATE public.karaoke_festas
       SET pedido_atual_id = NULL,
           fase_palco = 'livre',
           chamada_ate = NULL,
           segurando = false,
           atualizada_em = now()
     WHERE id = p_festa_id
     RETURNING * INTO v_festa;
  END IF;

  RETURN v_festa;
END;
$$;

-- Finaliza música atual (concluido / pulado / erro), grava nota & emojis e chama a próxima
CREATE OR REPLACE FUNCTION public.karaoke_finalizar_musica(
  p_festa_id uuid,
  p_pedido_id uuid,
  p_motivo text DEFAULT 'concluido',
  p_emojis jsonb DEFAULT NULL
)
RETURNS public.karaoke_festas
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_festa public.karaoke_festas;
  v_pedido public.karaoke_pedidos;
  v_c1 integer := 0;
  v_c2 integer := 0;
  v_c3 integer := 0;
  v_c4 integer := 0;
  v_c5 integer := 0;
  v_total integer := 0;
  v_nota numeric(4,1) := NULL;
  v_nota_obj jsonb := NULL;
  v_emojis jsonb;
BEGIN
  SELECT * INTO v_festa FROM public.karaoke_festas WHERE id = p_festa_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Festa nao encontrada';
  END IF;

  -- Idempotência: se este pedido não é mais o atual, apenas retorna
  IF v_festa.pedido_atual_id IS DISTINCT FROM p_pedido_id THEN
    RETURN v_festa;
  END IF;

  SELECT * INTO v_pedido FROM public.karaoke_pedidos WHERE id = p_pedido_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN public.karaoke_avancar_palco(p_festa_id);
  END IF;

  v_emojis := COALESCE(p_emojis, v_pedido.emojis_json, '{"🙈":0,"😂":0,"🙂":0,"👏":0,"❤️":0}'::jsonb);

  IF p_motivo = 'concluido' THEN
    v_c1 := GREATEST(0, COALESCE((v_emojis->>'🙈')::integer, 0));
    v_c2 := GREATEST(0, COALESCE((v_emojis->>'😂')::integer, 0));
    v_c3 := GREATEST(0, COALESCE((v_emojis->>'🙂')::integer, 0));
    v_c4 := GREATEST(0, COALESCE((v_emojis->>'👏')::integer, 0));
    v_c5 := GREATEST(0, COALESCE((v_emojis->>'❤️')::integer, 0));
    v_total := v_c1 + v_c2 + v_c3 + v_c4 + v_c5;

    IF v_total > 0 THEN
      -- Média ponderada (escala 6.0 a 10.0 -> exibida como 60 a 100 na TV)
      v_nota := ROUND(
        LEAST(10.0, GREATEST(6.0,
          (v_c1 * 6.2 + v_c2 * 7.5 + v_c3 * 8.4 + v_c4 * 9.4 + v_c5 * 10.0) / v_total
        )),
        1
      );
    ELSE
      v_nota := NULL;
    END IF;

    v_nota_obj := jsonb_build_object(
      'pedidoId', v_pedido.id,
      'apelido', v_pedido.apelido,
      'dupla', v_pedido.dupla_apelido,
      'titulo', v_pedido.titulo,
      'nota', v_nota,
      'emojis', jsonb_build_object('🙈', v_c1, '😂', v_c2, '🙂', v_c3, '👏', v_c4, '❤️', v_c5),
      'totalVotos', v_total,
      'reveladoEm', extract(epoch FROM now()) * 1000
    );

    UPDATE public.karaoke_pedidos
       SET status = 'concluido',
           nota = v_nota,
           emojis_json = jsonb_build_object('🙈', v_c1, '😂', v_c2, '🙂', v_c3, '👏', v_c4, '❤️', v_c5),
           concluido_em = now()
     WHERE id = p_pedido_id;

    UPDATE public.karaoke_festas
       SET ultima_nota_json = v_nota_obj,
           pedido_atual_id = NULL,
           fase_palco = 'livre',
           atualizada_em = now()
     WHERE id = p_festa_id;
  ELSE
    UPDATE public.karaoke_pedidos
       SET status = CASE WHEN p_motivo = 'erro' THEN 'erro' ELSE 'pulado' END,
           concluido_em = now()
     WHERE id = p_pedido_id;

    UPDATE public.karaoke_festas
       SET pedido_atual_id = NULL,
           fase_palco = 'livre',
           atualizada_em = now()
     WHERE id = p_festa_id;
  END IF;

  RETURN public.karaoke_avancar_palco(p_festa_id);
END;
$$;

-- Assumir ou trocar o comando da festa usando codigo_comando
CREATE OR REPLACE FUNCTION public.karaoke_assumir_comando(
  p_codigo_comando text,
  p_apelido text,
  p_nome_festa text DEFAULT NULL,
  p_avatar_url text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_festa public.karaoke_festas;
  v_pessoa public.karaoke_pessoas;
  v_apelido text := left(trim(p_apelido), 24);
  v_nome text := NULLIF(left(trim(COALESCE(p_nome_festa, '')), 40), '');
BEGIN
  IF v_apelido = '' THEN
    RAISE EXCEPTION 'Informe seu apelido';
  END IF;

  SELECT * INTO v_festa
    FROM public.karaoke_festas
   WHERE upper(codigo_comando) = upper(trim(p_codigo_comando))
     AND estado IN ('aguardando', 'ativa')
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'QR de comando expirado ou invalido';
  END IF;

  -- Remove flag de anfitrião anterior
  UPDATE public.karaoke_pessoas
     SET e_anfitriao = false
   WHERE festa_id = v_festa.id AND e_anfitriao = true;

  -- Reutiliza pessoa existente com mesmo apelido ou cria nova
  SELECT * INTO v_pessoa
    FROM public.karaoke_pessoas
   WHERE festa_id = v_festa.id AND lower(apelido) = lower(v_apelido) AND ativo = true
   LIMIT 1;

  IF FOUND THEN
    UPDATE public.karaoke_pessoas
       SET e_anfitriao = true,
           avatar_url = COALESCE(NULLIF(p_avatar_url, ''), avatar_url)
     WHERE id = v_pessoa.id
     RETURNING * INTO v_pessoa;
  ELSE
    INSERT INTO public.karaoke_pessoas (festa_id, apelido, avatar_url, e_anfitriao)
    VALUES (v_festa.id, v_apelido, NULLIF(p_avatar_url, ''), true)
    RETURNING * INTO v_pessoa;
  END IF;

  -- Rotaciona o código de comando e ativa a festa
  UPDATE public.karaoke_festas
     SET estado = 'ativa',
         nome = COALESCE(v_nome, nome),
         anfitriao_id = v_pessoa.id,
         anfitriao_apelido = v_pessoa.apelido,
         codigo_comando = public.karaoke_gerar_codigo(8),
         atualizada_em = now()
   WHERE id = v_festa.id
   RETURNING * INTO v_festa;

  RETURN jsonb_build_object(
    'festa', to_jsonb(v_festa),
    'pessoa', to_jsonb(v_pessoa)
  );
END;
$$;

-- Limpeza automática de festas antigas (> 24h)
CREATE OR REPLACE FUNCTION public.karaoke_limpar_antigas()
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_deleted integer;
BEGIN
  DELETE FROM public.karaoke_festas
   WHERE atualizada_em < now() - interval '24 hours';
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  DELETE FROM public.karaoke_cache_busca
   WHERE atualizado_em < now() - interval '14 days';

  RETURN v_deleted;
END;
$$;

-- ============================================================================
-- REALTIME (Publicação supabase_realtime)
-- ============================================================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
     WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'karaoke_festas'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.karaoke_festas;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
     WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'karaoke_pessoas'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.karaoke_pessoas;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
     WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'karaoke_pedidos'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.karaoke_pedidos;
  END IF;
END $$;

-- ============================================================================
-- STORAGE BUCKET ISOLADO PARA SELFIES (WebP leve)
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('karaoke-selfies', 'karaoke-selfies', true, 262144, ARRAY['image/webp', 'image/jpeg', 'image/png'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "karaoke_selfies_select" ON storage.objects;
CREATE POLICY "karaoke_selfies_select"
  ON storage.objects FOR SELECT TO anon, authenticated
  USING (bucket_id = 'karaoke-selfies');

DROP POLICY IF EXISTS "karaoke_selfies_insert" ON storage.objects;
CREATE POLICY "karaoke_selfies_insert"
  ON storage.objects FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id = 'karaoke-selfies');

DROP POLICY IF EXISTS "karaoke_selfies_update" ON storage.objects;
CREATE POLICY "karaoke_selfies_update"
  ON storage.objects FOR UPDATE TO anon, authenticated
  USING (bucket_id = 'karaoke-selfies')
  WITH CHECK (bucket_id = 'karaoke-selfies');
