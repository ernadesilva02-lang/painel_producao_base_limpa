import { EXTRUSORA_PERFIS } from "./opTechnicalSheetService";
import { getActiveTenantBranding, formatTenantHeaderIdentity } from "./tenantService";

export interface ErpRuleResolution {
  id: string;
  pergunta: string;
  decisaoOficial: string;
  regraTecnica: string;
  tratamentoExcecao: string;
}

export interface OpLifecycleStep {
  status: string;
  codigo: string;
  atorAutorizado: string;
  transicaoDe: string;
  efeitoEstoqueMp: string;
  efeitoWipAcabado: string;
  observacao: string;
}

export interface ScreenMapEntry {
  tela: string;
  modulo: string;
  perfis: string;
  objetivo: string;
  elementosChave: string[];
}

export interface ConfigParamRow {
  nivel: "Empresa / Tenant" | "Estabelecimento / Setor" | "Produto / OP";
  parametro: string;
  exemploValor: string;
  impacto: string;
}

export interface IntegrationContractRow {
  direcao: "ERP → MES (Leitura)" | "MES → ERP (Gravação)";
  dominio: string;
  eventoOuEndpoint: string;
  camposChave: string;
  momentoDisparo: string;
}

export interface LessonLearnedEntry {
  titulo: string;
  problemaOriginal: string;
  solucaoImplementada: string;
  recomendacaoErp: string;
}

export const FORPACK_FIVE_RULES: ErpRuleResolution[] = [
  {
    id: "estoque-suficiente",
    pergunta: "O que conta como estoque suficiente?",
    decisaoOficial: "Saldo Livre (Estoque Físico Atual - Reservas Ativas)",
    regraTecnica:
      "SaldoLivre = COALESCE(insumos.estoque_atual, 0) - COALESCE(SUM(estoque_reservas.qtd_reservada_kg WHERE status = 'ATIVA'), 0). O estoque mínimo (segurança) atua como gatilho de alerta de reposição/MRP, sem subtrair do saldo operacional já em galpão.",
    tratamentoExcecao:
      "Se SaldoLivre < NecessidadeBrutaOP, o MRP aponta déficit líquido para compra considerando lead_time_dias e lote_minimo_compra, mantendo a leitura transparente para o PCP.",
  },
  {
    id: "expiracao-reserva",
    pergunta: "Quando uma reserva expira?",
    decisaoOficial: "Validade vinculada ao ciclo completo da OP até o encerramento",
    regraTecnica:
      "A reserva é criada no status ATIVA ao emitir/liberar a OP (EMITIDA) e não possui expiração por tempo arbitrário enquanto a OP estiver viva. Ela passa para CONSUMIDA no fechamento técnico (ou baixa automática de produção) ou para ESTORNADA/CANCELADA se a OP for cancelada.",
    tratamentoExcecao:
      "Na reabertura de OP encerrada (REABERTURA), o estorno de fechamento permite recompor saldo ou recalcular reservas manualmente pelo PCP/Admin.",
  },
  {
    id: "sobra-producao",
    pergunta: "O que fazer com a sobra de produção?",
    decisaoOficial: "Sobra pronta entra no Estoque Acabado; sobra semi-acabada retorna ao WIP rastreado",
    regraTecnica:
      "Excedente de pedido pronto para venda/entrega (overrun de corte ou rebobinadeira) gera lote no estoque_acabados com origem FECHAMENTO_OP ou PALETE_FINAL, status DISPONIVEL (sem amarrar a cliente se for saldo excedente livre). Pontas de bobina aproveitáveis de máquina intermediária geram lote BOB-SOBRA-{OP}-{HASH} em estoque_semiacabados.",
    tratamentoExcecao:
      "Perdas irrecuperáveis (refile, acerto, defeito) são segregadas em aparas_kg, não entram como produto acabado e recebem crédito de recuperação de resina (45% sobre custo MP) no motor de custos.",
  },
  {
    id: "numeracao-op-mae-filha",
    pergunta: "Como funciona a numeração de OP mãe e filhas?",
    decisaoOficial: "Numeração baseada na OP mãe acrescida de sufixo rastreável",
    regraTecnica:
      "A OP raiz recebe número sequencial único (ex.: 9847). Subdivisões, reprocessos ou ordens desmembradas mantêm fk op_pai_id apontando para a OP mãe e recebem sufixo estruturado (ex.: 9847-F1, 9847-R1). Lotes WIP e paletes herdam o prefixo da OP: BOB-9847-01, PAL-9847-01 e PA-9847-PAL01.",
    tratamentoExcecao:
      "Na divisão 1:N (1 bobina mãe → N bobinas filhas na Rebobinadeira/Corte) e na junção N:1 (Laminação: Bob. Impresso + Bob. Capa), cada lote registra o vínculo com a(s) bobina(s) de origem para rastreabilidade completa.",
  },
  {
    id: "recurso-critico-bloqueio",
    pergunta: "Recurso crítico bloqueia a OP ou só gera alerta?",
    decisaoOficial: "Gera alerta visual claro para o PCP sem bloquear a emissão/liberação",
    regraTecnica:
      "Falta de saldo livre de matéria-prima, clichê ainda não recebido (dataChegadaCliche pendente) ou fila saturada na máquina exibem destaque visual imediato na Ficha Técnica e na Programação PCP, porém não impedem o PCP de emitir ou liberar a OP.",
    tratamentoExcecao:
      "Permite trabalhar quando a NF de compra acabou de chegar na portaria antes do lançamento fiscal ou quando há resina equivalente aprovada pela engenharia.",
  },
];

export const OP_LIFECYCLE_STEPS: OpLifecycleStep[] = [
  {
    status: "Rascunho / Aguardando Programação",
    codigo: "RASCUNHO / AGUARDANDO PROGRAMAÇÃO",
    atorAutorizado: "ADMIN · PCP",
    transicaoDe: "Abertura do Pedido",
    efeitoEstoqueMp: "Sem impacto físico nem reserva travada; executa apenas simulação de explosão MRP.",
    efeitoWipAcabado: "Nenhum lote gerado.",
    observacao: "Define categoria do produto, rota de setores automática e dimensões de pedido.",
  },
  {
    status: "Emitida / Liberada para Fábrica",
    codigo: "EMITIDA + PROGRAMADA",
    atorAutorizado: "ADMIN · PCP",
    transicaoDe: "Rascunho / Aguardando Programação",
    efeitoEstoqueMp: "Gera registros ATIVA em estoque_reservas pela explosão da formulação (abate Saldo Livre sem mexer no físico). Gera alerta se recurso crítico faltar.",
    efeitoWipAcabado: "Libera fila da máquina escolhida e habilita impressão de ficha com QR Code.",
    observacao: "Salva snapshot de revisão (Rev. A, Rev. B...) bloqueando edição livre após emissão.",
  },
  {
    status: "Em Produção (Apontamento & Palete)",
    codigo: "EM PRODUÇÃO",
    atorAutorizado: "SETOR · PCP · ADMIN",
    transicaoDe: "Programada",
    efeitoEstoqueMp: "Reservas permanecem ATIVAS; insumos continuam reservados até o consumo real.",
    efeitoWipAcabado: "Cada palete fechado em etapa intermediária cria bobinas DISPONIVEL em estoque_semiacabados. Setores seguintes consomem bobina mãe via RPC atômica FOR UPDATE. Paletes do setor final dão entrada automática em estoque_acabados.",
    observacao: "Operador enxerga kg por batida na Extrusão; percentuais da fórmula ficam ocultos (hidePct).",
  },
  {
    status: "Aguardando Laudo / Conferência",
    codigo: "AGUARDANDO_LIBERACAO",
    atorAutorizado: "PCP · EXPEDICAO · ADMIN",
    transicaoDe: "Fechamento de Palete / OP",
    efeitoEstoqueMp: "Sem alteração adicional.",
    efeitoWipAcabado: "Lotes em estoque_acabados com status_qualidade = PENDENTE ou REPROVADO ficam retidos para expedição até liberação do laudo.",
    observacao: "Valida espessura, largura, tratamento corona (dinas), solda e aparência.",
  },
  {
    status: "Finalizado (Fechamento Técnico)",
    codigo: "FINALIZADO",
    atorAutorizado: "ADMIN · PCP",
    transicaoDe: "Em Produção",
    efeitoEstoqueMp: "Converte reservas da OP para CONSUMIDA e realiza baixa proporcional/múltipla no físico de insumos + grava movimento CONSUMO_OP.",
    efeitoWipAcabado: "Arquiva saldo WIP residual, cria lote BOB-SOBRA se houver sobra reutilizável e registra excedente pronto em estoque_acabados (origem FECHAMENTO_OP).",
    observacao: "Calcula balanço de massa: Peso Inicial vs. Peso Final, Perda Real %, Perda Declarada % e Divergência.",
  },
  {
    status: "Cancelada ou Reaberta",
    codigo: "CANCELADA / REABERTURA",
    atorAutorizado: "ADMIN (Cancelamento/Reabertura) · PCP (Reabertura)",
    transicaoDe: "Qualquer status ativo ou Finalizado",
    efeitoEstoqueMp: "Cancelamento: muda reservas ATIVA para CANCELADA liberando Saldo Livre instantaneamente. Reabertura: preserva histórico em status_event e exige conferência se já houve baixa física.",
    efeitoWipAcabado: "Lotes acabados não expedidos ligados à OP cancelada podem ser bloqueados/estornados; lotes já faturados preservam auditoria.",
    observacao: "Toda ação grava trilha imutável (usuario, data_hora, motivo).",
  },
];

