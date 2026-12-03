import {
  BobinaSemiAcabada,
  CustoSetorConfig,
  FichaTecnica,
  Insumo,
  Machine,
  MovimentacaoEstoque,
  Order,
  PaleteRomaneio,
  Production,
  ProdutoAcabadoLote,
  SECTORS,
  StorageRow,
  UserAccessProfile,
} from "../types/forpack";
import { SandboxPreset, TenantBranding } from "../types/saas";
import { applyTenantBranding, TENANT_BRANDING_STORAGE_KEY } from "./tenantService";

export const SANDBOX_PRESETS: SandboxPreset[] = [
  {
    id: "flexpack-modelo",
    label: "FlexPack Embalagens (Padrão Demo)",
    descricao: "Fábrica completa de sacos e filmes laminados em PEBD/BOPP/PET",
    branding: {
      tenantId: "demo-flexpack",
      slug: "flexpack-demo",
      nomeFantasia: "FLEXPACK",
      subtitulo: "EMBALAGENS FLEXÍVEIS",
      sigla: "FX",
      marcaEtiqueta: "FLEXPACK",
      razaoSocial: "FLEXPACK INDUSTRIA DE EMBALAGENS MODELO LTDA",
      cnpj: "12.345.678/0001-90",
      endereco: "AV. DISTRITO INDUSTRIAL, 1450 - CAMPINAS - SP",
      cidadeUf: "CAMPINAS · SP",
      telefone: "(19) 3555-0140",
      emailContato: "contato@flexpack-demo.com.br",
      corPrimaria: "#1d68f2",
      corSidebar: "#090f1d",
      setoresAtivos: [...SECTORS],
      onboardingConcluido: true,
    },
  },
  {
    id: "plastsul-filmes",
    label: "PlastSul Filmes Técnicos",
    descricao: "Foco em extrusão coex, rebobinamento automático e envase",
    branding: {
      tenantId: "demo-plastsul",
      slug: "plastsul-demo",
      nomeFantasia: "PLASTSUL",
      subtitulo: "FILMES & COEX",
      sigla: "PS",
      marcaEtiqueta: "PLASTSUL",
      razaoSocial: "PLASTSUL POLIMEROS E FILMES TECNICOS S.A.",
      cnpj: "45.987.321/0001-44",
      endereco: "ROD. BR-101 KM 204 - JOINVILLE - SC",
      cidadeUf: "JOINVILLE · SC",
      telefone: "(47) 3444-9000",
      emailContato: "pcp@plastsul-demo.com.br",
      corPrimaria: "#059669",
      corSidebar: "#062019",
      setoresAtivos: [...SECTORS],
      onboardingConcluido: true,
    },
  },
  {
    id: "novafol-laminados",
    label: "NovaFoil Laminados & Flexo",
    descricao: "Estrutura duplex/triplex, impressão 8 cores e alta barreira",
    branding: {
      tenantId: "demo-novafoil",
      slug: "novafoil-demo",
      nomeFantasia: "NOVAFOIL",
      subtitulo: "LAMINADOS & FLEXO",
      sigla: "NF",
      marcaEtiqueta: "NOVAFOIL",
      razaoSocial: "NOVAFOIL CONVERSAO DE EMBALAGENS LTDA",
      cnpj: "28.111.444/0001-12",
      endereco: "RUA DAS INDUSTRIAS, 880 - CONTAGEM - MG",
      cidadeUf: "CONTAGEM · MG",
      telefone: "(31) 3399-4100",
      emailContato: "fabrica@novafoil-demo.com.br",
      corPrimaria: "#ea580c",
      corSidebar: "#17110d",
      setoresAtivos: [...SECTORS],
      onboardingConcluido: true,
    },
  },
];

let sandboxActive = false;
let currentPresetId = SANDBOX_PRESETS[0].id;
const sandboxListeners = new Set<(active: boolean) => void>();

interface SandboxDatabase {
  storage: Map<string, StorageRow>;
  insumos: Insumo[];
  custosSetor: CustoSetorConfig[];
  wipBobinas: BobinaSemiAcabada[];
  movimentacoes: MovimentacaoEstoque[];
  acabados: ProdutoAcabadoLote[];
}

let sandboxDb: SandboxDatabase | null = null;

function todayIso(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" });
}

