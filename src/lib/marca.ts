/**
 * Configuração central da identidade visual.
 *
 * Para actualizar o logótipo em toda a plataforma basta substituir o ficheiro
 * indicado em `logotipo` (e as versões PNG/ícones), mantendo os mesmos nomes.
 * Os componentes visuais usam `<Logotipo />` ou `MARCA`; nenhum define o seu
 * próprio caminho de imagem.
 *
 * LUGAFARMA é o produto. FS TRADING é a empresa proprietária — são identidades
 * distintas e não devem ser misturadas.
 */
export const MARCA = {
  produto: {
    nome: "LUGAFARMA",
    slogan: "Saúde Sempre ao Seu Alcance",
    /** Logótipo oficial (fundo transparente, cores originais). */
    logotipo: "/marca/lugafarma-logo.webp",
    /** Cópia PNG do mesmo ficheiro, para impressão e documentos. */
    logotipoPng: "/marca/lugafarma-logo.png",
    /** Ficheiro original fornecido pelo proprietário, preservado sem edições. */
    original: "/marca/lugafarma-logo-original.webp",
    /** Proporção oficial (largura / altura). */
    proporcao: 412 / 208,
    descricao:
      "ERP farmacêutico para gestão de stock, validades, vendas, facturação e operação farmacêutica em Angola.",
  },
  empresa: {
    nome: "FS TRADING",
    assinatura: "Soluções Inteligentes",
    site: "https://fstrading.freebuff.page/",
    descricao: "Empresa proprietária e responsável pela plataforma LUGAFARMA.",
  },
  contacto: {
    /** Endereço público de contacto da LUGAFARMA (não é a conta administrativa). */
    email: "lugafarma@gmail.com",
  },
} as const;

export const CORES_MARCA = {
  verde: "#0B3D0B",
  verdeLima: "#55DF1E",
  preto: "#0A0A0A",
  branco: "#FFFFFF",
} as const;