export const SCREEN_MAP_ENTRIES: ScreenMapEntry[] = [
  {
    tela: "Visão Geral",
    modulo: "Diretoria & PCP",
    perfis: "ADMIN · PCP",
    objetivo: "Acompanhamento consolidado mensal de volume produzido (kg), perdas (%) e comparativo por setor.",
    elementosChave: ["Seletor mensal", "KPIs por setor", "Gráfico comparativo de produção x aparas"],
  },
  {
    tela: "Central de Prazos",
    modulo: "Planejamento",
    perfis: "ADMIN · PCP",
    objetivo: "Priorização imediata de OPs atrasadas, vencendo em 48h ou paradas sem apontamento.",
    elementosChave: ["Regra automática por Liso / Impresso Repetição / Impresso Novo", "Check de chegada de clichê", "Abertura rápida da OP"],
  },
  {
    tela: "Lançamentos & Balança",
    modulo: "Chão de Fábrica (MES)",
    perfis: "SETOR · PCP · ADMIN",
    objetivo: "Operação diária na máquina: seleção da OP ativa, montagem de palete/romaneio item a item, consumo de bobina mãe WIP, aparas e impressão Zebra.",
    elementosChave: ["Cards por máquina do setor travado", "Pesagem bruto - tara = líquido", "Impressão ZPL/HTML QR Code", "Sem seletor de empresa para usuário SETOR"],
  },
  {
    tela: "Programação PCP",
    modulo: "Sequenciamento",
    perfis: "ADMIN · PCP",
    objetivo: "Mover pedidos da fila Aguardando para máquinas específicas, definir ordem de fila e reprogramar gargalos.",
    elementosChave: ["Filtro por setor/máquina/categoria", "Reordenação de fila", "Status visual de apontamento"],
  },
  {
    tela: "Pedidos / OP + Ficha Técnica",
    modulo: "Engenharia & Ordem",
    perfis: "ADMIN · PCP · EXPEDICAO (leitura)",
    objetivo: "Cadastro da OP, seleção da rota de setores, edição da formulação coex/mono com Geral %, desenhos CAD técnicos e emissão oficial.",
    elementosChave: ["Formulação Camada A/B/C com Global % e Geral %", "Desenho CAD SVG automático por setor", "Impressão A4 da Ficha com QR Code", "Fechamento Técnico & Laudo"],
  },
  {
    tela: "Estoque Acabado",
    modulo: "Armazém & Expedição",
    perfis: "ADMIN · PCP · EXPEDICAO",
    objetivo: "Controle de lotes acabados por palete/OP, endereçamento, reserva para cliente, aprovação de qualidade e expedição parcial/total com NF-e.",
    elementosChave: ["Saldo por peso (kg), volumes e unidades", "Modal de Baixa/Expedição NF-e", "Histórico auditável de movimentações", "Etiqueta de palete acabado"],
  },
  {
    tela: "Custos & Insumos",
    modulo: "Compras & Controladoria",
    perfis: "ADMIN",
    objetivo: "Controle de estoque de matérias-primas (estoque atual, mínimo, custo médio), taxas hora-máquina/homem por setor e margem real por OP.",
    elementosChave: ["Saldo de resinas/tintas/adesivos", "Lucro bruto e margem % por OP", "Crédito de apara recuperada (45%)"],
  },
  {
    tela: "Cadastros",
    modulo: "Base Operacional",
    perfis: "ADMIN · PCP",
    objetivo: "Gestão de operadores, clientes, produtos, materiais, máquinas e controle de acessos por papel/setor.",
    elementosChave: ["Perfis ADMIN / PCP / EXPEDICAO / SETOR", "Vínculo estrito de e-mail por fábrica", "Ativação/bloqueio imediato"],
  },
  {
    tela: "SaaS & White-Label + Especificação ERP",
    modulo: "Plataforma & Arquitetura",
    perfis: "ADMIN",
    objetivo: "Branding por fábrica, provisionamento multi-tenant com RLS, sandbox de demonstração e geração desta especificação completa para ERP.",
    elementosChave: ["Isolamento RLS via tenant_id", "Sandbox de teste", "Exportação DDL .SQL, Manual .MD e PDF A4"],
  },
];

export const CONFIG_PARAMS_MATRIX: ConfigParamRow[] = [
  {
    nivel: "Empresa / Tenant",
    parametro: "Identidade White-Label & Marca na Etiqueta",
    exemploValor: "nome_fantasia, slug, cor_primaria, marca_etiqueta (ex: FORPACK)",
    impacto: "Personaliza cabeçalho, PDFs, etiquetas Zebra ZPL e slug de contas operacionais.",
  },
  {
    nivel: "Empresa / Tenant",
    parametro: "Plano, Limite de Máquinas e Status da Assinatura",
    exemploValor: "ESSENCIAL (5 máq) · PROFISSIONAL (15 máq) · INDUSTRIAL (60 máq)",
    impacto: "Controla acesso via RLS (ATIVO/TRIAL liberado; INADIMPLENTE/SUSPENSO bloqueado no banco).",
  },
  {
    nivel: "Empresa / Tenant",
    parametro: "Política de Reserva, Estoque Livre e Bloqueio",
    exemploValor: "SaldoLivre = Físico - Reservas · Alerta sem bloquear emissão",
    impacto: "Rege validação de emissão da OP e geração de necessidade de compras no MRP.",
  },
  {
    nivel: "Estabelecimento / Setor",
    parametro: "Perfis de Extrusora (Mono / Coex 2 ou 3 Camadas)",
    exemploValor: `${EXTRUSORA_PERFIS.EF1.rotuloCurto} · ${EXTRUSORA_PERFIS.EF2.rotuloCurto} · ${EXTRUSORA_PERFIS.EF3.rotuloCurto}`,
    impacto: "Define proporção padrão das camadas (A/B/C), peso da batida e cálculo de Geral %.",
  },
  {
    nivel: "Estabelecimento / Setor",
    parametro: "Taxas de Custo e Perda Tolerada por Setor",
    exemploValor: "custo_hora_maquina, custo_hora_homem, perda_padrao_tolerada_pct",
    impacto: "Alimenta o motor financeiro por OP e sinaliza desvios de eficiência no fechamento técnico.",
  },
  {
    nivel: "Estabelecimento / Setor",
    parametro: "Configuração Térmica Zebra (Tamanho & Pistas)",
    exemploValor: "100x30 (2 colunas) · 100x50 · QR Code ISO 18004 / Code128",
    impacto: "Ajusta saída HTML/PRN/ZPL conforme rolo e impressora instalada na balança do setor.",
  },
  {
    nivel: "Produto / OP",
    parametro: "Categoria & Rota Automática de Setores",
    exemploValor: "SACO_LAMINADO → EXTRUSÃO → IMPRESSÃO → LAMINAÇÃO → CORTE",
    impacto: "Define quais blocos CAD aparecem na ficha, ordem de consumo WIP e qual setor gera Produto Acabado.",
  },
  {
    nivel: "Produto / OP",
    parametro: "Parâmetros MRP do Insumo",
    exemploValor: "estoque_minimo (kg), lead_time_dias, lote_minimo_compra, custo_unitario_medio",
    impacto: "Determina quando disparar requisição de compra e em qual múltiplo de lote comprar.",
  },
  {
    nivel: "Produto / OP",
    parametro: "Regra de Prazo & Parâmetros Dimensionais CAD",
    exemploValor: "LISO / IMPRESSO_REPETICAO / IMPRESSO_NOVO · espessuraMicras, larguraMm, passoMm",
    impacto: "Calcula SLA na Central de Prazos e gera automaticamente metragem de bobina e desenho técnico.",
  },
];

