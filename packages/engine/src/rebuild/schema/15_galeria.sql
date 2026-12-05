-- A Galeria em ordem de título (#554): a chave da busca (search_key, sem
-- acento nem caixa), que a etapa 22_chaves_de_titulo preenche depois de
-- carregar os filmes, com o id para desempatar.
ALTER TABLE filmes ADD COLUMN chave_titulo TEXT;
CREATE INDEX filmes_por_titulo ON filmes(chave_titulo, id);
