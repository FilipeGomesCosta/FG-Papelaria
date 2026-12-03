-- FG Papelaria — esquema do banco de dados (MySQL 8+)
-- Uso: npm run db:setup  (ou execute este arquivo no MySQL Workbench)

CREATE DATABASE IF NOT EXISTS fg_papelaria
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;

USE fg_papelaria;

-- O acesso à área do lojista é um só (e-mail + hash da senha no .env); não há tabela de usuários.

-- Categorias da vitrine (filtros e select do painel)
CREATE TABLE IF NOT EXISTS categorias (
  id        INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nome      VARCHAR(80)  NOT NULL,
  slug      VARCHAR(80)  NOT NULL,
  rotulo    VARCHAR(40)  NULL COMMENT 'Rótulo curto para o botão de filtro',
  cor_fundo CHAR(7)      NOT NULL DEFAULT '#ECECE6',
  cor_texto CHAR(7)      NOT NULL DEFAULT '#2B2B2B',
  ordem     SMALLINT     NOT NULL DEFAULT 0,
  UNIQUE KEY uq_categorias_nome (nome),
  UNIQUE KEY uq_categorias_slug (slug)
) ENGINE=InnoDB;

-- Produtos exibidos na vitrine
CREATE TABLE IF NOT EXISTS produtos (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  categoria_id  INT UNSIGNED NOT NULL,
  nome          VARCHAR(160) NOT NULL,
  descricao     VARCHAR(600) NOT NULL DEFAULT '',
  foto          VARCHAR(255) NULL COMMENT 'Nome do arquivo em /uploads',
  criado_em     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  excluido_em   DATETIME     NULL COMMENT 'Exclusão lógica (permite "Desfazer")',
  KEY ix_produtos_categoria (categoria_id),
  KEY ix_produtos_excluido (excluido_em),
  CONSTRAINT fk_produtos_categoria FOREIGN KEY (categoria_id) REFERENCES categorias (id)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB;

-- Horário de funcionamento (0 = domingo ... 6 = sábado), em minutos desde 00:00
CREATE TABLE IF NOT EXISTS horarios (
  dia_semana TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  abre_min   SMALLINT UNSIGNED NULL COMMENT 'NULL = fechado',
  fecha_min  SMALLINT UNSIGNED NULL,
  CONSTRAINT ck_horarios_dia CHECK (dia_semana BETWEEN 0 AND 6),
  CONSTRAINT ck_horarios_faixa CHECK (
    (abre_min IS NULL AND fecha_min IS NULL) OR
    (abre_min IS NOT NULL AND fecha_min IS NOT NULL AND abre_min < fecha_min AND fecha_min <= 1440)
  )
) ENGINE=InnoDB;

-- Configurações gerais da loja (chave/valor)
CREATE TABLE IF NOT EXISTS configuracoes (
  chave VARCHAR(60)  NOT NULL PRIMARY KEY,
  valor VARCHAR(500) NOT NULL
) ENGINE=InnoDB;

-- ---------------------------------------------------------------
-- Dados iniciais (idempotentes)
-- ---------------------------------------------------------------
INSERT INTO categorias (nome, slug, rotulo, cor_fundo, cor_texto, ordem) VALUES
  ('Papelaria',              'papelaria',              NULL,                 '#FFF6A8', '#3D3500', 1),
  ('Informática',            'informatica',            NULL,                 '#161616', '#FFE500', 2),
  ('Brinquedos',             'brinquedos',             NULL,                 '#FDE3E3', '#8F0E12', 3),
  ('Material de expediente', 'material-de-expediente', 'Mat. de expediente', '#ECECE6', '#2B2B2B', 4),
  ('Descartáveis',           'descartaveis',           NULL,                 '#E8EEF6', '#22364F', 5)
ON DUPLICATE KEY UPDATE nome = VALUES(nome);

INSERT INTO horarios (dia_semana, abre_min, fecha_min) VALUES
  (0, NULL, NULL),
  (1, 420, 1075),
  (2, 420, 1075),
  (3, 420, 1025),
  (4, 420, 1075),
  (5, 420, 1075),
  (6, 480, 1075)
ON DUPLICATE KEY UPDATE dia_semana = dia_semana;

INSERT INTO configuracoes (chave, valor) VALUES
  ('whatsapp',          '5592981429039'),
  ('instagram',         'fgpapelariaa'),
  ('razao_social',      ''),
  ('cnpj',              ''),
  ('google_nota',       ''),
  ('google_avaliacoes', '')
ON DUPLICATE KEY UPDATE chave = chave;