export const INTEGRATION_CONTRACTS: IntegrationContractRow[] = [
  {
    direcao: "ERP → MES (Leitura)",
    dominio: "Clientes & Pedidos de Venda",
    eventoOuEndpoint: "GET /api/erp/pedidos-abertos ou Webhook order.approved",
    camposChave: "numeroPedido, clienteCnpj, clienteNome, codigoProduto, descricaoItem, quantidadeKg, dataEntrega, precoVendaKg",
    momentoDisparo: "Aprovação comercial do pedido no ERP para criação automática da OP em RASCUNHO.",
  },
  {
    direcao: "ERP → MES (Leitura)",
    dominio: "Matérias-Primas & Saldo Inicial / Compras",
    eventoOuEndpoint: "POST /api/mes/insumos/entrada-nf ou Sync periódico",
    camposChave: "codigoInsumo, nome, categoria, unidade, quantidadeEntrada, custoUnitarioMedio, leadTimeDias, loteMinimoCompra, numeroNfEntrada",
    momentoDisparo: "Recebimento de NF-e de compra no almoxarifado do ERP (atualiza estoque_atual e custo médio).",
  },
  {
    direcao: "MES → ERP (Gravação)",
    dominio: "Reservas & Baixa de Matéria-Prima",
    eventoOuEndpoint: "Webhook op.released / op.closed (ou tabela estoque_movimentacoes)",
    camposChave: "opId, numeroOp, statusReserva (ATIVA/CONSUMIDA/CANCELADA), itens[{insumoCodigo, qtdReservadaKg, qtdBaixadaKg, custoUnitario}]",
    momentoDisparo: "Reserva na emissão da OP (EMITIDA); baixa física definitiva no Fechamento Técnico (FINALIZADO).",
  },
  {
    direcao: "MES → ERP (Gravação)",
    dominio: "Entrada de Produto Acabado por Lote",
    eventoOuEndpoint: "Webhook finished_goods.lot_created",
    camposChave: "codigoLote, numeroOp, numeroPedido, paleteId, pesoLiquidoKg, volumes, unidades, numeroLaudo, statusQualidade, localizacao",
    momentoDisparo: "Fechamento de palete no último setor da rota ou lançamento de sobra/fechamento de OP.",
  },
  {
    direcao: "MES → ERP (Gravação)",
    dominio: "Expedição & Baixa Faturada (NF-e)",
    eventoOuEndpoint: "Webhook finished_goods.shipped_nf",
    camposChave: "loteAcabadoId, codigoLote, numeroNf, clienteDestino, transportadora, pesoExpedidoKg, volumesMovimentados, baixaTotal",
    momentoDisparo: "Registro de saída parcial ou total na aba Estoque Acabado para sincronizar faturamento/kardex.",
  },
  {
    direcao: "MES → ERP (Gravação)",
    dominio: "Apontamento de Horas, Custos & Aparas",
    eventoOuEndpoint: "Webhook op.cost_closed",
    camposChave: "opId, horasMaquinaPorSetor, custoMpTotal, custoOperacionalTotal, aparasRefileKg, aparasAcertoKg, aparasDefeitoKg, creditoApara45Pct",
    momentoDisparo: "Apontamento de turno e consolidação no Fechamento Técnico para custeio contábil no ERP.",
  },
];

export const LESSONS_LEARNED: LessonLearnedEntry[] = [
  {
    titulo: "1. Migração de JSON Único (app_storage) para Modelo Relacional + RLS",
    problemaOriginal:
      "Inicialmente os dados ficavam em pares chave-valor JSON. Isso dificultava consultas de estoque por OP, travas transacionais e auditoria de custos no ERP.",
    solucaoImplementada:
      "Migração não-destrutiva para tabelas relacionais (pedidos_op, apontamentos_producao, insumos, estoque_semiacabados, estoque_acabados, estoque_movimentacoes) com tenant_id composto e RLS estrito.",
    recomendacaoErp:
      "Já nascer 100% normalizado no banco do ERP com chaves estrangeiras explícitas para OP, Ficha Técnica, Reserva e Lote.",
  },
  {
    titulo: "2. Condição de Corrida na Baixa de Bobina WIP entre Balanças",
    problemaOriginal:
      "Duas máquinas ou operadores selecionando a mesma bobina mãe simultaneamente podiam gerar saldo negativo ou duplicar o consumo.",
    solucaoImplementada:
      "Criação da RPC atômica consumir_bobina_wip_atomico com SELECT ... FOR UPDATE, travando a linha do lote até concluir a dedução de saldo e gravar o movimento.",
    recomendacaoErp:
      "Qualquer consumo de lote ou expedição parcial/total no ERP deve usar lock pessimista (FOR UPDATE) ou controle de versão otimista.",
  },
  {
    titulo: "3. Proteção Intelectual da Fórmula no Chão de Fábrica (hidePct)",
    problemaOriginal:
      "Mostrar a porcentagem exata das resinas e aditivos na tela do operador expunha segredo industrial sem ajudar na operação da balança.",
    solucaoImplementada:
      "Perfis de setor (SETOR) veem apenas 'Qtd p/ Batida (kg)' com percentuais ocultos; PCP e Admin veem 'Na Camada (%)', 'Global (%)' e 'Geral %' consolidado da mistura (removendo peso em kg da tabela de formulação na tela de engenharia).",
    recomendacaoErp:
      "Parametrizar permissão de exibição de fórmula por perfil: chão de fábrica recebe receita em kg/batida; engenharia/PCP vê composição percentual e Geral %.",
  },
  {
    titulo: "4. Isolamento Estrito de Empresa/Setor para Usuário Operacional",
    problemaOriginal:
      "Operadores viam seletor de empresa/setor no cabeçalho, causando confusão visual e risco de tentar trocar para outra planta/setor.",
    solucaoImplementada:
      "Usuários não-fundadores têm tenant único travado no login e usuários SETOR ficam fixados exclusivamente no seu setor permitido.",
    recomendacaoErp:
      "Nunca exibir troca de filial/empresa no cabeçalho de terminais de fábrica (chão de fábrica entra direto na fila da própria unidade).",
  },
  {
    titulo: "5. Adequação das Fichas Impressas à Realidade de Cada Máquina",
    problemaOriginal:
      "Tabela genérica de conferência de turno não atendia particularidades reais: na Laminação faltavam Bobina Capa, Adesivo e Catalisador; na Rebobinadeira faltava Refile (kg).",
    solucaoImplementada:
      "Customização das colunas de conferência e cálculo de mistura por setor conforme feedback direto dos supervisores de fábrica.",
    recomendacaoErp:
      "Evitar formulário único genérico de apontamento: cada tipo de processo (Extrusão, Impressão, Laminação, Rebobinadeira, Corte) tem campos específicos de perda e insumo.",
  },
];