function buildSandboxDatabase(branding: TenantBranding): SandboxDatabase {
  const storage = new Map<string, StorageRow>();
  const nowIso = new Date().toISOString();

  const put = (key: string, val: unknown) => {
    storage.set(key, { key, value: JSON.stringify(val), updated_at: nowIso });
  };

  put(TENANT_BRANDING_STORAGE_KEY, branding);

  const machines: Machine[] = [
    { id: "EF1", name: "EF1 - COEX 3 CAMADAS", setor: "EXTRUSÃO" },
    { id: "EF2", name: "EF2 - MONO 1000", setor: "EXTRUSÃO" },
    { id: "IMP1", name: "IMP1 - FLEXO 8 CORES", setor: "IMPRESSÃO" },
    { id: "LAM1", name: "LAM1 - SOLVENTLESS 1300", setor: "LAMINAÇÃO" },
    { id: "REB1", name: "REB1 - CORTADORA PRECISION", setor: "REBOBINADEIRA" },
    { id: "REB2", name: "REB2 - REBOBINADEIRA ALTA VEL.", setor: "REBOBINADEIRA" },
    { id: "CS1", name: "CS1 - AUTOMÁTICA POCHETE", setor: "CORTE" },
  ];
  put("config:maquinas", machines);
  put("config:operadores", [
    "Carlos Mendes",
    "Rafael Oliveira",
    "Juliana Costa",
    "Marcos Santos",
    "Diego Almeida",
  ]);
  put("config:clientes", [
    "ALIMENTOS VALE VERDE LTDA",
    "CAFE SERRA DOURADA S.A.",
    "LATICINIOS BOM CAMPO",
    "FRIGORIFICO ESTRELA DO SUL",
    "AGRO SEMENTES PLANALTO",
  ]);
  put("config:produtos", [
    "FILME LAM PET12+PE78 CAFE 500G 38X0,09",
    "FILME PEBD LISO EMPACOTAMENTO 64X0,07",
    "SACO PEBD IMP ARROZ 5KG 42X60X0,10",
    "BOBINA BOPP+PE BISCOITO 31X0,06",
  ]);
  put("config:materiais", ["PEBD", "PET + PE", "BOPP + PE", "PEAD"]);

  const profiles: UserAccessProfile[] = [
    { email: "demo@saas-embalagens.com", name: "Diretor Demo", role: "ADMIN", ativo: true },
    { email: "pcp@demo.local", name: "Planejamento PCP", role: "PCP", ativo: true },
    { email: "extrusao@demo.local", name: "Operador Extrusão", role: "SETOR", setor: "EXTRUSÃO", ativo: true },
  ];
  put("config:acessos_usuarios", profiles);

  const defaultFichas: FichaTecnica[] = [
    {
      id: "ft-saco-liso",
      categoriaProduto: "SACO_LISO",
      nomePadrao: "Saco PEBD Liso Standard",
      setoresProcesso: ["EXTRUSÃO", "CORTE"],
      composicao: [
        { insumo_nome: "Resina PEBD Virgem", proporcao_percentual: 96, custo_estimado_kg: 8.1 },
        { insumo_nome: "Masterbatch Branco", proporcao_percentual: 4, custo_estimado_kg: 14.5 },
      ],
      perdaEstimadaPct: 3.0,
      velocidadeMediaKgHora: 48,
    },
    {
      id: "ft-filme-laminado",
      categoriaProduto: "FILME_LAMINADO",
      nomePadrao: "Filme Laminado Barreira Café",
      setoresProcesso: ["EXTRUSÃO", "IMPRESSÃO", "LAMINAÇÃO", "REBOBINADEIRA"],
      composicao: [
        { insumo_nome: "Resina PEBD", proporcao_percentual: 55, custo_estimado_kg: 8.1 },
        { insumo_nome: "Filme PET 12µ", proporcao_percentual: 39, custo_estimado_kg: 17.2 },
        { insumo_nome: "Adesivo Solventless", proporcao_percentual: 4, custo_estimado_kg: 24.0 },
        { insumo_nome: "Tintas Flexo", proporcao_percentual: 2, custo_estimado_kg: 29.0 },
      ],
      perdaEstimadaPct: 6.2,
      velocidadeMediaKgHora: 42,
    },
  ];
  put("config:fichas_tecnicas", defaultFichas);

  const orders: Order[] = [
    {
      id: "PED-DEMO-901",
      numeroPedido: "4501",
      numeroOp: "9001",
      data: todayIso(-2),
      cliente: "CAFE SERRA DOURADA S.A.",
      descricaoItem: "FILME LAM PET12+PE78 CAFE 500G 38X0,09",
      quantidade: "1200",
      categoriaProduto: "FILME_LAMINADO",
      statusProducao: "EM PRODUÇÃO",
      material: "PET + PE",
      maquinaId: "EF1",
      prioridade: 1,
      ordemFila: 1,
      statusEmissao: "EMITIDA",
      revisaoAtual: "A",
      fichaSetores: {
        setoresRota: ["EXTRUSÃO", "IMPRESSÃO", "LAMINAÇÃO", "REBOBINADEIRA"],
        extrusao: {
          maquinaExtrusao: "EF1",
          formulacao: [
            { insumoNome: "PEBD Baixa Densidade", percentual: 70, camada: "A", percentualNaCamada: 70 },
            { insumoNome: "PELBD Metaloceno", percentual: 30, camada: "A", percentualNaCamada: 30 },
          ],
          larguraBalaoMm: 780,
          espessuraMicras: 78,
          larguraBobinaFinalMm: 380,
          pesoBobinaKg: 240,
          comprimentoBobinaM: 8800,
          tratamento: "INTERNO",
          corteExtrusao: "GILETE",
          velocidadePlanejadaKgH: 135,
        },
        laminacao: {
          estruturaFilmes: "PET 12 + PE 78",
          adesivo: "2,0",
          gramaturaAdesivoGm2: 2.0,
          gramaturaTotalGm2: 90.56,
          larguraBobinaMm: 380,
          tempoCuraHoras: 8,
          velocidadePlanejadaKgH: 240,
        },
        rebobinadeira: {
          larguraFinalMm: 380,
          pesoBobinaKg: 35,
          velocidadePlanejadaKgH: 160,
        },
      },
    },
    {
      id: "PED-DEMO-902",
      numeroPedido: "4502",
      numeroOp: "9002",
      data: todayIso(-1),
      cliente: "ALIMENTOS VALE VERDE LTDA",
      descricaoItem: "FILME PEBD LISO EMPACOTAMENTO 64X0,07",
      quantidade: "950",
      categoriaProduto: "FILME_LISO",
      statusProducao: "EM PRODUÇÃO",
      material: "PEBD",
      maquinaId: "REB1",
      prioridade: 1,
      ordemFila: 1,
      statusEmissao: "EMITIDA",
      revisaoAtual: "A",
      fichaSetores: {
        setoresRota: ["EXTRUSÃO", "REBOBINADEIRA"],
        extrusao: {
          maquinaExtrusao: "EF2",
          formulacao: [{ insumoNome: "PEBD Cristal", percentual: 100 }],
          larguraBalaoMm: 640,
          espessuraMicras: 70,
          larguraBobinaFinalMm: 640,
          pesoBobinaKg: 200,
          comprimentoBobinaM: 4850,
          tratamento: "SEM_TRATAMENTO",
          corteExtrusao: "NENHUM",
          velocidadePlanejadaKgH: 110,
        },
        rebobinadeira: {
          larguraFinalMm: 640,
          pesoBobinaKg: 28,
          velocidadePlanejadaKgH: 150,
        },
      },
    },
    {
      id: "PED-DEMO-903",
      numeroPedido: "4503",
      numeroOp: "9003",
      data: todayIso(0),
      cliente: "FRIGORIFICO ESTRELA DO SUL",
      descricaoItem: "SACO PEBD IMP ARROZ 5KG 42X60X0,10",
      quantidade: "1500",
      categoriaProduto: "SACO_IMPRESSO",
      statusProducao: "FILA DA CORTE",
      material: "PEBD",
      maquinaId: "CS1",
      prioridade: 0,
      ordemFila: 1,
      statusEmissao: "EMITIDA",
      revisaoAtual: "A",
    },
    {
      id: "PED-DEMO-900",
      numeroPedido: "4498",
      numeroOp: "9000",
      data: todayIso(-5),
      dataConclusao: todayIso(-3),
      cliente: "AGRO SEMENTES PLANALTO",
      descricaoItem: "SACO VALVULADO PEBD 40X60X0,12",
      quantidade: "1000",
      categoriaProduto: "SACO_LISO",
      statusProducao: "FINALIZADO",
      material: "PEBD",
      maquinaId: "CS1",
      prioridade: 1,
      ordemFila: 1,
      statusEmissao: "EMITIDA",
      revisaoAtual: "A",
      fechamento: {
        responsavel: "Diretor Demo",
        data: todayIso(-3),
        pesoInicial: 1038,
        pesoFinal: 992,
        perdaReal: 32,
        perdaDeclarada: 30,
        divergencia: 2,
        aproveitamento: 95.6,
        laudoTecnico: {
          numeroLaudo: "LT-DEMO-9000",
          lote: "LOTE-DEMO-01",
          dataEmissao: todayIso(-3),
          inspetor: "Qualidade Demo",
          larguraConferidaMm: 400,
          espessuraConferidaMicras: 120,
          resistenciaTracaoSolda: "APROVADO",
          qualidadeImpressao: "NAO_APLICAVEL",
          aparenciaGeral: "CONFORME",
          statusLiberacao: "LIBERADO",
        },
      },
    },
    {
      id: "PED-DEMO-904",
      numeroPedido: "4504",
      numeroOp: "",
      data: todayIso(0),
      cliente: "LATICINIOS BOM CAMPO",
      descricaoItem: "BOBINA BOPP+PE BISCOITO 31X0,06",
      quantidade: "800",
      categoriaProduto: "FILME_LAMINADO",
      statusProducao: "AGUARDANDO PROGRAMAÇÃO",
      material: "BOPP + PE",
      maquinaId: "",
      prioridade: 0,
    },
  ];
  orders.forEach((o) => put(`pedido:${o.id}`, o));

  put("config:financial_pricing", {
    "9000": 18.4,
    "9001": 23.9,
    "9002": 16.9,
    "9003": 19.5,
  });

  const records: Production[] = [
    {
      id: "demo-rec-0a",
      idPedido: "PED-DEMO-900",
      maquinaId: "EF1",
      dataProducao: todayIso(-4),
      turno: "1º Turno (06h - 14h)",
      operador: "Carlos Mendes",
      qtdProduzido: "1024.0",
      aparas: "19.5",
      cliente: "AGRO SEMENTES PLANALTO",
      descricaoItem: "SACO VALVULADO PEBD 40X60X0,12",
      material: "PEBD",
    },
    {
      id: "demo-rec-0b",
      idPedido: "PED-DEMO-900",
      maquinaId: "CS1",
      dataProducao: todayIso(-3),
      turno: "2º Turno (14h - 22h)",
      operador: "Diego Almeida",
      qtdProduzido: "992.0",
      aparas: "12.5",
      cliente: "AGRO SEMENTES PLANALTO",
      descricaoItem: "SACO VALVULADO PEBD 40X60X0,12",
      material: "PEBD",
    },
    {
      id: "demo-rec-1",
      idPedido: "PED-DEMO-901",
      maquinaId: "EF1",
      dataProducao: todayIso(-1),
      turno: "1º Turno (06h - 14h)",
      operador: "Carlos Mendes",
      qtdProduzido: "620.4",
      aparas: "14.2",
      cliente: "CAFE SERRA DOURADA S.A.",
      descricaoItem: "FILME LAM PET12+PE78 CAFE 500G 38X0,09",
      material: "PET + PE",
    },
    {
      id: "demo-rec-2",
      idPedido: "PED-DEMO-902",
      maquinaId: "EF2",
      dataProducao: todayIso(-1),
      turno: "2º Turno (14h - 22h)",
      operador: "Rafael Oliveira",
      qtdProduzido: "485.0",
      aparas: "8.5",
      cliente: "ALIMENTOS VALE VERDE LTDA",
      descricaoItem: "FILME PEBD LISO EMPACOTAMENTO 64X0,07",
      material: "PEBD",
    },
    {
      id: "demo-rec-3",
      idPedido: "PED-DEMO-902",
      maquinaId: "REB1",
      dataProducao: todayIso(0),
      turno: "1º Turno (06h - 14h)",
      operador: "Juliana Costa",
      qtdProduzido: "242.6",
      aparas: "3.1",
      cliente: "ALIMENTOS VALE VERDE LTDA",
      descricaoItem: "FILME PEBD LISO EMPACOTAMENTO 64X0,07",
      material: "PEBD",
    },
  ];
  records.forEach((r) => put(`record:${r.dataProducao}:${r.id}`, r));

  const openPalete: PaleteRomaneio = {
    id: "demo-pal-9002-1",
    numeroPalete: "PAL-9002-01",
    opId: "PED-DEMO-902",
    numeroOp: "9002",
    numeroPedido: "4502",
    cliente: "ALIMENTOS VALE VERDE LTDA",
    descricaoItem: "FILME PEBD LISO EMPACOTAMENTO 64X0,07",
    maquinaId: "REB1",
    maquinaNome: "REB1 - CORTADORA PRECISION",
    setor: "REBOBINADEIRA",
    medidas: "64X0,07",
    data: todayIso(0),
    turno: "1º Turno (06h - 14h)",
    operador: "Juliana Costa",
    taraPadraoTubete: 1.4,
    itens: [
      { posicao: 1, pesoBruto: 29.5, tara: 1.4, pesoLiquido: 28.1, codigoBobina: "BOB-01", horario: "08:15" },
      { posicao: 2, pesoBruto: 30.1, tara: 1.4, pesoLiquido: 28.7, codigoBobina: "BOB-02", horario: "08:42" },
      { posicao: 3, pesoBruto: 29.8, tara: 1.4, pesoLiquido: 28.4, codigoBobina: "BOB-03", horario: "09:10" },
    ],
    totalVolumes: 3,
    pesoBrutoTotal: 89.4,
    taraTotal: 4.2,
    pesoLiquidoTotal: 85.2,
    status: "ABERTO",
    created_at: nowIso,
    updated_at: nowIso,
  };
  put(`palete:${openPalete.id}`, openPalete);

  const insumos: Insumo[] = [
    {
      id: "ins-pebd",
      codigo: "MP-PEBD-01",
      nome: "RESINA PEBD CONVENCIONAL",
      categoria: "RESINA",
      unidade_medida: "KG",
      estoque_atual: 8420,
      estoque_minimo: 2000,
      custo_unitario_medio: 8.15,
      ativo: true,
    },
    {
      id: "ins-pelbd",
      codigo: "MP-PELBD-02",
      nome: "RESINA PELBD METALOCENO",
      categoria: "RESINA",
      unidade_medida: "KG",
      estoque_atual: 4150,
      estoque_minimo: 1200,
      custo_unitario_medio: 9.45,
      ativo: true,
    },
    {
      id: "ins-pet",
      codigo: "FLM-PET-12",
      nome: "FILME PET 12 MICRAS TRATADO",
      categoria: "OUTRO",
      unidade_medida: "KG",
      estoque_atual: 1850,
      estoque_minimo: 600,
      custo_unitario_medio: 17.2,
      ativo: true,
    },
    {
      id: "ins-adesivo",
      codigo: "AD-PU-SOLV",
      nome: "ADESIVO POLIURETANO LAMINAÇÃO",
      categoria: "ADESIVO",
      unidade_medida: "KG",
      estoque_atual: 420,
      estoque_minimo: 150,
      custo_unitario_medio: 24.5,
      ativo: true,
    },
  ];

  const custosSetor: CustoSetorConfig[] = [
    { setor: "EXTRUSÃO", custo_hora_maquina: 128, custo_hora_homem: 36, perda_padrao_tolerada_pct: 3.2 },
    { setor: "IMPRESSÃO", custo_hora_maquina: 165, custo_hora_homem: 42, perda_padrao_tolerada_pct: 4.0 },
    { setor: "LAMINAÇÃO", custo_hora_maquina: 118, custo_hora_homem: 36, perda_padrao_tolerada_pct: 2.5 },
    { setor: "REBOBINADEIRA", custo_hora_maquina: 72, custo_hora_homem: 30, perda_padrao_tolerada_pct: 1.5 },
    { setor: "CORTE", custo_hora_maquina: 68, custo_hora_homem: 30, perda_padrao_tolerada_pct: 2.0 },
  ];

  const wipBobinas: BobinaSemiAcabada[] = [
    {
      id: "wip-demo-1",
      op_id: "PED-DEMO-901",
      numero_bobina: "PAL-9001-01-BOB-01",
      setor_origem: "EXTRUSÃO",
      setor_destino: "IMPRESSÃO",
      peso_liquido_kg: 238.5,
      largura_mm: 380,
      espessura_micras: 78,
      status: "DISPONIVEL",
      data_fabricacao: todayIso(-1),
      operador: "Carlos Mendes",
    },
    {
      id: "wip-demo-2",
      op_id: "PED-DEMO-902",
      numero_bobina: "PAL-9002-EXT-BOB-01",
      setor_origem: "EXTRUSÃO",
      setor_destino: "REBOBINADEIRA",
      peso_liquido_kg: 242.0,
      largura_mm: 640,
      espessura_micras: 70,
      status: "DISPONIVEL",
      data_fabricacao: todayIso(-1),
      operador: "Rafael Oliveira",
    },
  ];

  const acabados: ProdutoAcabadoLote[] = [
    {
      id: "11111111-1111-4111-8111-111111119000",
      codigo_lote: "PA-9000-PAL-01",
      op_id: "PED-DEMO-900",
      numero_op: "9000",
      numero_pedido: "4498",
      palete_id: "demo-pal-9000-1",
      numero_palete: "PAL-9000-01",
      cliente: "AGRO SEMENTES PLANALTO",
      descricao_item: "SACO VALVULADO PEBD 40X60X0,12",
      material: "PEBD",
      categoria_produto: "SACO_LISO",
      medidas: "40X60X0,12",
      origem: "PALETE_FINAL",
      setor_origem: "CORTE",
      numero_laudo: "LT-DEMO-9000",
      status_qualidade: "LIBERADO",
      peso_inicial_kg: 992,
      peso_disponivel_kg: 392,
      volumes_iniciais: 32,
      volumes_disponiveis: 13,
      unidades_iniciais: 24000,
      unidades_disponiveis: 9750,
      localizacao: "RUA A · POS 04",
      status: "PARCIAL",
      data_entrada: todayIso(-3),
      observacoes: "Lote encerrado com laudo aprovado; entrega programada em 2 remessas.",
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: "11111111-1111-4111-8111-111111119002",
      codigo_lote: "PA-9002-PAL-01",
      op_id: "PED-DEMO-902",
      numero_op: "9002",
      numero_pedido: "4502",
      cliente: "ALIMENTOS VALE VERDE LTDA",
      descricao_item: "FILME PEBD LISO EMPACOTAMENTO 64X0,07",
      material: "PEBD",
      categoria_produto: "FILME_LISO",
      medidas: "64X0,07",
      origem: "PALETE_FINAL",
      setor_origem: "REBOBINADEIRA",
      status_qualidade: "LIBERADO",
      peso_inicial_kg: 242.6,
      peso_disponivel_kg: 242.6,
      volumes_iniciais: 9,
      volumes_disponiveis: 9,
      localizacao: "RUA B · POS 01",
      status: "DISPONIVEL",
      data_entrada: todayIso(0),
      observacoes: "Bobinas rebobinadas prontas para faturamento.",
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: "11111111-1111-4111-8111-111111119003",
      codigo_lote: "PA-9003-PAL-01",
      op_id: "PED-DEMO-903",
      numero_op: "9003",
      numero_pedido: "4503",
      cliente: "FRIGORIFICO ESTRELA DO SUL",
      descricao_item: "SACO PEBD IMP ARROZ 5KG 42X60X0,10",
      material: "PEBD",
      categoria_produto: "SACO_IMPRESSO",
      medidas: "42X60X0,10",
      origem: "MANUAL",
      setor_origem: "CORTE",
      status_qualidade: "PENDENTE",
      peso_inicial_kg: 320,
      peso_disponivel_kg: 320,
      volumes_iniciais: 16,
      volumes_disponiveis: 16,
      unidades_iniciais: 8000,
      unidades_disponiveis: 8000,
      localizacao: "QUARENTENA Q-02",
      status: "AGUARDANDO_LIBERACAO",
      data_entrada: todayIso(0),
      observacoes: "Aguardando inspeção de resistência de solda pelo CQ.",
      created_at: nowIso,
      updated_at: nowIso,
    },
  ];

  const movimentacoes: MovimentacaoEstoque[] = [
    {
      id: "mov-demo-exp-1",
      tipo_movimento: "EXPEDICAO_NF",
      tipo_item: "ACABADO",
      item_id: "11111111-1111-4111-8111-111111119000",
      item_nome: "SACO VALVULADO PEBD 40X60X0,12",
      lote_acabado_id: "11111111-1111-4111-8111-111111119000",
      op_id: "PED-DEMO-900",
      setor: "EXPEDICAO",
      quantidade: 600,
      unidade: "KG",
      documento_referencia: "NF-48120",
      cliente_destino: "AGRO SEMENTES PLANALTO",
      numero_nf: "48120",
      transportadora: "TransSul Logística",
      volumes_movimentados: 19,
      unidades_movimentadas: 14250,
      responsavel: "Expedição Demo",
      observacao: "1ª remessa parcial faturada NF-48120 (19 volumes).",
      created_at: nowIso,
    },
    {
      id: "mov-demo-ent-1",
      tipo_movimento: "ENTRADA_ACABADO",
      tipo_item: "ACABADO",
      item_id: "11111111-1111-4111-8111-111111119000",
      item_nome: "SACO VALVULADO PEBD 40X60X0,12",
      lote_acabado_id: "11111111-1111-4111-8111-111111119000",
      op_id: "PED-DEMO-900",
      setor: "CORTE",
      quantidade: 992,
      unidade: "KG",
      documento_referencia: "PA-9000-PAL-01",
      cliente_destino: "AGRO SEMENTES PLANALTO",
      volumes_movimentados: 32,
      unidades_movimentadas: 24000,
      responsavel: "Diretor Demo",
      observacao: "Entrada automática via fechamento OP #9000 / Laudo LT-DEMO-9000.",
      created_at: nowIso,
    },
    {
      id: "mov-demo-1",
      tipo_movimento: "ENTRADA_COMPRA",
      tipo_item: "INSUMO",
      item_id: "ins-pebd",
      item_nome: "RESINA PEBD CONVENCIONAL",
      quantidade: 5000,
      unidade: "KG",
      custo_unitario: 8.15,
      documento_referencia: "NF-88412",
      observacao: "Entrada de estoque inicial (Ambiente Demo)",
      created_at: nowIso,
    },
  ];

  return { storage, insumos, custosSetor, wipBobinas, movimentacoes, acabados };
}

