/* Calculadora PF x PJ para dentistas (regras de 2027) — motor de cálculo.
   Valores mensais em R$. Simplificações explicadas na página. */
(function (raiz) {
  'use strict';

  var P = {
    salarioMinimo: 1621.00,      // 2026 (o de 2027 ainda não foi publicado)
    tetoInss: 8475.55,           // 2026
    cbs: 0.112,                  // CBS de referência 2027 (estimativa, depende do Senado)
    ibs: 0.001,                  // IBS de teste em 2027
    reducaoSaude: 0.60,          // serviços de saúde pagam 40% da alíquota
    presuncao: 0.32,             // Lucro Presumido para serviços
    limiteIsencaoLucros: 50000   // por mês, mesma empresa -> mesma PF
  };

  // Tabela progressiva mensal do IR (vigente em 2026)
  var TABELA_IR = [
    [2428.80, 0, 0],
    [2826.65, 0.075, 182.16],
    [3751.05, 0.15, 394.16],
    [4664.68, 0.225, 675.49],
    [Infinity, 0.275, 908.73]
  ];

  var ANEXO_III = [
    [180000, 0.06, 0], [360000, 0.112, 9360], [720000, 0.135, 17640],
    [1800000, 0.16, 35640], [3600000, 0.21, 125640], [4800000, 0.33, 648000]
  ];
  var ANEXO_V = [
    [180000, 0.155, 0], [360000, 0.18, 4500], [720000, 0.195, 9900],
    [1800000, 0.205, 17100], [3600000, 0.23, 62100], [4800000, 0.305, 540000]
  ];

  function r2(v) { return Math.round(v * 100) / 100; }

  // IR mensal pela tabela + redutor da Lei 15.270/2025
  // base = base de cálculo; bruto = rendimento tributável do mês (usado no redutor)
  function irMensal(base, bruto) {
    if (bruto === undefined) bruto = base;
    if (base <= 0) return 0;
    var imposto = 0;
    for (var i = 0; i < TABELA_IR.length; i++) {
      if (base <= TABELA_IR[i][0]) { imposto = base * TABELA_IR[i][1] - TABELA_IR[i][2]; break; }
    }
    if (bruto <= 5000) imposto = 0;
    else if (bruto <= 7350) imposto -= Math.max(0, 978.62 - 0.133145 * bruto);
    return r2(Math.max(0, imposto));
  }

  function aliquotaSimples(tabela, rbt12) {
    if (rbt12 <= 0) return tabela[0][1];
    for (var i = 0; i < tabela.length; i++) {
      if (rbt12 <= tabela[i][0]) return (rbt12 * tabela[i][1] - tabela[i][2]) / rbt12;
    }
    return null; // acima do limite do Simples
  }

  // reducao: fração da redução do setor (saúde = 0,60). Padrão: saúde.
  function ivaSaude(fat, credito, reducao) {
    var red = typeof reducao === 'number' ? reducao : P.reducaoSaude;
    var cbs = Math.max(0, fat * P.cbs * (1 - red) - (credito || 0));
    var ibs = fat * P.ibs * (1 - red);
    return { cbs: r2(cbs), ibs: r2(ibs) };
  }

  // ---------- Pessoa física (CPF + "CNPJ técnico") ----------
  function calcularPF(e) {
    var fat = e.faturamento, iva = ivaSaude(fat, e.creditoCbs, e.reducao);
    var contribuinteIva = fat * 12 >= (e.limiteNano || 40500);
    if (!contribuinteIva) iva = { cbs: 0, ibs: 0 };
    var lucroAntesInss = Math.max(0, fat - e.despesas - e.folha);
    var baseInss = Math.min(Math.max(lucroAntesInss, P.salarioMinimo), P.tetoInss);
    var inss = r2(baseInss * 0.20);
    var iss = e.issFixo || 0;
    var baseIr = fat - e.despesas - e.folha - inss - iss - iva.cbs - iva.ibs;
    var ir = irMensal(baseIr, fat);
    var impostos = r2(inss + iss + iva.cbs + iva.ibs + ir);
    return {
      regime: 'Pessoa física (CPF)',
      linhas: [
        ['CBS', iva.cbs], ['IBS', iva.ibs], ['ISS fixo', iss],
        ['INSS (20%)', inss], ['Imposto de Renda (carnê-leão)', ir]
      ],
      contribuinteIva: contribuinteIva,
      impostos: impostos,
      custosExtras: 0,
      liquido: r2(fat - e.despesas - e.folha - impostos)
    };
  }

  // ---------- Simples Nacional ----------
  function simplesCom(e, proLabore) {
    var fat = e.faturamento, rbt12 = fat * 12;
    var fatorR = fat > 0 ? (e.folha + proLabore) / fat : 0;
    var anexo = fatorR >= 0.28 ? 'III' : 'V';
    var aliq = aliquotaSimples(anexo === 'III' ? ANEXO_III : ANEXO_V, rbt12);
    if (aliq === null) return null;
    var das = r2(fat * aliq);
    var inssSocio = r2(0.11 * Math.min(proLabore, P.tetoInss));
    var irPro = irMensal(proLabore - inssSocio, proLabore);
    var contador = e.contador || 0;
    var distribuido = fat - e.despesas - e.folha - das - contador - proLabore;
    var impostos = r2(das + inssSocio + irPro);
    return {
      regime: 'Simples Nacional — Anexo ' + anexo,
      anexo: anexo, fatorR: fatorR, aliquota: aliq, proLabore: r2(proLabore),
      linhas: [
        ['DAS (' + (aliq * 100).toFixed(2).replace('.', ',') + '% — inclui ISS, CBS e IBS)', das],
        ['INSS do pró-labore (11%)', inssSocio], ['IR do pró-labore', irPro]
      ],
      distribuido: r2(distribuido),
      alertaLucros: distribuido > P.limiteIsencaoLucros,
      impostos: impostos,
      custosExtras: contador,
      liquido: r2(fat - e.despesas - e.folha - impostos - contador)
    };
  }

  function calcularSimples(e) {
    var minimo = P.salarioMinimo;
    var paraFatorR = Math.max(minimo, Math.ceil((0.28 * e.faturamento - e.folha) * 100) / 100);
    var a = simplesCom(e, paraFatorR);
    var b = simplesCom(e, minimo);
    if (!a && !b) return null;
    if (!a) return b; if (!b) return a;
    return a.liquido >= b.liquido ? a : b;
  }

  // ---------- Lucro Presumido ----------
  function calcularPresumido(e) {
    var fat = e.faturamento, presumido = fat * P.presuncao;
    var irpj = r2(presumido * 0.15 + Math.max(0, presumido - 20000) * 0.10);
    var csll = r2(presumido * 0.09);
    var iva = ivaSaude(fat, e.creditoCbs, e.reducao);
    var iss = r2(fat * (e.issPresumido || 0.03));
    var pro = P.salarioMinimo;
    var inssPatronal = r2(pro * 0.20);
    var inssSocio = r2(pro * 0.11);
    var irPro = irMensal(pro - inssSocio, pro);
    var contador = e.contador || 0;
    var impostos = r2(irpj + csll + iva.cbs + iva.ibs + iss + inssPatronal + inssSocio + irPro);
    var distribuido = fat - e.despesas - e.folha - contador - pro - (irpj + csll + iva.cbs + iva.ibs + iss + inssPatronal);
    return {
      regime: 'Lucro Presumido',
      linhas: [
        ['IRPJ', irpj], ['CSLL', csll], ['CBS', iva.cbs], ['IBS', iva.ibs],
        ['ISS (' + ((e.issPresumido || 0.03) * 100).toString().replace('.', ',') + '%)', iss],
        ['INSS patronal (20% do pró-labore)', inssPatronal], ['INSS do pró-labore (11%)', inssSocio],
        ['IR do pró-labore', irPro]
      ],
      distribuido: r2(distribuido),
      alertaLucros: distribuido > P.limiteIsencaoLucros,
      impostos: impostos,
      custosExtras: contador,
      liquido: r2(fat - e.despesas - e.folha - impostos - contador)
    };
  }

  function comparar(e) {
    var pf = calcularPF(e), sn = calcularSimples(e), lp = calcularPresumido(e);
    var lista = [pf, sn, lp].filter(Boolean);
    var melhor = lista.reduce(function (m, x) { return x.liquido > m.liquido ? x : m; });
    return { pf: pf, simples: sn, presumido: lp, melhor: melhor };
  }

  raiz.DentistaCalc = {
    PARAMS: P, irMensal: irMensal, calcularPF: calcularPF,
    calcularSimples: calcularSimples, calcularPresumido: calcularPresumido, comparar: comparar
  };
})(typeof window !== 'undefined' ? window : globalThis);