export const ARCHITECTURE_PROMPTS_GUIDE = `# PROJECT_RULES.md — Guia de Arquitetura & Decisões para Implementação no ERP

## 1. Princípios Inegociáveis de Domínio (Embalagens Flexíveis)
- Toda tabela operacional deve possuir \`tenant_id\` (ou \`empresa_id\` + \`estabelecimento_id\`) com índice composto e isolamento obrigatório em consultas e políticas de segurança.
- Nunca misturar estoque de **Matéria-Prima (Insumos)**, **Semi-Acabado (WIP entre setores)** e **Produto Acabado (Lotes/Paletes prontos)**. Cada estágio possui tabela própria e movimentos auditáveis em \`estoque_movimentacoes\`.
- Operações concorrentes de consumo de lote ou baixa de expedição devem executar em transação atômica com lock de linha (\`SELECT ... FOR UPDATE\`) e gravação simultânea do log de movimentação.

## 2. Regras de Formulação Coex/Mono & Cálculo MRP
- Extrusoras possuem perfis de camadas configuráveis (Monocamada 100%, Coex 2 Camadas AB, Coex 3 Camadas ABC).
- Cada item da formulação pertence a uma camada e possui \`percentual_na_camada\` (soma por camada = 100%).
- \`percentual_global_item = (proporcao_camada_pct * percentual_na_camada) / 100\`.
- \`geral_pct_insumo = SUM(percentual_global_item)\` agrupado por insumo somando todas as camadas da OP.
- **Suficiência de Estoque**: \`Saldo Livre = estoque_atual - SUM(reservas ATIVAS)\`.
- **Alertas vs. Bloqueios**: Falta de recurso crítico (MP sem saldo livre, clichê pendente, gargalo de máquina) gera alerta visual ao PCP, **nunca bloqueia** a emissão ou liberação da OP.
- **Reservas**: Criadas como \`ATIVA\` ao emitir a OP; expiram exclusivamente quando a OP é \`FINALIZADA\` (passando a \`CONSUMIDA\`) ou \`CANCELADA\` (passando a \`ESTORNADA\`).

## 3. Rastreabilidade de Lotes (Mãe → Filhas / Junção / Sobras)
- **Numeração derivada**: OPs filhas/reprocessos vinculam \`op_pai_id\` e recebem sufixo (\`{OP}-F1\`). Bobinas WIP usam \`BOB-{OP}-{SEQ}\`; paletes \`PAL-{OP}-{SEQ}\`; lotes acabados \`PA-{OP}-{PALETE}\`; sobras reaproveitáveis \`BOB-SOBRA-{OP}-{HASH}\`.
- **Divisão 1:N** (Rebobinadeira / Corte): operador informa uma ou mais bobinas mãe consumidas (baixa parcial ou total) e gera N bobinas/volumes filhos com cálculo automático de rendimento \`(peso_produzido / peso_entrada_wip) * 100\`.
- **Junção N:1** (Laminação): registra consumo conjunto de \`Bob. Impresso + Bob. Capa + Adesivo + Catalisador\`.
- **Sobra de produção**: Excedente pronto de pedido entra diretamente em \`estoque_acabados\`.

## 4. Segurança & UX por Perfil (Shop-Floor First)
- **SETOR (Operador)**: vê apenas seu setor travado; tabela de Extrusão exibe **apenas \`Qtd p/ Batida (kg)\`** ocultando todas as porcentagens de fórmula (\`hidePct = true\`).
- **PCP / ADMIN**: vê \`Na Camada (%)\`, \`Global (%)\` e \`Geral %\` consolidado da mistura; controla emissão, revisões e fechamento técnico.
- **EXPEDICAO**: acessa Estoque Acabado, Pedidos/OP (leitura) e Relatórios para reserva por cliente e baixas parciais/totais com NF-e.

## 5. Prompt Base para Geração de Novos Módulos no ERP
> "Implemente o módulo seguindo estritamente o modelo multi-empresa (\`empresa_id\`/\`tenant_id\`), mantendo transações atômicas \`FOR UPDATE\` na movimentação de lotes, separação entre Saldo Físico, Reserva Ativa e Saldo Livre, e segregação de interface entre Engenharia/PCP (percentuais globais e MRP) e Chão de Fábrica (quantidades em kg, leitura por QR Code/Code128 e aparas segmentadas por refile, acerto e defeito)."
`;