export function isSandboxMode(): boolean {
  return sandboxActive;
}

export function getActiveSandboxPresetId(): string {
  return currentPresetId;
}

export function onSandboxModeChange(cb: (active: boolean) => void): () => void {
  sandboxListeners.add(cb);
  return () => {
    sandboxListeners.delete(cb);
  };
}

export function enterSandboxMode(presetId: string = SANDBOX_PRESETS[0].id): SandboxPreset {
  const preset = SANDBOX_PRESETS.find((p) => p.id === presetId) || SANDBOX_PRESETS[0];
  currentPresetId = preset.id;
  sandboxActive = true;
  sandboxDb = buildSandboxDatabase(preset.branding);
  applyTenantBranding(preset.branding, { persistLocal: false });
  sandboxListeners.forEach((cb) => {
    try {
      cb(true);
    } catch {
      /* ignore */
    }
  });
  return preset;
}

export function switchSandboxPreset(presetId: string): SandboxPreset {
  const preset = SANDBOX_PRESETS.find((p) => p.id === presetId) || SANDBOX_PRESETS[0];
  currentPresetId = preset.id;
  if (!sandboxDb) {
    sandboxDb = buildSandboxDatabase(preset.branding);
  } else {
    sandboxDb.storage.set(TENANT_BRANDING_STORAGE_KEY, {
      key: TENANT_BRANDING_STORAGE_KEY,
      value: JSON.stringify(preset.branding),
      updated_at: new Date().toISOString(),
    });
  }
  applyTenantBranding(preset.branding, { persistLocal: false });
  return preset;
}

export function exitSandboxMode(): void {
  sandboxActive = false;
  sandboxDb = null;
  sandboxListeners.forEach((cb) => {
    try {
      cb(false);
    } catch {
      /* ignore */
    }
  });
}

export function getSandboxDatabase(): SandboxDatabase | null {
  return sandboxActive ? sandboxDb : null;
}