export function buildErpHandoverDdlSql(brandNome?: string): string {
  const nome = (brandNome || getActiveTenantBranding().nomeFantasia || "PLANTA INDUSTRIAL").toUpperCase();
  return `-- ============================================================================
-- PACOTE DE ESPECIFICAÇÃO ERP — MODELO RELACIONAL COMPLETO (POSTGRESQL / ANSI)
-- Referência Funcional: ${nome} · Sistema MES/PCP Embalagens Flexíveis
-- Contém: Multi-Empresa, Máquinas, Insumos (MRP), Fichas Técnicas Multicamada,
--         Ordens de Produção (Mãe/Filha), Reservas, Apontamentos, WIP (Mãe→Filhas),
--         Laudos, Estoque Acabado, Movimentações e Custos por Setor.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. EMPRESAS / ESTABELECIMENTOS & CONTROLE DE ACESSO
CREATE TABLE IF NOT EXISTS public.tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  nome_fantasia TEXT NOT NULL,
  razao_social TEXT,
  cnpj TEXT,
  endereco TEXT,
  cidade_uf TEXT,
  cor_primaria TEXT NOT NULL DEFAULT '#1d68f2',
  marca_etiqueta TEXT NOT NULL DEFAULT 'PLANTA',
  plano_id TEXT NOT NULL DEFAULT 'PROFISSIONAL',
  status_assinatura TEXT NOT NULL DEFAULT 'ATIVO'
    CHECK (status_assinatura IN ('ATIVO', 'TRIAL', 'INADIMPLENTE', 'SUSPENSO')),
  max_maquinas INTEGER NOT NULL DEFAULT 15,
  max_usuarios INTEGER NOT NULL DEFAULT 30,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.tenant_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id UUID,
  email TEXT NOT NULL,
  nome TEXT,
  role TEXT NOT NULL CHECK (role IN ('ADMIN', 'PCP', 'EXPEDICAO', 'SETOR')),
  setor_permitido TEXT CHECK (setor_permitido IN ('EXTRUSÃO', 'LAMINAÇÃO', 'IMPRESSÃO', 'REBOBINADEIRA', 'CORTE')),
  ativo BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, email)
);

-- 2. MÁQUINAS & CONFIGURAÇÃO DE CUSTOS / PERDA TOLERADA POR SETOR
CREATE TABLE IF NOT EXISTS public.maquinas (
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  nome TEXT NOT NULL,
  setor TEXT NOT NULL CHECK (setor IN ('EXTRUSÃO', 'LAMINAÇÃO', 'IMPRESSÃO', 'REBOBINADEIRA', 'CORTE')),
  perfil_extrusora TEXT CHECK (perfil_extrusora IN ('EF1', 'EF2', 'EF3')),
  ativa BOOLEAN NOT NULL DEFAULT TRUE,
  custo_hora_padrao NUMERIC(10,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS public.custos_setor_config (
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  setor TEXT NOT NULL CHECK (setor IN ('EXTRUSÃO', 'LAMINAÇÃO', 'IMPRESSÃO', 'REBOBINADEIRA', 'CORTE')),
  custo_hora_maquina NUMERIC(10,2) NOT NULL DEFAULT 0,
  custo_hora_homem NUMERIC(10,2) NOT NULL DEFAULT 0,
  perda_padrao_tolerada_pct NUMERIC(5,2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, setor)
);

-- 3. MATÉRIAS-PRIMAS / INSUMOS (COM PARÂMETROS MRP & SALDO RESERVADO)
CREATE TABLE IF NOT EXISTS public.insumos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  codigo TEXT NOT NULL,
  nome TEXT NOT NULL,
  categoria TEXT NOT NULL CHECK (categoria IN ('RESINA', 'MASTERBATCH', 'TINTA', 'SOLVENTE', 'ADESIVO', 'EMBALAGEM', 'OUTRO')),
  unidade_medida TEXT NOT NULL DEFAULT 'KG' CHECK (unidade_medida IN ('KG', 'L', 'UN', 'M')),
  estoque_atual NUMERIC(12,3) NOT NULL DEFAULT 0,
  estoque_reservado NUMERIC(12,3) NOT NULL DEFAULT 0,
  estoque_minimo NUMERIC(12,3) NOT NULL DEFAULT 0,         -- Estoque de Segurança MRP
  lead_time_dias INTEGER NOT NULL DEFAULT 7,               -- Prazo de entrega do fornecedor
  lote_minimo_compra NUMERIC(12,2) NOT NULL DEFAULT 25,    -- Múltiplo / lote mínimo (ex: 25kg saco ou 1000kg)
  custo_unitario_medio NUMERIC(12,4) NOT NULL DEFAULT 0,
  ativo BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, codigo)
);

-- 4. FICHAS TÉCNICAS MULTICAMADA (BOM / ESTRUTURA DO PRODUTO)
CREATE TABLE IF NOT EXISTS public.fichas_tecnicas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  codigo_produto TEXT NOT NULL,
  nome_padrao TEXT NOT NULL,
  categoria_produto TEXT NOT NULL CHECK (categoria_produto IN (
    'SACO_LISO', 'SACO_IMPRESSO', 'SACO_LAMINADO',
    'FILME_LISO', 'FILME_IMPRESSO', 'FILME_LAMINADO', 'NAO_CLASSIFICADO'
  )),
  setores_rota TEXT[] NOT NULL DEFAULT ARRAY['EXTRUSÃO', 'CORTE'],
  perfil_extrusora TEXT DEFAULT 'EF2' CHECK (perfil_extrusora IN ('EF1', 'EF2', 'EF3')),
  peso_batida_kg NUMERIC(10,2) NOT NULL DEFAULT 100,
  perda_estimada_pct NUMERIC(5,2) NOT NULL DEFAULT 5.0,
  velocidade_media_kgh NUMERIC(10,2) NOT NULL DEFAULT 65,
  parametros_dimensionais JSONB NOT NULL DEFAULT '{}'::jsonb, -- larguraBalaoMm, espessuraMicras, larguraFinalMm, passoMm, medidasSaco
  observacoes TEXT,
  ativa BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, codigo_produto)
);

CREATE TABLE IF NOT EXISTS public.ficha_tecnica_camadas_itens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  ficha_tecnica_id UUID NOT NULL REFERENCES public.fichas_tecnicas(id) ON DELETE CASCADE,
  insumo_id UUID NOT NULL REFERENCES public.insumos(id),
  camada TEXT NOT NULL CHECK (camada IN ('UNICA', 'A', 'B', 'C')),
  proporcao_camada_pct NUMERIC(6,2) NOT NULL DEFAULT 100,   -- % da camada no filme (ex: A=25, B=50, C=25)
  percentual_na_camada NUMERIC(6,2) NOT NULL,               -- % da resina dentro da camada (soma camada = 100)
  percentual_global NUMERIC(7,4) GENERATED ALWAYS AS ((proporcao_camada_pct * percentual_na_camada) / 100.0) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. ORDENS DE PRODUÇÃO (OP MÃE / FILHAS, EMISSÃO, REVISÃO E CICLO DE VIDA)
CREATE TABLE IF NOT EXISTS public.pedidos_op (
  id TEXT NOT NULL,
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  op_pai_id TEXT,                                           -- Auto-referência para OP Filha / Subdivisão / Reprocesso
  numero_op TEXT NOT NULL,                                  -- Ex: '9847' ou '9847-F1'
  numero_pedido TEXT,
  ficha_tecnica_id UUID REFERENCES public.fichas_tecnicas(id),
  data_emissao DATE NOT NULL DEFAULT CURRENT_DATE,
  cliente TEXT NOT NULL,
  descricao_item TEXT NOT NULL,
  material TEXT,
  categoria_produto TEXT,
  quantidade_planejada_kg NUMERIC(12,2) NOT NULL DEFAULT 0,
  status_producao TEXT NOT NULL DEFAULT 'AGUARDANDO PROGRAMAÇÃO'
    CHECK (status_producao IN (
      'RASCUNHO', 'AGUARDANDO PROGRAMAÇÃO', 'PROGRAMADA',
      'EM PRODUÇÃO', 'AGUARDANDO_LIBERACAO', 'FINALIZADO', 'CANCELADA'
    )),
  status_emissao TEXT NOT NULL DEFAULT 'RASCUNHO' CHECK (status_emissao IN ('RASCUNHO', 'EMITIDA')),
  revisao_atual TEXT NOT NULL DEFAULT 'Rev. A',
  alerta_recurso_critico BOOLEAN NOT NULL DEFAULT FALSE,    -- Alerta visual sem bloquear emissão (Regra FORPACK #5)
  maquina_id TEXT,
  ordem_fila INTEGER,
  prioridade INTEGER NOT NULL DEFAULT 0,
  tipo_prazo TEXT CHECK (tipo_prazo IN ('LISO', 'IMPRESSO_REPETICAO', 'IMPRESSO_NOVO')),
  data_chegada_cliche DATE,
  data_conclusao TIMESTAMPTZ,
  emitida_em TIMESTAMPTZ,
  emitida_por TEXT,
  ficha_setores_snapshot JSONB,
  fechamento_snapshot JSONB,
  historico_status JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, op_pai_id) REFERENCES public.pedidos_op(tenant_id, id) ON DELETE SET NULL,
  FOREIGN KEY (tenant_id, maquina_id) REFERENCES public.maquinas(tenant_id, id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_pedidos_op_tenant_status ON public.pedidos_op (tenant_id, status_producao, numero_op);

-- 6. RESERVAS DE MATÉRIA-PRIMA POR OP (EXPIRA AO ENCERRAR / CANCELAR OP)
CREATE TABLE IF NOT EXISTS public.estoque_reservas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  op_id TEXT NOT NULL,
  insumo_id UUID NOT NULL REFERENCES public.insumos(id),
  quantidade_reservada_kg NUMERIC(12,3) NOT NULL CHECK (quantidade_reservada_kg >= 0),
  quantidade_consumida_kg NUMERIC(12,3) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ATIVA' CHECK (status IN ('ATIVA', 'CONSUMIDA', 'CANCELADA')),
  emitida_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  encerrada_em TIMESTAMPTZ,                                 -- Preenchida na conclusão ou cancelamento da OP
  responsavel TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (tenant_id, op_id) REFERENCES public.pedidos_op(tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_reservas_ativas_insumo ON public.estoque_reservas (tenant_id, insumo_id, status);

-- 7. APONTAMENTOS DE PRODUÇÃO POR TURNO / SETOR
CREATE TABLE IF NOT EXISTS public.apontamentos_producao (
  id TEXT NOT NULL,
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  op_id TEXT NOT NULL,
  maquina_id TEXT,
  setor TEXT NOT NULL CHECK (setor IN ('EXTRUSÃO', 'LAMINAÇÃO', 'IMPRESSÃO', 'REBOBINADEIRA', 'CORTE')),
  data_producao DATE NOT NULL,
  turno TEXT NOT NULL,
  operador TEXT NOT NULL,
  qtd_produzida_kg NUMERIC(12,2) NOT NULL DEFAULT 0,
  qtd_unidades INTEGER DEFAULT 0,
  aparas_kg NUMERIC(12,2) NOT NULL DEFAULT 0,
  perda_refile_kg NUMERIC(12,2) NOT NULL DEFAULT 0,
  perda_acerto_kg NUMERIC(12,2) NOT NULL DEFAULT 0,
  perda_defeito_kg NUMERIC(12,2) NOT NULL DEFAULT 0,
  picote_kg NUMERIC(12,2) NOT NULL DEFAULT 0,
  horas_trabalhadas NUMERIC(6,2) NOT NULL DEFAULT 0,
  rendimento_pct NUMERIC(6,2),
  bobinas_wip_consumidas TEXT[] DEFAULT ARRAY[]::TEXT[],
  registrado_por TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, op_id) REFERENCES public.pedidos_op(tenant_id, id) ON DELETE CASCADE
);

-- 8. ESTOQUE SEMI-ACABADO (WIP — BOBINA MÃE → FILHAS & SOBRAS REAPROVEITÁVEIS)
CREATE TABLE IF NOT EXISTS public.estoque_semiacabados (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  op_id TEXT NOT NULL,
  bobina_origem_id UUID REFERENCES public.estoque_semiacabados(id), -- Genealogia Bobina Mãe → Filha
  numero_bobina TEXT NOT NULL,                                       -- Ex: BOB-9847-01 ou BOB-SOBRA-9847-A1F
  setor_origem TEXT NOT NULL,
  setor_destino TEXT,
  peso_inicial_kg NUMERIC(12,2) NOT NULL,
  peso_liquido_kg NUMERIC(12,2) NOT NULL,
  largura_mm NUMERIC(8,2),
  espessura_micras NUMERIC(8,2),
  status TEXT NOT NULL DEFAULT 'DISPONIVEL'
    CHECK (status IN ('DISPONIVEL', 'EM_USO', 'CONSUMIDA', 'REFUGADA')),
  data_fabricacao DATE NOT NULL DEFAULT CURRENT_DATE,
  operador TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (tenant_id, op_id) REFERENCES public.pedidos_op(tenant_id, id) ON DELETE CASCADE,
  UNIQUE (tenant_id, numero_bobina)
);

-- 9. PALETES / ROMANEIOS DE PESAGEM
CREATE TABLE IF NOT EXISTS public.paletes_romaneio (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  op_id TEXT NOT NULL,
  numero_palete TEXT NOT NULL,                              -- Ex: PAL-9847-01
  setor TEXT NOT NULL,
  setor_destino TEXT,
  maquina_id TEXT,
  operador TEXT NOT NULL,
  turno TEXT NOT NULL,
  tara_padrao_kg NUMERIC(8,3) NOT NULL DEFAULT 1.6,
  total_volumes INTEGER NOT NULL DEFAULT 0,
  peso_bruto_total_kg NUMERIC(12,2) NOT NULL DEFAULT 0,
  tara_total_kg NUMERIC(12,2) NOT NULL DEFAULT 0,
  peso_liquido_total_kg NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_unidades INTEGER,
  status TEXT NOT NULL DEFAULT 'ABERTO' CHECK (status IN ('ABERTO', 'FECHADO', 'CANCELADO')),
  itens_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  bobinas_mae_consumidas JSONB NOT NULL DEFAULT '[]'::jsonb,
  perdas_aparas JSONB,
  fechado_em TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (tenant_id, op_id) REFERENCES public.pedidos_op(tenant_id, id) ON DELETE CASCADE,
  UNIQUE (tenant_id, numero_palete)
);

-- 10. LAUDOS TÉCNICOS & QUALIDADE
CREATE TABLE IF NOT EXISTS public.op_laudos_tecnicos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  op_id TEXT NOT NULL,
  numero_laudo TEXT NOT NULL,
  lote TEXT NOT NULL,
  inspetor TEXT NOT NULL,
  espessura_conferida_micras NUMERIC(8,2),
  largura_conferida_mm NUMERIC(8,2),
  tratamento_corona_dinas NUMERIC(6,2),
  resistencia_tracao_solda TEXT CHECK (resistencia_tracao_solda IN ('APROVADO', 'RESSALVA', 'REPROVADO')),
  qualidade_impressao TEXT CHECK (qualidade_impressao IN ('APROVADO', 'NAO_APLICAVEL', 'RESSALVA')),
  status_liberacao TEXT NOT NULL CHECK (status_liberacao IN ('LIBERADO', 'LIBERADO_COM_RESSALVA', 'REPROVADO')),
  observacoes TEXT,
  data_emissao TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (tenant_id, op_id) REFERENCES public.pedidos_op(tenant_id, id) ON DELETE CASCADE
);

-- 11. ESTOQUE DE PRODUTOS ACABADOS & EXPEDIÇÃO POR NF-E
CREATE TABLE IF NOT EXISTS public.estoque_acabados (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  codigo_lote TEXT NOT NULL,                                -- Ex: PA-9847-PAL-9847-01
  op_id TEXT,
  numero_op TEXT,
  numero_pedido TEXT,
  palete_id UUID REFERENCES public.paletes_romaneio(id),
  numero_palete TEXT,
  cliente TEXT NOT NULL,
  descricao_item TEXT NOT NULL,
  material TEXT,
  categoria_produto TEXT,
  medidas TEXT,
  origem TEXT NOT NULL DEFAULT 'PALETE_FINAL' CHECK (origem IN ('PALETE_FINAL', 'FECHAMENTO_OP', 'MANUAL')),
  setor_origem TEXT,
  numero_laudo TEXT,
  status_qualidade TEXT NOT NULL DEFAULT 'LIBERADO'
    CHECK (status_qualidade IN ('LIBERADO', 'LIBERADO_COM_RESSALVA', 'REPROVADO', 'PENDENTE')),
  peso_inicial_kg NUMERIC(12,2) NOT NULL DEFAULT 0,
  peso_disponivel_kg NUMERIC(12,2) NOT NULL DEFAULT 0,
  volumes_iniciais INTEGER NOT NULL DEFAULT 1,
  volumes_disponiveis INTEGER NOT NULL DEFAULT 1,
  unidades_iniciais INTEGER,
  unidades_disponiveis INTEGER,
  localizacao TEXT,                                         -- Endereçamento galpão (Rua/Porta-Palete)
  status TEXT NOT NULL DEFAULT 'DISPONIVEL'
    CHECK (status IN ('DISPONIVEL', 'RESERVADO', 'PARCIAL', 'AGUARDANDO_LIBERACAO', 'EXPEDIDO')),
  reservado_para_cliente TEXT,
  data_entrada DATE NOT NULL DEFAULT CURRENT_DATE,
  observacoes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, codigo_lote)
);

-- 12. RAZÃO AUDITÁVEL DE MOVIMENTAÇÕES DE ESTOQUE (KARDEX UNIFICADO)
CREATE TABLE IF NOT EXISTS public.estoque_movimentacoes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  tipo_movimento TEXT NOT NULL CHECK (tipo_movimento IN (
    'ENTRADA_COMPRA', 'RESERVA_OP', 'CONSUMO_OP', 'CONSUMO_PRODUCAO', 'CONSUMO_WIP',
    'TRANSFERENCIA_WIP', 'AJUSTE_INVENTARIO', 'RETORNO_APARA',
    'ENTRADA_ACABADO', 'RESERVA_ACABADO', 'EXPEDICAO_NF', 'ESTORNO_ACABADO'
  )),
  tipo_item TEXT NOT NULL CHECK (tipo_item IN ('INSUMO', 'SEMIACABADO', 'ACABADO')),
  item_id TEXT,
  item_nome TEXT,
  op_id TEXT,
  setor TEXT,
  quantidade NUMERIC(12,3) NOT NULL,
  unidade TEXT DEFAULT 'KG',
  custo_unitario NUMERIC(12,4) DEFAULT 0,
  documento_referencia TEXT,
  cliente_destino TEXT,
  numero_nf TEXT,
  transportadora TEXT,
  volumes_movimentados INTEGER,
  unidades_movimentadas INTEGER,
  responsavel TEXT,
  lote_acabado_id UUID REFERENCES public.estoque_acabados(id),
  observacao TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. VIEW DE SALDO LIVRE MRP (REGRA FORPACK #1: FÍSICO - RESERVAS ATIVAS)
CREATE OR REPLACE VIEW public.vw_insumos_saldo_mrp AS
SELECT
  i.id,
  i.tenant_id,
  i.codigo,
  i.nome,
  i.categoria,
  i.unidade_medida,
  i.estoque_atual AS saldo_fisico,
  COALESCE(SUM(r.quantidade_reservada_kg) FILTER (WHERE r.status = 'ATIVA'), 0) AS saldo_reservado,
  GREATEST(0, i.estoque_atual - COALESCE(SUM(r.quantidade_reservada_kg) FILTER (WHERE r.status = 'ATIVA'), 0)) AS saldo_livre,
  i.estoque_minimo AS estoque_seguranca,
  i.lead_time_dias,
  i.lote_minimo_compra,
  (i.estoque_atual - COALESCE(SUM(r.quantidade_reservada_kg) FILTER (WHERE r.status = 'ATIVA'), 0)) < i.estoque_minimo AS abaixo_seguranca
FROM public.insumos i
LEFT JOIN public.estoque_reservas r
  ON r.insumo_id = i.id AND r.tenant_id = i.tenant_id AND r.status = 'ATIVA'
GROUP BY i.id;
`;
}

export function buildErpHandoverMarkdown(brandNome?: string): string {
  const identity = formatTenantHeaderIdentity() || brandNome || "FORPACK";
  const ddl = buildErpHandoverDdlSql(brandNome);

  const rulesSection = FORPACK_FIVE_RULES.map(
    (r, i) => `### 8.${i + 1}. ${r.pergunta}\n- **Decisão Oficial**: ${r.decisaoOficial}\n- **Regra Técnica**: ${r.regraTecnica}\n- **Exceção / Contingência**: ${r.tratamentoExcecao}`
  ).join("\n\n");

  const lifecycleTable = [
    "| Status OP | Quem Executa | Transição De | Efeito MP / Reservas | Efeito WIP / Acabado |",
    "| --- | --- | --- | --- | --- |",
    ...OP_LIFECYCLE_STEPS.map(
      (s) =>
        `| ${s.status} | ${s.atorAutorizado} | ${s.transicaoDe} | ${s.efeitoEstoqueMp} | ${s.efeitoWipAcabado} |`
    ),
  ].join("\n");

  const screenTable = [
    "| Tela | Módulo | Perfis | Objetivo Principal |",
    "| --- | --- | --- | --- |",
    ...SCREEN_MAP_ENTRIES.map(
      (s) => `| ${s.tela} | ${s.modulo} | ${s.perfis} | ${s.objetivo} |`
    ),
  ].join("\n");

  const paramsTable = [
    "| Nível | Parâmetro Configurável | Exemplo / Domínio | Impacto Operacional |",
    "| --- | --- | --- | --- |",
    ...CONFIG_PARAMS_MATRIX.map(
      (p) => `| ${p.nivel} | ${p.parametro} | ${p.exemploValor} | ${p.impacto} |`
    ),
  ].join("\n");

  const integrationsTable = [
    "| Direção | Domínio | Endpoint / Webhook | Campos Principais | Momento do Disparo |",
    "| --- | --- | --- | --- | --- |",
    ...INTEGRATION_CONTRACTS.map(
      (c) => `| ${c.direcao} | ${c.dominio} | \`${c.eventoOuEndpoint}\` | ${c.camposChave} | ${c.momentoDisparo} |`
    ),
  ].join("\n");

  const lessonsText = LESSONS_LEARNED.map(
    (l) => `### ${l.titulo}\n- **Problema Original**: ${l.problemaOriginal}\n- **Solução Aplicada**: ${l.solucaoImplementada}\n- **Recomendação ao ERP**: ${l.recomendacaoErp}`
  ).join("\n\n");

  return `# Especificação Técnica & Handover ERP — ${identity}

Documento técnico completo extraído da plataforma MES/PCP para incorporação ao ERP parceiro.

---

## 1. Modelo de Dados (DER + DDL SQL)

\`\`\`
[tenants] 1──N [tenant_members]
   │
   ├── 1──N [maquinas] ─────────────────┐
   ├── 1──N [insumos] ──────────────────┼──▶ [ficha_tecnica_camadas_itens] N──1 [fichas_tecnicas]
   │           │                        │
   │           └── 1──N [estoque_reservas] N──1 [pedidos_op] (op_pai_id auto-relacional)
   │                                                │
   │    ┌───────────────────────────────────────────┼──────────────────────┐
   │    ▼                                           ▼                      ▼
   │ [apontamentos_producao]             [paletes_romaneio]      [op_laudos_tecnicos]
   │    │                                           │
   │    └──▶ [estoque_semiacabados (WIP)] ──────────┴──▶ [estoque_acabados]
   │                   ▲ (divisão 1:N / junção N:1)             │
   │                   └──────────── [estoque_movimentacoes] ◀──┘
   └── 1──N [custos_setor_config]
\`\`\`

\`\`\`sql
${ddl}
\`\`\`

---

## 2. Regras de Negócio: MRP, Reservas, Baixas e Perdas

### 2.1 Explosão da Ficha Técnica Multicamada
1. A extrusora possui perfil de camadas: **EF2 Monocamada** (100%), **EF3 Coex 2 Camadas AB** (50%/50%) ou **EF1 Coex 3 Camadas ABC** (25%/50%/25% configurável).
2. Cada linha da receita informa \`percentual_na_camada\` (a soma dentro de cada camada deve fechar 100%).
3. Percentual global da linha: \`global_linha_pct = (proporcao_camada_pct * percentual_na_camada) / 100\`.
4. **Geral % por Matéria-Prima**: soma de \`global_linha_pct\` de cada insumo somando todas as camadas (\`SUM(global_linha_pct) GROUP BY insumo_id\`).
5. **Quantidade por Batida (kg)** (exibida ao chão de fábrica): \`(peso_batida_kg * global_linha_pct) / 100\`.

### 2.2 Cálculo de Necessidade MRP
- \`necessidade_bruta_kg = quantidade_planejada_op_kg * (geral_pct_insumo / 100) * (1 + perda_estimada_setor_pct / 100)\`
- \`saldo_livre = estoque_atual - SUM(reservas_ativas)\`
- \`necessidade_liquida = MAX(0, (necessidade_bruta_kg + estoque_minimo) - saldo_livre)\`
- Quando \`necessidade_liquida > 0\`: arredondar para cima no múltiplo de \`lote_minimo_compra\` (\`CEIL(necessidade_liquida / lote_minimo_compra) * lote_minimo_compra\`) considerando \`lead_time_dias\` antes da data programada da OP.

### 2.3 Regras de Perdas, Aparas e Sobras
- **Segmentação obrigatória das aparas**: \`perda_refile_kg\` (borda/slit), \`perda_acerto_kg\` (setup de máquina/registro de cor) e \`perda_defeito_kg\` (qualidade).
- **Rendimento de processo WIP**: \`rendimento_pct = (peso_produzido_kg / peso_bobinas_mae_entrada_kg) * 100\`.
- **Custeio e Recuperação**: o motor financeiro aplica recuperação padrão de **45%** (\`RECUPERACAO_APARA = 0.45\`) sobre o custo médio da resina para aparas moídas/reaproveitadas.
- **Sobra aproveitável**: sobra pronta entra no **Estoque Acabado**; ponta de bobina intermediária retorna ao WIP como \`BOB-SOBRA-{OP}-{HASH}\`.

---

## 3. Ciclo de Vida da Ordem de Produção (OP)

${lifecycleTable}

---

## 4. Rastreabilidade de Lotes (Bobina Mãe → Filhas, Junção & Etiqueta)

### 4.1 Padrão de Numeração
- **OP Mãe / Filha**: \`{NUMERO_OP}\` (ex.: \`9847\`) → filha/desmembramento \`9847-F1\` mantendo \`op_pai_id\`.
- **Bobina WIP**: \`BOB-{OP}-{SEQ}\` (ex.: \`BOB-9847-01\`). Sobra aproveitável: \`BOB-SOBRA-{OP}-{HASH}\`.
- **Palete / Romaneio**: \`PAL-{OP}-{SEQ}\`. Volume interno: \`VOL-01\`, \`BOB-01\`.
- **Lote Produto Acabado**: \`PA-{OP}-{PALETE}\` (ou \`PA-SOBRA-{OP}\`).

### 4.2 Divisão (1:N) & Junção (N:1)
- **Divisão (Extrusão → Rebobinadeira / Corte)**: Operador vincula 1 ou mais bobinas mãe WIP (\`bobinasMaeConsumidasDetalhe\`), escolhe **Baixa Parcial** (desconta peso consumido e preserva saldo disponível na mãe) ou **Baixa Total** (zera e marca mãe como \`CONSUMIDA\`) via RPC atômica \`FOR UPDATE\`, gerando N bobinas/pacotes filhos com vínculo \`bobina_origem_id\`.
- **Junção (Impressão + Capa → Laminação)**: Registro de turno da Laminação vincula simultaneamente \`Bob. Impresso\` + \`Bob. Capa\` + \`Adesivo\` + \`Catalisador\`, consolidando a estrutura laminada sob nova bobina/lote rastreado.

### 4.3 Campos da Etiqueta Térmica Zebra (100×30mm 2 pistas / 100×50mm)
- Marca do Tenant (\`marca_etiqueta\` em ZPL seguro), Cliente, Produto / Descrição e Medidas.
- Código da OP, Número do Palete / Volume e Sequência da Bobina.
- Peso Bruto (kg), Tara (kg) e **Peso Líquido (kg)** (e Unidades quando setor = Corte).
- Máquina, Operador, Data/Hora e Rota (\`Setor Origem → Setor Destino\`).
- Código de leitura automática: **QR Code ISO/IEC 18004** (ou Code 128) com payload \`{TENANT}-OP:{OP}|PAL:{PALETE}|VOL:{POS}|PESO:{LIQ}\`.

---

## 5. Mapa de Telas & Jornadas por Perfil

${screenTable}

### Jornadas Resumidas
1. **PCP**: \`Pedidos / OP (Nova OP / Ficha Técnica / Emissão)\` → \`Programação PCP (Alocar Máquina & Fila)\` → \`Central de Prazos\` → \`Fechamento Técnico\`.
2. **Operador de Setor**: \`Login travado no setor\` → \`Lançamentos (Card da Máquina)\` → \`Montar Palete / Consumir Bobina Mãe WIP / Apontar Aparas\` → \`Imprimir Etiqueta Zebra\`.
3. **Expedição**: \`Estoque Acabado\` → \`Conferir Laudo / Endereçamento\` → \`Reservar para Cliente\` → \`Baixa Parcial ou Total com NF-e\`.
4. **Comprador / Custos**: \`Custos & Insumos\` → \`Conferir Saldo Livre < Mínimo (MRP)\` → \`Entrada de Compra NF\` → \`Análise de Margem por OP\`.

---

## 6. Parâmetros & Configurações

${paramsTable}

---

## 7. Contrato de Integrações com o ERP

${integrationsTable}

---

## 8. Resolução Oficial das 5 Regras FORPACK

${rulesSection}

---

## 9. Lições Aprendidas

${lessonsText}

---

## 10. Guia de Arquitetura & Prompts (Equivalente ao CLAUDE.md)

${ARCHITECTURE_PROMPTS_GUIDE}
`;
}

export function triggerTextDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escHtml(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) => {
    const map: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;",
    };
    return map[c] || c;
  });
}

export function printErpHandoverPdf(erDiagramSvgMarkup: string): void {
  const branding = getActiveTenantBranding();
  const identity = formatTenantHeaderIdentity() || branding.nomeFantasia || "FORPACK";
  const nowStr = new Date().toLocaleString("pt-BR", { timeZone: "America/Fortaleza" });
  const ddl = buildErpHandoverDdlSql(branding.nomeFantasia);

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<title>Especificação Técnica & Handover ERP — ${escHtml(branding.nomeFantasia)}</title>
<style>
  @page { size: A4 portrait; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: "Segoe UI", Arial, sans-serif; color: #0f172a; font-size: 11px; line-height: 1.45; margin: 0; }
  .cover { border: 1.5px solid #0f172a; padding: 14px 16px; border-radius: 6px; margin-bottom: 14px; background: #f8fafc; }
  .cover-kicker { font-size: 9px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: #475569; }
  .cover h1 { margin: 4px 0 6px; font-size: 18px; color: #0f172a; }
  .cover-meta { font-size: 10px; color: #334155; }
  h2 { font-size: 13px; color: #0f172a; border-bottom: 1.5px solid #cbd5e1; padding-bottom: 4px; margin: 16px 0 8px; page-break-after: avoid; }
  h3 { font-size: 11.5px; color: #1e293b; margin: 10px 0 4px; page-break-after: avoid; }
  p, li { margin: 0 0 5px; }
  ul { padding-left: 16px; margin: 4px 0 8px; }
  table { width: 100%; border-collapse: collapse; margin: 6px 0 12px; font-size: 9.5px; page-break-inside: auto; }
  tr { page-break-inside: avoid; }
  th, td { border: 1px solid #cbd5e1; padding: 5px 6px; text-align: left; vertical-align: top; }
  th { background: #f1f5f9; font-weight: 700; color: #0f172a; }
  pre { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 4px; padding: 8px 10px; font-family: "Consolas", "Courier New", monospace; font-size: 8.5px; line-height: 1.38; white-space: pre-wrap; word-break: break-word; }
  .rule-card { border: 1px solid #cbd5e1; border-radius: 4px; padding: 8px 10px; margin-bottom: 7px; page-break-inside: avoid; }
  .rule-card strong { display: block; color: #0f172a; margin-bottom: 2px; }
  .svg-wrap { border: 1px solid #cbd5e1; border-radius: 4px; padding: 8px; background: #fff; margin: 8px 0; text-align: center; page-break-inside: avoid; }
  .svg-wrap svg { max-width: 100%; height: auto; }
  .page-break { page-break-before: always; }
</style>
</head>
<body>
  <div class="cover">
    <div class="cover-kicker">Documentação Técnica de Arquitetura & Implantação ERP</div>
    <h1>Especificação Industrial MES / PCP & Estoque Acabado</h1>
    <div class="cover-meta">Base de Referência: <strong>${escHtml(identity)}</strong> · Emitido em ${escHtml(nowStr)} · Padrão PostgreSQL Multi-Tenant + Rastreabilidade de Bobinas</div>
  </div>

  <h2>01. Modelo de Dados — Diagrama Entidade-Relacionamento (DER)</h2>
  <div class="svg-wrap">${erDiagramSvgMarkup}</div>

  <h2>02. Resolução Oficial das 5 Regras Críticas FORPACK</h2>
  ${FORPACK_FIVE_RULES.map(
    (r, idx) => `
    <div class="rule-card">
      <strong>${idx + 1}. ${escHtml(r.pergunta)} → ${escHtml(r.decisaoOficial)}</strong>
      <p><b>Regra Técnica:</b> ${escHtml(r.regraTecnica)}</p>
      <p><b>Exceção:</b> ${escHtml(r.tratamentoExcecao)}</p>
    </div>`
  ).join("")}

  <h2>03. Regras de Negócio — Explosão MRP, Reservas e Perdas</h2>
  <ul>
    <li><b>Explosão Multicamada:</b> <code>Global (%) = (Proporção Camada % × Na Camada %) / 100</code> · <code>Geral % = SUM(Global %)</code> por matéria-prima entre todas as camadas (A, B, C).</li>
    <li><b>Saldo Livre MRP:</b> <code>SaldoLivre = estoque_atual - SUM(reservas ATIVAS)</code>. Dispara necessidade líquida de compra quando <code>SaldoLivre - NecessidadeBruta &lt; estoque_minimo</code>, respeitando <code>lead_time_dias</code> e arredondamento por <code>lote_minimo_compra</code>.</li>
    <li><b>Perdas & Sobras:</b> Aparas separadas em <code>refile_kg</code>, <code>acerto_kg</code> e <code>defeito_kg</code> (crédito de 45% no custeio). Excedente pronto entra no Estoque Acabado; pontas intermediárias voltam ao pátio WIP como <code>BOB-SOBRA</code>.</li>
  </ul>

  <h2>04. Ciclo de Vida da Ordem de Produção (OP)</h2>
  <table>
    <thead>
      <tr>
        <th>Status</th>
        <th>Quem Pode Executar</th>
        <th>Transição De</th>
        <th>Efeito MP / Reservas</th>
        <th>Efeito WIP / Acabado</th>
      </tr>
    </thead>
    <tbody>
      ${OP_LIFECYCLE_STEPS.map(
        (s) => `<tr>
          <td><b>${escHtml(s.status)}</b></td>
          <td>${escHtml(s.atorAutorizado)}</td>
          <td>${escHtml(s.transicaoDe)}</td>
          <td>${escHtml(s.efeitoEstoqueMp)}</td>
          <td>${escHtml(s.efeitoWipAcabado)}</td>
        </tr>`
      ).join("")}
    </tbody>
  </table>

  <h2>05. Rastreabilidade de Lotes, Divisão / Junção e Etiqueta</h2>
  <ul>
    <li><b>Numeração:</b> OP Mãe (<code>9847</code>) → Filha (<code>9847-F1</code>) · Bobina WIP (<code>BOB-9847-01</code>) · Sobra (<code>BOB-SOBRA-9847-XXX</code>) · Palete (<code>PAL-9847-01</code>) · Lote Acabado (<code>PA-9847-PAL01</code>).</li>
    <li><b>Divisão (1:N):</b> Consome bobinas mãe WIP com trava atômica <code>FOR UPDATE</code> (baixa parcial ou total) gerando N bobinas/volumes filhos com cálculo de rendimento <code>(peso_produzido / peso_entrada) * 100</code>.</li>
    <li><b>Junção (N:1):</b> Na Laminação vincula <code>Bob. Impresso + Bob. Capa + Adesivo + Catalisador</code> gerando nova estrutura rastreada.</li>
    <li><b>Etiqueta Zebra:</b> Marca, Cliente, Produto/Medidas, OP, Palete/Volume, Peso Bruto/Tara/Líquido, Operador, Máquina, Rota e QR Code ISO 18004 (<code>OP|PAL|VOL|PESO</code>).</li>
  </ul>

  <h2>06. Mapa de Telas & Parâmetros</h2>
  <table>
    <thead>
      <tr><th>Tela</th><th>Módulo</th><th>Perfis</th><th>Objetivo Operacional</th></tr>
    </thead>
    <tbody>
      ${SCREEN_MAP_ENTRIES.map(
        (s) => `<tr><td><b>${escHtml(s.tela)}</b></td><td>${escHtml(s.modulo)}</td><td>${escHtml(s.perfis)}</td><td>${escHtml(s.objetivo)}</td></tr>`
      ).join("")}
    </tbody>
  </table>

  <table>
    <thead>
      <tr><th>Nível</th><th>Parâmetro Configurável</th><th>Domínio / Exemplo</th><th>Impacto</th></tr>
    </thead>
    <tbody>
      ${CONFIG_PARAMS_MATRIX.map(
        (p) => `<tr><td><b>${escHtml(p.nivel)}</b></td><td>${escHtml(p.parametro)}</td><td>${escHtml(p.exemploValor)}</td><td>${escHtml(p.impacto)}</td></tr>`
      ).join("")}
    </tbody>
  </table>

  <h2>07. Contrato de Integrações ERP & Lições Aprendidas</h2>
  <table>
    <thead>
      <tr><th>Direção</th><th>Domínio</th><th>Endpoint / Evento</th><th>Campos Principais</th><th>Momento</th></tr>
    </thead>
    <tbody>
      ${INTEGRATION_CONTRACTS.map(
        (c) => `<tr><td><b>${escHtml(c.direcao)}</b></td><td>${escHtml(c.dominio)}</td><td><code>${escHtml(c.eventoOuEndpoint)}</code></td><td>${escHtml(c.camposChave)}</td><td>${escHtml(c.momentoDisparo)}</td></tr>`
      ).join("")}
    </tbody>
  </table>

  ${LESSONS_LEARNED.map(
    (l) => `<div class="rule-card"><strong>${escHtml(l.titulo)}</strong><p><b>Problema:</b> ${escHtml(l.problemaOriginal)} · <b>Solução:</b> ${escHtml(l.solucaoImplementada)} · <b>Para o ERP:</b> ${escHtml(l.recomendacaoErp)}</p></div>`
  ).join("")}

  <div class="page-break"></div>
  <h2>08. Guia de Arquitetura & Prompts (CLAUDE.md)</h2>
  <pre>${escHtml(ARCHITECTURE_PROMPTS_GUIDE)}</pre>

  <div class="page-break"></div>
  <h2>09. Script DDL SQL Completo (PostgreSQL / ERP)</h2>
  <pre>${escHtml(ddl)}</pre>
</body>
</html>`;

  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 1500);
    }
  }, 250);
}
