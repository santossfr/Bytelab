/* Bytelab — loja de peças e periféricos (front-end)
 * Sem servidor: os dados ficam no localStorage do navegador, simulando o
 * banco de dados relacional (tabelas usuarios, produtos, pedidos, logs).
 * Requisitos cobertos: RF01 login, RF02 admin altera senha, RF03 CRUD de
 * produtos, RF04 exportação CSV/PDF, RF05 painel (conta, pedidos, histórico),
 * RF06 pagamento (gateway simulado), API de CEP (ViaCEP) e LGPD.
 */
{
/* ---------- utilidades ---------- */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const brl = n => (+n || 0).toLocaleString('pt-BR', {style:'currency', currency:'BRL'});
const dataBR = t => new Date(t).toLocaleDateString('pt-BR');
const horaBR = t => new Date(t).toLocaleString('pt-BR', {dateStyle:'short', timeStyle:'short'});
const so = s => String(s || '').replace(/\D/g, '');
const PIX = 0.05;
const pix = v => v * (1 - PIX);

/* ---------- "banco de dados" ---------- */
const mem = {};
const db = {
  get(k, d){ try { const v = localStorage.getItem('bytelab:' + k); if (v != null) return JSON.parse(v); } catch {} return k in mem ? mem[k] : d; },
  set(k, v){ mem[k] = v; try { localStorage.setItem('bytelab:' + k, JSON.stringify(v)); } catch {} }
};
const T = {
  get usuarios(){ return db.get('usuarios', []); }, set usuarios(v){ db.set('usuarios', v); },
  get produtos(){ return db.get('produtos', []); }, set produtos(v){ db.set('produtos', v); },
  get pedidos(){ return db.get('pedidos', []); },   set pedidos(v){ db.set('pedidos', v); },
  get logs(){ return db.get('logs', []); },         set logs(v){ db.set('logs', v); },
  get carrinho(){ return db.get('carrinho', []); }, set carrinho(v){ db.set('carrinho', v); },
};
const nextId = list => list.reduce((m, x) => Math.max(m, x.id), 0) + 1;

/* ---------- segurança ---------- */
async function hash(usuario, senha){
  const txt = 'bytelab:' + usuario.toLowerCase() + ':' + senha;
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  } catch { // ambiente sem crypto.subtle (ex.: arquivo aberto via http sem TLS)
    let h = 2166136261; for (const c of txt) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return 'fnv' + (h >>> 0).toString(16);
  }
}
const REGRAS = [
  [s => s.length >= 8, 'Pelo menos 8 caracteres'],
  [s => /[A-Z]/.test(s), 'Uma letra maiúscula'],
  [s => /[a-z]/.test(s), 'Uma letra minúscula'],
  [s => /\d/.test(s), 'Um número'],
  [s => /[^A-Za-z0-9]/.test(s), 'Um símbolo (ex.: @ # !)'],
];
const senhaForte = s => REGRAS.every(([f]) => f(s));
const regrasHTML = id => `<div class="meter" aria-hidden="true"><i id="${id}-m"></i></div><ul class="rules" id="${id}-r">${REGRAS.map(r => `<li>${r[1]}</li>`).join('')}</ul>`;
function cpfOk(c){
  c = so(c); if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  for (let t = 9; t < 11; t++){ let s = 0; for (let i = 0; i < t; i++) s += +c[i] * (t + 1 - i); if (((s * 10) % 11) % 10 !== +c[t]) return false; }
  return true;
}
const cpfMask = c => { c = so(c).slice(0, 11); return c.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2'); };
const cpfOculto = c => { c = so(c); return c.length === 11 ? `***.${c.slice(3,6)}.${c.slice(6,9)}-**` : '—'; };
function luhn(n){ n = so(n); let s = 0, d = false; for (let i = n.length - 1; i >= 0; i--){ let x = +n[i]; if (d){ x *= 2; if (x > 9) x -= 9; } s += x; d = !d; } return n.length >= 13 && s % 10 === 0; }

/* ---------- sessão e logs ---------- */
const sessao = () => { const id = db.get('sessao', null); return T.usuarios.find(u => u.id === id) || null; };
const ehAdmin = () => sessao()?.papel === 'admin';
function log(acao, quem){
  const u = quem || sessao()?.usuario || 'visitante';
  const l = T.logs; l.unshift({t: Date.now(), usuario: u, acao}); T.logs = l.slice(0, 500);
}

/* ---------- catálogo ---------- */
const CATS = [
  ['processadores', 'Processadores', 'cpu'], ['placas-de-video', 'Placas de vídeo', 'gpu'],
  ['memorias', 'Memórias', 'ram'], ['armazenamento', 'Armazenamento', 'ssd'],
  ['placas-mae', 'Placas-mãe', 'board'], ['fontes', 'Fontes', 'psu'],
  ['perifericos', 'Periféricos', 'mouse'], ['monitores', 'Monitores', 'monitor'],
];
const catNome = k => (CATS.find(c => c[0] === k) || [, k])[1];
const ICONES = ['cpu','gpu','ram','ssd','board','psu','mouse','keyboard','headset','monitor'];

const SEED_PRODUTOS = [
  // [nome, categoria, marca, preço, preço antigo, estoque, ícone, foto, descrição, especificações]
  ['Processador AMD Ryzen 7 7800X3D, 8 núcleos, 16 threads, AM5','processadores','AMD',2399.9,2899.9,14,'cpu','ryzen-7-7800x3d','Processador com 3D V-Cache, um dos mais rápidos para jogos.','Núcleos: 8\nThreads: 16\nClock máx.: 5,0 GHz\nCache L3: 96 MB\nSoquete: AM5\nTDP: 120 W'],
  ['Processador Intel Core i5-13600K, 14 núcleos, LGA1700','processadores','Intel',1499.9,1699.9,20,'cpu','core-i5-13600k','Ótimo equilíbrio entre jogos e produtividade, com vídeo integrado.','Núcleos: 14 (6P + 8E)\nThreads: 20\nClock máx.: 5,1 GHz\nSoquete: LGA1700\nVídeo integrado: UHD 770'],
  ['Placa de vídeo ASUS ROG Strix GeForce RTX 4090 24 GB GDDR6X','placas-de-video','ASUS',13999.9,15499.9,4,'gpu','rtx-4090-strix','Topo de linha para jogos em 4K com ray tracing e DLSS 3.','Memória: 24 GB GDDR6X\nBarramento: 384 bits\nConectores: 3x DisplayPort, 2x HDMI\nFonte recomendada: 1000 W'],
  ['Placa de vídeo XFX Speedster Radeon RX 6750 XT 12 GB GDDR6','placas-de-video','XFX',2299.9,2599.9,9,'gpu','rx-6750-xt','12 GB de memória para jogar em 1440p com folga.','Memória: 12 GB GDDR6\nBarramento: 192 bits\nConectores: 3x DisplayPort, 1x HDMI\nFonte recomendada: 650 W'],
  ['Placa de vídeo Zotac GeForce RTX 3060 12 GB GDDR6','placas-de-video','Zotac',1799.9,null,3,'gpu','rtx-3060','Modelo compacto com ventoinha blower, ideal para gabinetes menores.','Memória: 12 GB GDDR6\nBarramento: 192 bits\nRefrigeração: blower\nFonte recomendada: 550 W'],
  ['Memória Corsair Vengeance LPX DDR4 16 GB (2x8 GB) 2666 MHz','memorias','Corsair',329.9,379.9,40,'ram','corsair-vengeance-ddr4','Kit dual channel de perfil baixo, compatível com a maioria dos coolers.','Capacidade: 16 GB (2x8)\nFrequência: 2666 MHz\nLatência: CL16\nTensão: 1,2 V'],
  ['Memória Crucial Ballistix Sport DDR4 16 GB (2x8 GB) 2400 MHz','memorias','Crucial',289.9,null,35,'ram','crucial-ballistix-ddr4','Upgrade simples e econômico para plataformas DDR4.','Capacidade: 16 GB (2x8)\nFrequência: 2400 MHz\nLatência: CL16\nTensão: 1,2 V'],
  ['SSD Samsung 980 PRO 1 TB, NVMe M.2 PCIe 4.0','armazenamento','Samsung',549.9,649.9,30,'ssd','samsung-980-pro','Carregamentos rápidos para jogos e sistema.','Capacidade: 1 TB\nInterface: PCIe 4.0 x4\nLeitura: 7000 MB/s\nGravação: 5000 MB/s\nGarantia: 5 anos'],
  ['SSD WD_Black SN850X 8 TB, NVMe M.2 PCIe 4.0','armazenamento','Western Digital',4899.9,null,2,'ssd','wd-black-sn850x','Espaço de sobra para a biblioteca de jogos inteira.','Capacidade: 8 TB\nInterface: PCIe 4.0 x4\nLeitura: 7200 MB/s\nGravação: 6600 MB/s\nGarantia: 5 anos'],
  ['Placa-mãe ASUS ROG Strix Z390-F Gaming, LGA1151, DDR4, ATX','placas-mae','ASUS',1299.9,1499.9,6,'board','rog-strix-z390-f','Placa ATX completa, com dois slots M.2 e áudio SupremeFX.','Chipset: Intel Z390\nFormato: ATX\nSoquete: LGA1151\nMemória: 4x DDR4\nM.2: 2 slots'],
  ['Fonte Corsair CX500, 500 W, 80 Plus Bronze','fontes','Corsair',349.9,null,18,'psu','corsair-cx500','Fonte confiável para PCs de entrada e intermediários.','Potência: 500 W\nCertificação: 80 Plus Bronze\nModular: não\nPFC ativo: sim'],
  ['Mouse gamer Logitech G502 HERO, 25.600 DPI, RGB','perifericos','Logitech',249.9,299.9,25,'mouse','logitech-g502','Sensor HERO de alta precisão e 11 botões programáveis.','Sensor: HERO 25K\nDPI: até 25.600\nBotões: 11 programáveis\nPeso: 121 g, com pesos ajustáveis\nConexão: USB com fio'],
  ['Teclado mecânico Keychron K8 TKL, sem fio','perifericos','Keychron',599.9,null,12,'keyboard','keychron-k8','Teclado compacto sem teclado numérico, com Bluetooth e cabo USB-C.','Layout: TKL (87 teclas), padrão US\nSwitch: Gateron\nConexão: Bluetooth 5.1 e USB-C\nBateria: 4000 mAh'],
  ['Headset Logitech USB com microfone e controle no fio','perifericos','Logitech',189.9,229.9,30,'headset','logitech-headset-usb','Leve e prático para chamadas, aulas e jogos casuais.','Conexão: USB\nMicrofone: com cancelamento de ruído\nControles: volume e mudo no fio\nPeso: 140 g'],
  ['Monitor ASUS ProArt PA246Q 24" IPS, 1920 x 1200','monitores','ASUS',1899.9,2199.9,7,'monitor','asus-proart-pa246q','Cores precisas para edição de foto e vídeo.','Tamanho: 24,1"\nResolução: 1920 x 1200\nPainel: IPS\nTaxa: 60 Hz\nCobertura: 98% Adobe RGB\nEntradas: DisplayPort, HDMI, DVI'],
];

async function semear(){
  if (db.get('versao', 0) >= 2 && T.produtos.length) return;
  const agora = Date.now(), dia = 864e5;
  T.produtos = SEED_PRODUTOS.map((p, i) => ({id: i + 1, nome: p[0], categoria: p[1], marca: p[2], preco: p[3], precoAntigo: p[4], estoque: p[5], icone: p[6], foto: p[7] ? `img/${p[7]}.jpg` : '', descricao: p[8], specs: p[9], publicado: true, criado: agora - 40 * dia}));
  T.carrinho = [];
  T.usuarios = [
    {id: 1, nome: 'Administrador Bytelab', usuario: 'admin', email: 'admin@bytelab.com.br', cpf: '11144477735', papel: 'admin', senha: await hash('admin', 'Admin@123'), criado: agora - 60 * dia, tentativas: 0, bloqueadoAte: 0, consentimento: agora - 60 * dia},
    {id: 2, nome: 'Marina Costa', usuario: 'cliente', email: 'marina@email.com', cpf: '52998224725', papel: 'cliente', senha: await hash('cliente', 'Cliente@123'), criado: agora - 30 * dia, tentativas: 0, bloqueadoAte: 0, consentimento: agora - 30 * dia},
  ];
  const end = {cep: '58000000', rua: 'Rua Duque de Caxias', numero: '120', complemento: '', bairro: 'Centro', cidade: 'João Pessoa', uf: 'PB'};
  const ped = (id, dias, itens, metodo, status) => {
    const sub = itens.reduce((s, [pid, q]) => s + T.produtos[pid - 1].preco * q, 0);
    const desc = metodo === 'pix' ? +(sub * PIX).toFixed(2) : 0, frete = sub >= 1500 ? 0 : 14.9;
    return {id, usuarioId: 2, data: agora - dias * dia, itens: itens.map(([pid, q]) => ({id: pid, nome: T.produtos[pid - 1].nome, preco: T.produtos[pid - 1].preco, qtd: q})), subtotal: sub, desconto: desc, frete, total: +(sub - desc + frete).toFixed(2), metodo, parcelas: metodo === 'cartao' ? 3 : 1, status, endereco: end, transacao: 'TX' + (100000 + id * 7919)};
  };
  T.pedidos = [ped(1001, 21, [[1, 1], [6, 1]], 'pix', 'Entregue'), ped(1002, 9, [[12, 1], [13, 1]], 'cartao', 'Enviado'), ped(1003, 2, [[8, 2]], 'boleto', 'Aguardando pagamento')];
  T.logs = [{t: agora - 60 * dia, usuario: 'sistema', acao: 'Banco de dados inicializado com dados de exemplo'}];
  db.set('versao', 2);
}

/* ---------- API de endereços (ViaCEP) ---------- */
const CEPS_LOCAIS = {
  '58000000': {logradouro: 'Rua Duque de Caxias', bairro: 'Centro', localidade: 'João Pessoa', uf: 'PB'},
  '58109303': {logradouro: 'BR-230, km 14', bairro: 'Morada Nova', localidade: 'Cabedelo', uf: 'PB'},
  '01310100': {logradouro: 'Avenida Paulista', bairro: 'Bela Vista', localidade: 'São Paulo', uf: 'SP'},
  '50030230': {logradouro: 'Avenida Rio Branco', bairro: 'Recife', localidade: 'Recife', uf: 'PE'},
};
async function consultaCEP(cep){
  cep = so(cep);
  if (cep.length !== 8) throw new Error('Digite os 8 números do CEP.');
  try {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 3500);
    const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`, {signal: ctl.signal});
    clearTimeout(tm);
    const j = await r.json();
    if (!j.erro) return j;
  } catch {}
  if (CEPS_LOCAIS[cep]) return CEPS_LOCAIS[cep];
  throw new Error('Não encontramos esse CEP. Preencha o endereço manualmente.');
}
const NE = ['PB','PE','RN','CE','AL','SE','BA','PI','MA'];
const freteDe = (uf, sub) => sub >= 1500 ? 0 : uf === 'PB' ? 14.9 : NE.includes(uf) ? 24.9 : 39.9;
const prazoDe = uf => uf === 'PB' ? '2 a 3 dias úteis' : NE.includes(uf) ? '3 a 5 dias úteis' : '5 a 9 dias úteis';

/* ---------- gateway de pagamento (simulado) ---------- */
function gateway({metodo, valor, cartao}){
  return new Promise(res => setTimeout(() => {
    const tx = 'TX' + Math.floor(Math.random() * 9e8 + 1e8);
    if (metodo === 'cartao'){
      if (so(cartao).endsWith('0002')) return res({ok: false, msg: 'Pagamento recusado pela operadora do cartão. Tente outro cartão ou pague com Pix.'});
      return res({ok: true, status: 'Pago', transacao: tx});
    }
    res({ok: true, status: 'Aguardando pagamento', transacao: tx, valor});
  }, 1100));
}
const codigoPix = p => `00020126580014BR.GOV.BCB.PIX0136bytelab-${p.id}-${p.transacao}5204000053039865406${p.total.toFixed(2)}5802BR5907BYTELAB6011JOAOPESSOA62070503***6304${(p.id * 31 % 9999).toString(16).toUpperCase().padStart(4, '0')}`;
const linhaBoleto = p => { const v = String(Math.round(p.total * 100)).padStart(10, '0'); const n = String(p.id).padStart(6, '0'); return `34191.79001 01043.${n.slice(0,5)}1 ${n.slice(5)}1234.567890 1 ${'9' + '8765'}${v}`; };

/* ---------- estado da interface ---------- */
const ui = {cat: 'todas', ordem: 'relevancia', q: '', cep: '', uf: '', voltar: '', contaAba: 'pedidos', adminAba: 'produtos', adminBusca: '', qtdProduto: 1};

/* ---------- componentes ---------- */
const icone = (nome, cls = 'ic') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${esc(nome)}"/></svg>`;
const STATUS_TAG = {'Aguardando pagamento': 'warn', 'Pago': 'info', 'Enviado': 'info', 'Entregue': 'ok', 'Cancelado': 'bad'};
const tag = s => `<span class="tag ${STATUS_TAG[s] || ''}">${esc(s)}</span>`;
const METODO = {pix: 'Pix', cartao: 'Cartão de crédito', boleto: 'Boleto'};

const FOTOS = SEED_PRODUTOS.map(p => `img/${p[7]}.jpg`);
// mostra a foto do produto; se não tiver foto (ou ela não carregar), mostra o ícone da categoria
const foto = p => p.foto
  ? `<img src="${esc(p.foto)}" alt="${esc(p.nome)}" loading="lazy" data-ic="${esc(p.icone)}">`
  : `<span class="noimg">${icone(p.icone)}</span>`;
document.addEventListener('error', e => {
  const im = e.target;
  if (im.tagName === 'IMG' && im.dataset.ic){ const s = document.createElement('span'); s.className = 'noimg'; s.innerHTML = icone(im.dataset.ic); im.replaceWith(s); }
}, true);

function card(p){
  const off = p.precoAntigo > p.preco ? Math.round((1 - p.preco / p.precoAntigo) * 100) : 0;
  return `<article class="card">
    <a class="thumb" href="#produto-${p.id}" aria-label="${esc(p.nome)}">${foto(p)}${off ? `<span class="off">-${off}%</span>` : ''}</a>
    <div class="info">
      <span class="brand">${esc(p.marca)}</span>
      <a class="name" href="#produto-${p.id}">${esc(p.nome)}</a>
      ${off ? `<s>${brl(p.precoAntigo)}</s>` : ''}
      <strong class="price">${brl(pix(p.preco))}</strong>
      <span class="pix">no Pix, com 5% de desconto</span>
      <span class="inst">ou ${brl(p.preco)} em até 10x de ${brl(p.preco / 10)}</span>
      <button class="btn" data-act="add" data-id="${p.id}" ${p.estoque < 1 ? 'disabled' : ''}>${p.estoque < 1 ? 'Esgotado' : 'Adicionar ao carrinho'}</button>
    </div></article>`;
}

/* ---------- views ---------- */
function vLoja(){
  const q = ui.q.trim().toLowerCase();
  let list = T.produtos.filter(p => p.publicado && (ui.cat === 'todas' || p.categoria === ui.cat) && (!q || (p.nome + ' ' + p.marca + ' ' + catNome(p.categoria)).toLowerCase().includes(q)));
  if (ui.ordem === 'menor') list.sort((a, b) => a.preco - b.preco);
  if (ui.ordem === 'maior') list.sort((a, b) => b.preco - a.preco);
  if (ui.ordem === 'desconto') list.sort((a, b) => ((b.precoAntigo || b.preco) - b.preco) / (b.precoAntigo || b.preco) - ((a.precoAntigo || a.preco) - a.preco) / (a.precoAntigo || a.preco));
  const chips = [['todas', 'Tudo'], ...CATS].map(c => `<button class="chip${ui.cat === c[0] ? ' on' : ''}" data-act="cat" data-cat="${c[0]}" aria-pressed="${ui.cat === c[0]}">${c[1]}</button>`).join('');
  const d = T.produtos.find(p => p.publicado && p.foto && p.precoAntigo) || T.produtos.find(p => p.publicado);
  return `<section class="band hero"><div class="hero-in">
      <div>
        <h1>Peças e periféricos para montar o seu PC</h1>
        <p>Processadores, placas de vídeo, memórias, SSDs e periféricos com envio para todo o Brasil.</p>
        <ul class="perks"><li>5% de desconto no Pix</li><li>Até 10x sem juros</li><li>Frete grátis acima de R$ 1.500</li></ul>
        <a class="btn light" href="#vitrine" data-act="vervitrine">Ver produtos</a>
      </div>
      ${d ? `<a class="feat" href="#produto-${d.id}"><span class="feat-img">${foto(d)}</span><span class="feat-t"><small>Destaque da semana</small><b>${esc(d.nome)}</b><span>${brl(pix(d.preco))} no Pix</span></span></a>` : ''}
    </div></section>
    <section class="band" id="vitrine"><div class="wrap">
      <div class="bar"><div class="chips scroll" role="group" aria-label="Categorias">${chips}</div>
        <label class="sort">Ordenar por <select id="ordem">
          ${[['relevancia','Relevância'],['menor','Menor preço'],['maior','Maior preço'],['desconto','Maior desconto']].map(o => `<option value="${o[0]}" ${ui.ordem === o[0] ? 'selected' : ''}>${o[1]}</option>`).join('')}
        </select></label></div>
      <p class="count">${list.length} ${list.length === 1 ? 'produto' : 'produtos'}${q ? ` para “${esc(ui.q)}”` : ''}${ui.cat !== 'todas' ? ` em ${catNome(ui.cat)}` : ''}. Preços ilustrativos.</p>
      <div class="grid">${list.map(card).join('') || `<div class="empty" style="grid-column:1/-1"><p>Nenhum produto encontrado com esse filtro.</p><button class="btn ghost" data-act="limpar">Ver todos os produtos</button></div>`}</div>
    </div></section>`;
}

function vProduto(id){
  const p = T.produtos.find(x => x.id === id && (x.publicado || ehAdmin()));
  if (!p) return `<section class="band"><div class="page empty"><h2>Produto não encontrado</h2><p>Ele pode ter sido removido da loja.</p><a class="btn" href="#loja">Voltar para a loja</a></div></section>`;
  const specs = String(p.specs || '').split('\n').filter(Boolean).map(l => { const i = l.indexOf(':'); return i > 0 ? [l.slice(0, i), l.slice(i + 1)] : ['', l]; });
  return `<section class="band"><div class="page">
    <p class="crumbs"><a href="#loja">Loja</a> / <a href="#loja" data-act="cat" data-cat="${esc(p.categoria)}">${esc(catNome(p.categoria))}</a></p>
    <div class="pd">
      <div class="thumb big">${foto(p)}</div>
      <div>
        <span class="brand">${esc(p.marca)}</span>
        <h1>${esc(p.nome)}</h1>
        ${!p.publicado ? '<p class="note"><b>Rascunho.</b> Só administradores veem este produto.</p>' : ''}
        <p>${esc(p.descricao)}</p>
        <div class="box" style="margin-top:20px;display:grid;gap:6px">
          ${p.precoAntigo > p.preco ? `<s>${brl(p.precoAntigo)}</s>` : ''}
          <strong class="price">${brl(pix(p.preco))}</strong>
          <span class="pix">no Pix, com 5% de desconto</span>
          <span class="inst">ou ${brl(p.preco)} em até 10x de ${brl(p.preco / 10)} sem juros</span>
          <p class="stock${p.estoque <= 5 ? ' low' : ''}">${p.estoque < 1 ? 'Esgotado' : p.estoque <= 5 ? `Restam só ${p.estoque} unidades` : 'Em estoque'}</p>
          <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:8px">
            <div class="qty"><button data-act="pq" data-d="-1" aria-label="Diminuir">−</button><span id="pq">${ui.qtdProduto}</span><button data-act="pq" data-d="1" aria-label="Aumentar">+</button></div>
            <button class="btn" data-act="add" data-id="${p.id}" data-qtd="1" ${p.estoque < 1 ? 'disabled' : ''}>Adicionar ao carrinho</button>
            <button class="btn ghost" data-act="comprar" data-id="${p.id}" ${p.estoque < 1 ? 'disabled' : ''}>Comprar agora</button>
          </div>
        </div>
        <form class="box" id="fFreteP" style="display:grid;gap:10px">
          <label class="f" for="cepP">Calcular frete e prazo</label>
          <div style="display:flex;gap:8px"><input id="cepP" inputmode="numeric" placeholder="00000-000" value="${esc(ui.cep)}" maxlength="9" data-mask="cep"><button class="btn ghost">Calcular</button></div>
          <p id="freteP" class="pix" aria-live="polite"></p>
        </form>
        <h2 style="font-size:20px;margin-top:26px">Especificações</h2>
        <table class="specs">${specs.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v.trim())}</td></tr>`).join('')}</table>
      </div>
    </div></div></section>`;
}

function itensCarrinho(){
  return T.carrinho.map(c => ({...c, p: T.produtos.find(p => p.id === c.id)})).filter(c => c.p && c.p.publicado);
}
function totais(metodo = 'pix'){
  const itens = itensCarrinho();
  const sub = itens.reduce((s, c) => s + c.p.preco * c.qtd, 0);
  const frete = ui.uf ? freteDe(ui.uf, sub) : null;
  const desconto = metodo === 'pix' ? +(sub * PIX).toFixed(2) : 0;
  return {itens, sub, frete, desconto, total: +(sub - desconto + (frete || 0)).toFixed(2), qtd: itens.reduce((s, c) => s + c.qtd, 0)};
}

function vCarrinho(){
  const t = totais(), tc = totais('cartao');
  if (!t.itens.length) return `<section class="band"><div class="page"><h1>Carrinho</h1><div class="empty"><p>Seu carrinho está vazio.</p><a class="btn" href="#loja">Ver produtos</a></div></div></section>`;
  return `<section class="band"><div class="page"><h1>Carrinho</h1><div class="two">
    <div class="box">${t.itens.map(c => `<div class="item">
      <a class="thumb" href="#produto-${c.p.id}" aria-label="${esc(c.p.nome)}">${foto(c.p)}</a>
      <div><a class="n" href="#produto-${c.p.id}">${esc(c.p.nome)}</a>
        <div class="ctl"><div class="qty"><button data-act="qtd" data-id="${c.p.id}" data-d="-1" aria-label="Diminuir">−</button><span>${c.qtd}</span><button data-act="qtd" data-id="${c.p.id}" data-d="1" aria-label="Aumentar">+</button></div>
        <button class="link" data-act="rm" data-id="${c.p.id}">Remover</button></div></div>
      <div class="p">${brl(c.p.preco * c.qtd)}</div></div>`).join('')}</div>
    <aside class="box sum">
      <h2>Resumo</h2>
      <form id="fFrete" style="display:grid;gap:8px">
        <label class="f" for="cepC">CEP de entrega</label>
        <div style="display:flex;gap:8px"><input id="cepC" inputmode="numeric" placeholder="00000-000" value="${esc(cepFmt(ui.cep))}" maxlength="9" data-mask="cep"><button class="btn ghost">Calcular</button></div>
        <p class="err" id="freteErr"></p>
      </form>
      <div class="l"><span>Subtotal (${t.qtd} ${t.qtd === 1 ? 'item' : 'itens'})</span><span>${brl(t.sub)}</span></div>
      <div class="l"><span>Frete${ui.uf ? ` para ${esc(ui.uf)}` : ''}</span><span>${t.frete == null ? 'Informe o CEP' : t.frete === 0 ? 'Grátis' : brl(t.frete)}</span></div>
      <div class="l"><span>Desconto Pix (5%)</span><span>− ${brl(t.desconto)}</span></div>
      <div class="l tot"><span>Total no Pix</span><span>${brl(t.total)}</span></div>
      <p class="muted">ou ${brl(tc.total)} em até 10x de ${brl(tc.total / 10)} no cartão${ui.uf ? `. Entrega em ${prazoDe(ui.uf)}` : ''}.</p>
      <a class="btn wide" href="#checkout">Ir para o pagamento</a>
      <a class="btn ghost wide" href="#loja">Continuar comprando</a>
    </aside></div></div></section>`;
}
const cepFmt = c => { c = so(c); return c.length > 5 ? c.slice(0, 5) + '-' + c.slice(5, 8) : c; };

function vCheckout(){
  const u = sessao();
  if (!u){ ui.voltar = 'checkout'; return vEntrar('Entre na sua conta para finalizar a compra.'); }
  const t = totais();
  if (!t.itens.length) return vCarrinho();
  const e = u.endereco || {};
  const cep = ui.cep || e.cep || '';
  if (!ui.uf && e.uf) ui.uf = e.uf;
  return `<section class="band"><div class="page"><h1>Pagamento</h1>
  <form id="fCheckout" class="two" novalidate>
    <div>
      <fieldset class="box stackf" style="border:1px solid var(--line);margin:0">
        <h2>Endereço de entrega</h2>
        <div class="row">
          <label class="f">CEP <div style="display:flex;gap:8px"><input name="cep" id="cepK" inputmode="numeric" maxlength="9" data-mask="cep" value="${esc(cepFmt(cep))}" required autocomplete="postal-code"><button type="button" class="btn ghost" data-act="buscacep">Buscar</button></div></label>
          <label class="f">Estado (UF)<input name="uf" maxlength="2" value="${esc(e.uf || ui.uf)}" required autocomplete="address-level1"></label>
        </div>
        <p class="err" id="cepErr"></p>
        <label class="f">Rua<input name="rua" value="${esc(e.rua)}" required autocomplete="address-line1"></label>
        <div class="row">
          <label class="f">Número<input name="numero" value="${esc(e.numero)}" required></label>
          <label class="f">Complemento<input name="complemento" value="${esc(e.complemento)}" placeholder="Opcional"></label>
        </div>
        <div class="row">
          <label class="f">Bairro<input name="bairro" value="${esc(e.bairro)}" required></label>
          <label class="f">Cidade<input name="cidade" value="${esc(e.cidade)}" required autocomplete="address-level2"></label>
        </div>
      </fieldset>
      <fieldset class="box stackf" style="border:1px solid var(--line);margin:18px 0 0">
        <h2>Forma de pagamento</h2>
        <div class="pay" role="radiogroup" aria-label="Forma de pagamento">
          <label><input type="radio" name="metodo" value="pix" checked><b>Pix</b><span>5% de desconto, aprovação na hora</span></label>
          <label><input type="radio" name="metodo" value="cartao"><b>Cartão</b><span>Até 10x sem juros</span></label>
          <label><input type="radio" name="metodo" value="boleto"><b>Boleto</b><span>Compensa em até 3 dias úteis</span></label>
        </div>
        <div id="mCartao" class="stackf" hidden>
          <label class="f">Número do cartão<input name="cartao" inputmode="numeric" data-mask="cartao" maxlength="19" autocomplete="off" placeholder="0000 0000 0000 0000"></label>
          <label class="f">Nome impresso no cartão<input name="titular" autocomplete="off"></label>
          <div class="row">
            <label class="f">Validade<input name="validade" data-mask="validade" maxlength="5" placeholder="MM/AA" autocomplete="off"></label>
            <label class="f">CVV<input name="cvv" inputmode="numeric" maxlength="4" autocomplete="off"></label>
            <label class="f">Parcelas<select name="parcelas" id="parcelas"></select></label>
          </div>
          <p class="note">Ambiente de teste: use <b>4111 1111 1111 1111</b> (aprovado) ou <b>4000 0000 0000 0002</b> (recusado), com qualquer validade futura. Não digite dados de um cartão real.</p>
        </div>
        <p class="note" id="mPix">Depois de confirmar, mostramos o código Pix copia e cola. O pedido é liberado assim que o pagamento cair.</p>
        <p class="note" id="mBoleto" hidden>Depois de confirmar, mostramos a linha digitável do boleto. O pedido é liberado após a compensação.</p>
      </fieldset>
    </div>
    <aside class="box sum" id="resumoK"></aside>
  </form></div></section>`;
}
function resumoCheckout(){
  const f = $('#fCheckout'); if (!f) return;
  const metodo = f.metodo.value, t = totais(metodo);
  $('#mCartao').hidden = metodo !== 'cartao'; $('#mPix').hidden = metodo !== 'pix'; $('#mBoleto').hidden = metodo !== 'boleto';
  const sel = $('#parcelas'), atual = sel.value || '1';
  sel.innerHTML = Array.from({length: 10}, (_, i) => `<option value="${i + 1}" ${String(i + 1) === atual ? 'selected' : ''}>${i + 1}x de ${brl(t.total / (i + 1))}</option>`).join('');
  $('#resumoK').innerHTML = `<h2>Resumo do pedido</h2>
    ${t.itens.map(c => `<div class="l"><span>${c.qtd}x ${esc(c.p.nome)}</span><span>${brl(c.p.preco * c.qtd)}</span></div>`).join('')}
    <div class="l" style="border-top:1px solid var(--line);padding-top:10px"><span>Subtotal</span><span>${brl(t.sub)}</span></div>
    <div class="l"><span>Frete</span><span>${t.frete == null ? 'Informe o CEP' : t.frete === 0 ? 'Grátis' : brl(t.frete)}</span></div>
    ${t.desconto ? `<div class="l"><span>Desconto Pix</span><span>− ${brl(t.desconto)}</span></div>` : ''}
    <div class="l tot"><span>Total</span><span>${brl(t.total)}</span></div>
    ${ui.uf ? `<p class="muted">Entrega em ${prazoDe(ui.uf)} após a confirmação do pagamento.</p>` : ''}
    <p class="err" id="payErr" role="alert"></p>
    <button class="btn wide" id="btnPagar" type="submit">${metodo === 'pix' ? 'Gerar Pix de ' : metodo === 'boleto' ? 'Gerar boleto de ' : 'Pagar '}${brl(t.total)}</button>
    <p class="muted">Seus dados de pagamento vão direto para o gateway. A Bytelab guarda só os 4 últimos números do cartão.</p>`;
}

function vEntrar(msg = ''){
  return `<section class="band"><div class="auth">
    <h1 style="font-size:34px;margin-bottom:8px">Entrar</h1>
    <p style="color:var(--mut);margin-bottom:22px">${esc(msg) || 'Acesse seus pedidos, histórico e dados da conta.'}</p>
    <form id="fLogin" class="box stackf" novalidate>
      <label class="f">Usuário<input name="usuario" autocomplete="username" required></label>
      <label class="f">Senha<input name="senha" type="password" autocomplete="current-password" required></label>
      <p class="err" id="loginErr" role="alert"></p>
      <button class="btn wide">Entrar</button>
      <p style="font-size:14px;color:var(--mut)">Esqueceu a senha? Fale com o suporte: um administrador redefine a senha da sua conta.</p>
    </form>
    <p style="text-align:center;margin:18px 0">Ainda não tem conta? <a href="#cadastro">Criar conta</a></p>
    <p class="note">Contas de teste: <b>admin</b> / <b>Admin@123</b> (administrador) e <b>cliente</b> / <b>Cliente@123</b> (usuário operacional).</p>
  </div></section>`;
}

function vCadastro(){
  return `<section class="band"><div class="auth">
    <h1 style="font-size:34px;margin-bottom:22px">Criar conta</h1>
    <form id="fCadastro" class="box stackf" novalidate>
      <label class="f">Nome completo<input name="nome" autocomplete="name" required></label>
      <div class="row">
        <label class="f">Usuário<input name="usuario" autocomplete="username" required pattern="[a-zA-Z0-9._]{3,20}"></label>
        <label class="f">CPF<input name="cpf" inputmode="numeric" data-mask="cpf" maxlength="14" required></label>
      </div>
      <label class="f">E-mail<input name="email" type="email" autocomplete="email" required></label>
      <label class="f">Senha<input name="senha" type="password" autocomplete="new-password" data-pw="pwC" required></label>
      ${regrasHTML('pwC')}
      <label class="f">Confirmar senha<input name="senha2" type="password" autocomplete="new-password" required></label>
      <label class="check"><input type="checkbox" name="lgpd" required><span>Li e aceito a <button type="button" class="link" data-act="politica" style="padding:0">política de privacidade</button>. Autorizo o uso do meu nome, CPF, e-mail e endereço para processar pedidos e entregas.</span></label>
      <label class="check"><input type="checkbox" name="ofertas"><span>Quero receber ofertas por e-mail (opcional).</span></label>
      <p class="err" id="cadErr" role="alert"></p>
      <button class="btn wide">Criar conta</button>
    </form>
    <p style="text-align:center;margin-top:18px">Já tem conta? <a href="#entrar">Entrar</a></p>
  </div></section>`;
}

function listaPedidos(peds, admin = false){
  if (!peds.length) return `<div class="empty"><p>Nenhum pedido por aqui ainda.</p><a class="btn" href="#loja">Ver produtos</a></div>`;
  return peds.map(p => `<details class="ord"><summary><b>Pedido #${p.id}</b><span style="color:var(--mut)">${dataBR(p.data)}</span>${tag(p.status)}<span class="num">${brl(p.total)}</span></summary>
    <div class="body">
      ${p.itens.map(i => `<div class="sum"><div class="l" style="font-size:14px"><span>${i.qtd}x ${esc(i.nome)}</span><span>${brl(i.preco * i.qtd)}</span></div></div>`).join('')}
      <p>Pagamento: ${METODO[p.metodo]}${p.metodo === 'cartao' ? ` em ${p.parcelas}x${p.final ? `, final ${esc(p.final)}` : ''}` : ''}. Frete: ${p.frete ? brl(p.frete) : 'grátis'}${p.desconto ? `. Desconto: ${brl(p.desconto)}` : ''}.</p>
      <p>Entrega: ${esc(p.endereco.rua)}, ${esc(p.endereco.numero)} ${esc(p.endereco.complemento)}, ${esc(p.endereco.bairro)}, ${esc(p.endereco.cidade)}/${esc(p.endereco.uf)}, CEP ${esc(cepFmt(p.endereco.cep))}</p>
      ${!admin && p.status === 'Aguardando pagamento' ? `<div class="dlg-acts" style="justify-content:flex-start"><button class="btn sm" data-act="verpag" data-id="${p.id}">Ver ${p.metodo === 'pix' ? 'código Pix' : 'boleto'}</button><button class="btn sm ghost" data-act="cancelar" data-id="${p.id}">Cancelar pedido</button></div>` : ''}
    </div></details>`).join('');
}

function vConta(){
  const u = sessao();
  if (!u){ ui.voltar = 'conta'; return vEntrar(); }
  const meus = T.pedidos.filter(p => p.usuarioId === u.id).sort((a, b) => b.data - a.data);
  const gasto = meus.filter(p => p.status !== 'Cancelado').reduce((s, p) => s + p.total, 0);
  const abas = [['pedidos', 'Pedidos e histórico'], ['dados', 'Meus dados'], ['senha', 'Senha'], ['privacidade', 'Privacidade (LGPD)']];
  let corpo = '';
  if (ui.contaAba === 'pedidos') corpo = `<div class="kpis">
      <div class="kpi"><span>Pedidos feitos</span><b>${meus.length}</b></div>
      <div class="kpi"><span>Em andamento</span><b>${meus.filter(p => ['Aguardando pagamento','Pago','Enviado'].includes(p.status)).length}</b></div>
      <div class="kpi"><span>Total em compras</span><b>${brl(gasto)}</b></div></div>${listaPedidos(meus)}`;
  if (ui.contaAba === 'dados') corpo = `<form id="fDados" class="box stackf" style="max-width:620px" novalidate>
      <label class="f">Nome completo<input name="nome" value="${esc(u.nome)}" required></label>
      <label class="f">E-mail<input name="email" type="email" value="${esc(u.email)}" required></label>
      <div class="row"><label class="f">Usuário<input value="${esc(u.usuario)}" disabled></label><label class="f">CPF<input value="${esc(cpfMask(u.cpf))}" disabled></label></div>
      <p class="err" id="dadosErr" role="alert"></p>
      <div><button class="btn">Salvar alterações</button></div></form>`;
  if (ui.contaAba === 'senha') corpo = `<form id="fSenha" class="box stackf" style="max-width:520px" novalidate>
      <label class="f">Senha atual<input name="atual" type="password" autocomplete="current-password" required></label>
      <label class="f">Nova senha<input name="nova" type="password" autocomplete="new-password" data-pw="pwS" required></label>
      ${regrasHTML('pwS')}
      <label class="f">Confirmar nova senha<input name="nova2" type="password" autocomplete="new-password" required></label>
      <p class="err" id="senhaErr" role="alert"></p>
      <div><button class="btn">Alterar senha</button></div></form>`;
  if (ui.contaAba === 'privacidade') corpo = `<div class="box stackf" style="max-width:720px">
      <h2>Seus dados na Bytelab</h2>
      <p>Guardamos nome, usuário, e-mail, CPF, endereço de entrega e histórico de pedidos para processar compras e entregas. Senhas ficam guardadas só como hash (SHA-256), nunca em texto.</p>
      <p style="color:var(--mut);font-size:14px">Consentimento registrado em ${u.consentimento ? horaBR(u.consentimento) : '—'}.</p>
      <div class="dlg-acts" style="justify-content:flex-start"><button class="btn ghost" data-act="meusdados">Ver e copiar meus dados</button>${u.papel !== 'admin' ? '<button class="btn danger" data-act="excluirconta">Excluir minha conta</button>' : ''}</div>
      ${u.papel === 'admin' ? '<p class="note">Contas de administrador não podem ser excluídas por aqui.</p>' : ''}</div>`;
  return `<section class="band"><div class="page">
    <div class="head"><h1 style="margin:0">Olá, ${esc(u.nome.split(' ')[0])}</h1><button class="btn ghost" data-act="sair">Sair da conta</button></div>
    <div class="tabs" role="tablist" style="margin-top:18px">${abas.map(a => `<button role="tab" aria-selected="${ui.contaAba === a[0]}" class="${ui.contaAba === a[0] ? 'on' : ''}" data-act="aba" data-k="contaAba" data-v="${a[0]}">${a[1]}</button>`).join('')}</div>
    ${corpo}</div></section>`;
}

/* ---------- admin ---------- */
function relatorioVendas(){
  const validos = T.pedidos.filter(p => p.status !== 'Cancelado' && p.status !== 'Aguardando pagamento');
  const m = {};
  for (const p of validos) for (const i of p.itens){
    const r = m[i.id] || (m[i.id] = {id: i.id, nome: i.nome, qtd: 0, receita: 0, pedidos: 0});
    r.qtd += i.qtd; r.receita += i.preco * i.qtd; r.pedidos++;
  }
  return Object.values(m).sort((a, b) => b.receita - a.receita);
}
function tabelaExport(k){
  const U = T.usuarios;
  if (k === 'produtos') return {titulo: 'Produtos', head: ['ID','Nome','Categoria','Marca','Preço','Estoque','Status'], rows: T.produtos.map(p => [p.id, p.nome, catNome(p.categoria), p.marca, brl(p.preco), p.estoque, p.publicado ? 'Publicado' : 'Rascunho'])};
  if (k === 'pedidos') return {titulo: 'Pedidos', head: ['Pedido','Data','Cliente','Itens','Pagamento','Total','Status'], rows: T.pedidos.slice().sort((a, b) => b.data - a.data).map(p => [p.id, dataBR(p.data), U.find(u => u.id === p.usuarioId)?.nome || 'Conta excluída', p.itens.reduce((s, i) => s + i.qtd, 0), METODO[p.metodo], brl(p.total), p.status])};
  if (k === 'vendas') return {titulo: 'Histórico de vendas por produto', head: ['ID','Produto','Unidades','Pedidos','Receita'], rows: relatorioVendas().map(r => [r.id, r.nome, r.qtd, r.pedidos, brl(r.receita)])};
  if (k === 'usuarios') return {titulo: 'Usuários', head: ['ID','Nome','Usuário','E-mail','CPF','Perfil','Criado em'], rows: U.map(u => [u.id, u.nome, u.usuario, u.email, cpfOculto(u.cpf), u.papel === 'admin' ? 'Administrador' : 'Operacional', dataBR(u.criado)])};
  return {titulo: 'Logs do sistema', head: ['Data e hora','Usuário','Ação'], rows: T.logs.map(l => [horaBR(l.t), l.usuario, l.acao])};
}
const exportBtns = k => `<button class="btn sm ghost" data-act="csv" data-k="${k}">Exportar CSV</button><button class="btn sm ghost" data-act="pdf" data-k="${k}">Exportar PDF</button>`;

function vAdmin(){
  const u = sessao();
  if (!u){ ui.voltar = 'admin'; return vEntrar('Entre com uma conta de administrador.'); }
  if (u.papel !== 'admin') return `<section class="band"><div class="page empty"><h2>Acesso restrito</h2><p>Esta área é só para administradores.</p><a class="btn" href="#conta">Ir para minha conta</a></div></section>`;
  const P = T.produtos, PED = T.pedidos, U = T.usuarios;
  const receita = PED.filter(p => !['Cancelado','Aguardando pagamento'].includes(p.status)).reduce((s, p) => s + p.total, 0);
  const abas = [['produtos','Produtos'],['pedidos','Pedidos'],['usuarios','Usuários'],['relatorios','Relatórios'],['logs','Logs']];
  let corpo = '';
  if (ui.adminAba === 'produtos'){
    const q = ui.adminBusca.toLowerCase();
    const lista = P.filter(p => !q || p.nome.toLowerCase().includes(q) || p.marca.toLowerCase().includes(q));
    corpo = `<div class="head"><input id="adminBusca" type="search" placeholder="Filtrar produtos" value="${esc(ui.adminBusca)}" style="max-width:320px" aria-label="Filtrar produtos">
      <div class="acts2">${exportBtns('produtos')}<button class="btn sm" data-act="novoprod">Novo produto</button></div></div>
      <div class="scroll"><table class="t stack"><thead><tr><th>Produto</th><th>Categoria</th><th class="num">Preço</th><th class="num">Estoque</th><th>Status</th><th></th></tr></thead><tbody>
      ${lista.map(p => `<tr><td><a class="prow" href="#produto-${p.id}"><span class="mini">${foto(p)}</span>${esc(p.nome)}</a></td><td>${esc(catNome(p.categoria))}</td><td class="num">${brl(p.preco)}</td><td class="num">${p.estoque}</td>
        <td><button class="link" data-act="pub" data-id="${p.id}" style="text-decoration:none;padding:0" aria-label="${p.publicado ? 'Despublicar' : 'Publicar'} ${esc(p.nome)}">${p.publicado ? '<span class="tag ok">Publicado</span>' : '<span class="tag">Rascunho</span>'}</button></td>
        <td class="acts3"><button class="btn sm ghost" data-act="editprod" data-id="${p.id}">Editar</button> <button class="btn sm ghost" data-act="delprod" data-id="${p.id}">Excluir</button></td></tr>`).join('') || '<tr><td colspan="6">Nenhum produto encontrado.</td></tr>'}
      </tbody></table></div><p class="pix" style="margin-top:10px">Toque no status para publicar ou tirar o produto da loja.</p>`;
  }
  if (ui.adminAba === 'pedidos') corpo = `<div class="head"><h2>Pedidos</h2><div class="acts2">${exportBtns('pedidos')}</div></div>
    <div class="scroll"><table class="t stack"><thead><tr><th>Pedido</th><th>Data</th><th>Cliente</th><th>Pagamento</th><th class="num">Total</th><th>Status</th></tr></thead><tbody>
    ${PED.slice().sort((a, b) => b.data - a.data).map(p => `<tr><td>#${p.id}</td><td>${dataBR(p.data)}</td><td>${esc(U.find(x => x.id === p.usuarioId)?.nome || 'Conta excluída')}</td><td>${METODO[p.metodo]}</td><td class="num">${brl(p.total)}</td>
      <td><select data-status="${p.id}" aria-label="Status do pedido ${p.id}">${['Aguardando pagamento','Pago','Enviado','Entregue','Cancelado'].map(s => `<option ${s === p.status ? 'selected' : ''}>${s}</option>`).join('')}</select></td></tr>`).join('')}
    </tbody></table></div>`;
  if (ui.adminAba === 'usuarios') corpo = `<div class="head"><h2>Usuários</h2><div class="acts2">${exportBtns('usuarios')}</div></div>
    <div class="scroll"><table class="t stack"><thead><tr><th>Nome</th><th>Usuário</th><th>E-mail</th><th>CPF</th><th>Perfil</th><th></th></tr></thead><tbody>
    ${U.map(x => `<tr><td>${esc(x.nome)}</td><td>${esc(x.usuario)}</td><td>${esc(x.email)}</td><td>${cpfOculto(x.cpf)}</td><td>${x.papel === 'admin' ? '<span class="tag info">Administrador</span>' : '<span class="tag">Operacional</span>'}${x.bloqueadoAte > Date.now() ? ' <span class="tag bad">Bloqueado</span>' : ''}</td>
      <td class="acts3">${x.bloqueadoAte > Date.now() ? `<button class="btn sm ghost" data-act="desbloq" data-id="${x.id}">Desbloquear</button> ` : ''}<button class="btn sm ghost" data-act="resetsenha" data-id="${x.id}">Alterar senha</button></td></tr>`).join('')}
    </tbody></table></div><p class="pix" style="margin-top:10px">O CPF aparece mascarado para proteger o titular (LGPD).</p>`;
  if (ui.adminAba === 'relatorios'){
    const r = relatorioVendas(), porCat = {};
    for (const x of r){ const c = P.find(p => p.id === x.id)?.categoria || 'outros'; porCat[c] = (porCat[c] || 0) + x.receita; }
    const max = Math.max(1, ...Object.values(porCat));
    corpo = `<div class="box"><h2>Receita por categoria</h2><div class="bars">${Object.entries(porCat).sort((a, b) => b[1] - a[1]).map(([c, v]) => `<div class="b"><span>${esc(catNome(c))}</span><div class="track"><i style="width:${(v / max * 100).toFixed(1)}%"></i></div><span class="v">${brl(v)}</span></div>`).join('') || '<p>Sem vendas confirmadas ainda.</p>'}</div></div>
      <div class="box"><div class="head"><h2 style="margin:0">Histórico de vendas por produto</h2><div class="acts2">${exportBtns('vendas')}</div></div>
      <div class="scroll"><table class="t stack"><thead><tr><th>Produto</th><th class="num">Unidades</th><th class="num">Pedidos</th><th class="num">Receita</th></tr></thead><tbody>
      ${r.map(x => `<tr><td>${esc(x.nome)}</td><td class="num">${x.qtd}</td><td class="num">${x.pedidos}</td><td class="num">${brl(x.receita)}</td></tr>`).join('') || '<tr><td colspan="4">Sem vendas confirmadas ainda.</td></tr>'}
      </tbody></table></div><p class="pix" style="margin-top:10px">Conta pedidos pagos, enviados e entregues.</p></div>`;
  }
  if (ui.adminAba === 'logs') corpo = `<div class="head"><h2>Logs do sistema</h2><div class="acts2">${exportBtns('logs')}</div></div>
    <ul class="logs">${T.logs.slice(0, 150).map(l => `<li><time>${horaBR(l.t)}</time><b>${esc(l.usuario)}</b><span>${esc(l.acao)}</span></li>`).join('')}</ul>`;
  return `<section class="band"><div class="page">
    <h1>Painel do administrador</h1>
    <div class="kpis">
      <div class="kpi"><span>Receita confirmada</span><b>${brl(receita)}</b></div>
      <div class="kpi"><span>Pedidos</span><b>${PED.length}</b></div>
      <div class="kpi"><span>Aguardando pagamento</span><b>${PED.filter(p => p.status === 'Aguardando pagamento').length}</b></div>
      <div class="kpi"><span>Produtos publicados</span><b>${P.filter(p => p.publicado).length} de ${P.length}</b></div>
    </div>
    <div class="tabs" role="tablist">${abas.map(a => `<button role="tab" aria-selected="${ui.adminAba === a[0]}" class="${ui.adminAba === a[0] ? 'on' : ''}" data-act="aba" data-k="adminAba" data-v="${a[0]}">${a[1]}</button>`).join('')}</div>
    ${corpo}</div></section>`;
}

function formProduto(p){
  p = p || {nome: '', categoria: 'processadores', marca: '', preco: '', precoAntigo: '', estoque: 0, icone: 'cpu', foto: '', descricao: '', specs: '', publicado: false};
  return `<h2 id="dlgTitle">${p.id ? 'Editar produto' : 'Novo produto'}</h2>
  <form id="fProduto" class="stackf" novalidate data-id="${p.id || ''}">
    <label class="f">Nome<input name="nome" value="${esc(p.nome)}" required></label>
    <div class="row">
      <label class="f">Categoria<select name="categoria">${CATS.map(c => `<option value="${c[0]}" ${c[0] === p.categoria ? 'selected' : ''}>${c[1]}</option>`).join('')}</select></label>
      <label class="f">Marca<input name="marca" value="${esc(p.marca)}" required></label>
    </div>
    <div class="row">
      <label class="f">Preço (R$)<input name="preco" inputmode="decimal" value="${esc(p.preco)}" required></label>
      <label class="f">Preço antigo<input name="precoAntigo" inputmode="decimal" value="${esc(p.precoAntigo || '')}" placeholder="Opcional"></label>
      <label class="f">Estoque<input name="estoque" type="number" min="0" value="${esc(p.estoque)}" required></label>
    </div>
    <div class="row">
      <label class="f">Foto<select name="foto"><option value="">Sem foto (usa o ícone)</option>${[...new Set([...FOTOS, p.foto].filter(Boolean))].map(f => `<option value="${esc(f)}" ${f === p.foto ? 'selected' : ''}>${esc(f.replace('img/', ''))}</option>`).join('')}</select></label>
      <label class="f">Ícone<select name="icone">${ICONES.map(i => `<option ${i === p.icone ? 'selected' : ''}>${i}</option>`).join('')}</select></label>
    </div>
    <label class="f">Ou endereço de uma imagem<input name="fotoUrl" placeholder="https://… ou img/arquivo.jpg" value=""></label>
    <label class="f">Descrição<textarea name="descricao">${esc(p.descricao)}</textarea></label>
    <label class="f">Especificações (uma por linha, no formato Nome: valor)<textarea name="specs">${esc(p.specs)}</textarea></label>
    <label class="check"><input type="checkbox" name="publicado" ${p.publicado ? 'checked' : ''}><span>Publicar na loja</span></label>
    <p class="err" id="prodErr" role="alert"></p>
    <div class="dlg-acts"><button type="button" class="btn ghost" data-act="fechar">Cancelar</button><button class="btn">${p.id ? 'Salvar produto' : 'Criar produto'}</button></div>
  </form>`;
}

/* ---------- exportação (RF04) ---------- */
function baixar(nome, blob){
  try {
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = nome; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  } catch {}
}
function gerarCSV({head, rows}){
  const cel = v => { v = String(v ?? ''); return /[;"\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return [head, ...rows].map(r => r.map(cel).join(';')).join('\r\n');
}
function gerarPDF({titulo, head, rows}){
  const W = 842, H = 595, M = 36;
  const peso = head.map((h, i) => Math.max(String(h).length + 2, Math.min(42, Math.max(0, ...rows.map(r => String(r[i] ?? '').length)) + 2)));
  const soma = peso.reduce((a, b) => a + b, 0), larg = peso.map(w => w / soma * (W - 2 * M));
  const xs = larg.map((_, i) => M + larg.slice(0, i).reduce((a, b) => a + b, 0));
  const limpa = s => String(s ?? '').replace(/[–—]/g, '-').replace(/ | /g, ' ').replace(/[^\x20-\xff]/g, '?');
  const corta = (s, i) => { const maxC = Math.max(4, Math.floor(larg[i] / 4.9)); s = limpa(s); return s.length > maxC ? s.slice(0, maxC - 1) + '...' : s; };
  const str = s => '(' + s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)') + ')';
  const txt = (x, y, s, size, bold) => `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td ${str(s)} Tj ET\n`;
  const paginas = []; let ops = '', y = 0;
  const cabec = () => { ops += head.map((h, i) => txt(xs[i], y, corta(h, i), 9, true)).join(''); ops += `0.6 w ${M} ${y - 5} m ${W - M} ${y - 5} l S\n`; y -= 18; };
  const nova = () => { if (ops) paginas.push(ops); ops = ''; y = H - M - 10; ops += txt(M, y, limpa('Bytelab - ' + titulo), 16, true); y -= 16; ops += txt(M, y, limpa('Gerado em ' + horaBR(Date.now()) + ' - ' + rows.length + ' registros'), 9); y -= 26; cabec(); };
  nova();
  for (const r of rows){ if (y < M + 10) nova(); ops += r.map((v, i) => txt(xs[i], y, corta(v, i), 9)).join(''); y -= 15; }
  paginas.push(ops);
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
  const kids = [];
  for (const c of paginas){
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${objs.length + 2} 0 R >>`);
    kids.push(`${objs.length} 0 R`);
    objs.push(`<< /Length ${c.length} >>\nstream\n${c}endstream`);
  }
  objs[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const bytes = new Uint8Array(out.length); for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255;
  return new Blob([bytes], {type: 'application/pdf'});
}
function exportar(k, tipo){
  const t = tabelaExport(k), nome = `bytelab-${k}-${new Date().toISOString().slice(0, 10)}`;
  log(`Exportou ${t.titulo.toLowerCase()} em ${tipo.toUpperCase()}`);
  if (tipo === 'pdf'){
    baixar(nome + '.pdf', gerarPDF(t));
    toast('PDF gerado. Se o download não começar, abra o site pelo arquivo index.html no seu computador.');
  } else {
    const csv = gerarCSV(t);
    baixar(nome + '.csv', new Blob(['﻿' + csv], {type: 'text/csv;charset=utf-8'}));
    modal(`<h2 id="dlgTitle">${esc(t.titulo)} em CSV</h2><p style="color:var(--mut);font-size:14px">O download começou. Se ele estiver bloqueado aqui, copie o conteúdo e cole num arquivo .csv ou no Excel.</p><textarea readonly rows="8" id="csvTxt" style="font:13px ui-monospace,monospace">${esc(csv)}</textarea><div class="dlg-acts"><button class="btn ghost" data-act="fechar">Fechar</button><button class="btn" data-act="copiar" data-from="csvTxt">Copiar CSV</button></div>`);
  }
}

/* ---------- diálogo e aviso ---------- */
const dlg = $('#dlg'), dlgBody = $('#dlgBody');
let aoConfirmar = null;
function modal(html){ dlgBody.innerHTML = html; try { if (!dlg.open) dlg.showModal(); } catch { dlg.setAttribute('open', ''); } setTimeout(() => dlgBody.querySelector('input,textarea,select,button.btn:not(.ghost)')?.focus(), 30); }
function fechar(){ aoConfirmar = null; try { dlg.close(); } catch { dlg.removeAttribute('open'); } }
function confirmar(titulo, texto, rotulo, fn, perigo = true){
  modal(`<h2 id="dlgTitle">${esc(titulo)}</h2><p>${esc(texto)}</p><div class="dlg-acts"><button class="btn ghost" data-act="fechar">Cancelar</button><button class="btn ${perigo ? 'danger' : ''}" data-act="ok">${esc(rotulo)}</button></div>`);
  aoConfirmar = fn;
}
let tmToast;
function toast(msg){ const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(tmToast); tmToast = setTimeout(() => t.classList.remove('show'), 3200); }

function telaPagamento(p){
  const pixC = p.metodo === 'pix';
  modal(`<h2 id="dlgTitle">${pixC ? 'Pague com Pix' : 'Boleto gerado'}</h2>
    <p>Pedido #${p.id}, total de <b>${brl(p.total)}</b>. ${pixC ? 'Copie o código e pague no app do seu banco. O código vale por 30 minutos.' : 'Pague em qualquer banco ou lotérica até ' + dataBR(p.data + 3 * 864e5) + '.'}</p>
    <div class="code" id="codPag">${esc(pixC ? codigoPix(p) : linhaBoleto(p))}</div>
    <p class="note">Gateway em modo de teste: use o botão abaixo para simular a confirmação do banco.</p>
    <div class="dlg-acts"><button class="btn ghost" data-act="copiar" data-from="codPag">Copiar código</button><button class="btn" data-act="simularpag" data-id="${p.id}">Simular pagamento confirmado</button></div>`);
}

/* ---------- carrinho ---------- */
function addCarrinho(id, qtd = 1){
  const p = T.produtos.find(x => x.id === id); if (!p || p.estoque < 1) return;
  const c = T.carrinho, it = c.find(x => x.id === id);
  const antes = it ? it.qtd : 0, novo = Math.min(p.estoque, antes + qtd);
  if (it) it.qtd = novo; else c.push({id, qtd: novo});
  T.carrinho = c; badge();
  toast(novo === antes ? 'Você já tem todo o estoque deste produto no carrinho.' : novo < antes + qtd ? `Adicionamos ${novo - antes}: é o que temos em estoque.` : 'Adicionado ao carrinho.');
}
function badge(){ $('#badge').textContent = T.carrinho.reduce((s, c) => s + c.qtd, 0); }

/* ---------- roteamento ---------- */
function render(){
  const h = location.hash.slice(1) || 'loja';
  let html;
  if (h.startsWith('produto-')) html = vProduto(+h.slice(8));
  else html = ({loja: vLoja, carrinho: vCarrinho, checkout: vCheckout, entrar: () => vEntrar(), cadastro: vCadastro, conta: vConta, admin: vAdmin}[h] || vLoja)();
  $('#app').innerHTML = html;
  if (h === 'checkout') resumoCheckout();
  const u = sessao();
  $('#navConta').innerHTML = `${icone('user')}<span>${u ? esc(u.nome.split(' ')[0]) : 'Entrar'}</span>`;
  $('#navConta').href = u ? '#conta' : '#entrar';
  $('#navAdmin').hidden = !(u && u.papel === 'admin');
  badge();
}
let ultimaRota = '';
window.addEventListener('hashchange', () => {
  const h = location.hash.slice(1);
  if (!h.startsWith('produto-')) ui.qtdProduto = 1;
  render();
  if (h !== ultimaRota) window.scrollTo(0, 0);
  ultimaRota = h;
});
const ir = r => { if (location.hash.slice(1) === r) render(); else location.hash = r; };

/* ---------- máscaras e validação ao digitar ---------- */
document.addEventListener('input', e => {
  const el = e.target, m = el.dataset?.mask;
  if (m === 'cpf') el.value = cpfMask(el.value);
  if (m === 'cep') el.value = cepFmt(el.value);
  if (m === 'cartao') el.value = so(el.value).slice(0, 16).replace(/(\d{4})(?=\d)/g, '$1 ');
  if (m === 'validade'){ const v = so(el.value).slice(0, 4); el.value = v.length > 2 ? v.slice(0, 2) + '/' + v.slice(2) : v; }
  if (el.dataset?.pw){
    const id = el.dataset.pw, ok = REGRAS.map(([f]) => f(el.value)), n = ok.filter(Boolean).length;
    $$(`#${id}-r li`).forEach((li, i) => li.classList.toggle('ok', ok[i]));
    const bar = $(`#${id}-m`); bar.style.width = (n / REGRAS.length * 100) + '%'; bar.style.background = n === REGRAS.length ? 'var(--ok)' : n >= 3 ? 'var(--cu)' : 'var(--bad)';
  }
  if (el.name === 'uf' && el.form?.id === 'fCheckout'){ ui.uf = el.value.trim().toUpperCase(); resumoCheckout(); }
  if (el.id === 'adminBusca'){ ui.adminBusca = el.value; const pos = el.selectionStart; render(); const n = $('#adminBusca'); n.focus(); n.setSelectionRange(pos, pos); }
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.id === 'ordem'){ ui.ordem = el.value; render(); $('#ordem')?.focus(); }
  if (el.name === 'metodo' || el.name === 'parcelas') resumoCheckout();
  if (el.dataset?.status){
    const id = +el.dataset.status, ped = T.pedidos, p = ped.find(x => x.id === id), antes = p.status;
    if (el.value === 'Cancelado' && antes !== 'Cancelado') devolverEstoque(p);
    p.status = el.value; T.pedidos = ped; log(`Pedido #${id}: status de "${antes}" para "${el.value}"`); toast(`Pedido #${id} agora está como ${el.value}.`); render();
  }
});
function devolverEstoque(p){ const pr = T.produtos; for (const i of p.itens){ const x = pr.find(q => q.id === i.id); if (x) x.estoque += i.qtd; } T.produtos = pr; }

/* ---------- cliques ---------- */
function acao(el){
  const a = el.dataset.act, id = +el.dataset.id;
  if (a === 'vervitrine'){ $('#vitrine')?.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'}); return; }
  if (a === 'cat'){ ui.cat = el.dataset.cat; ui.q = ''; $('#q').value = ''; ir('loja'); setTimeout(() => $('#vitrine')?.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'}), 30); return; }
  if (a === 'limpar'){ ui.cat = 'todas'; ui.q = ''; $('#q').value = ''; render(); return; }
  if (a === 'add'){ addCarrinho(id, el.dataset.qtd ? ui.qtdProduto : 1); return; }
  if (a === 'comprar'){ addCarrinho(id, ui.qtdProduto); ir('carrinho'); return; }
  if (a === 'pq'){ const p = T.produtos.find(x => x.id === +location.hash.slice(9)); ui.qtdProduto = Math.max(1, Math.min(p?.estoque || 1, ui.qtdProduto + +el.dataset.d)); $('#pq').textContent = ui.qtdProduto; return; }
  if (a === 'qtd'){ const c = T.carrinho, it = c.find(x => x.id === id), p = T.produtos.find(x => x.id === id); it.qtd = Math.max(1, Math.min(p.estoque, it.qtd + +el.dataset.d)); T.carrinho = c; render(); return; }
  if (a === 'rm'){ T.carrinho = T.carrinho.filter(x => x.id !== id); render(); toast('Produto removido do carrinho.'); return; }
  if (a === 'aba'){ ui[el.dataset.k] = el.dataset.v; render(); return; }
  if (a === 'fechar'){ fechar(); return; }
  if (a === 'ok'){ const f = aoConfirmar; fechar(); f && f(); return; }
  if (a === 'copiar'){
    const src = document.getElementById(el.dataset.from), txt = src.value ?? src.textContent;
    navigator.clipboard?.writeText(txt).then(() => toast('Copiado.'), () => { if (src.select) src.select(); toast('Selecione o texto e copie com Ctrl+C.'); }) ?? toast('Selecione o texto e copie com Ctrl+C.');
    return;
  }
  if (a === 'sair'){ log('Saiu da conta'); db.set('sessao', null); toast('Você saiu da conta.'); ir('loja'); return; }
  if (a === 'politica'){ modal(`<h2 id="dlgTitle">Política de privacidade</h2><p>A Bytelab coleta nome, usuário, e-mail, CPF e endereço para criar sua conta, emitir nota fiscal e entregar seus pedidos. Não vendemos seus dados. Senhas são guardadas como hash. Pela LGPD, você pode ver, corrigir, copiar ou excluir seus dados a qualquer momento em Minha conta, aba Privacidade.</p><div class="dlg-acts"><button class="btn" data-act="fechar">Entendi</button></div>`); return; }
  if (a === 'buscacep'){ preencherCEP(); return; }
  if (a === 'verpag'){ telaPagamento(T.pedidos.find(p => p.id === id)); return; }
  if (a === 'simularpag'){ const ped = T.pedidos, p = ped.find(x => x.id === id); p.status = 'Pago'; T.pedidos = ped; log(`Pagamento do pedido #${id} confirmado pelo gateway`, 'gateway'); fechar(); toast(`Pagamento do pedido #${id} confirmado.`); render(); return; }
  if (a === 'cancelar'){ confirmar(`Cancelar o pedido #${id}?`, 'Os produtos voltam para o estoque e o código de pagamento deixa de valer.', 'Cancelar pedido', () => { const ped = T.pedidos, p = ped.find(x => x.id === id); devolverEstoque(p); p.status = 'Cancelado'; T.pedidos = ped; log(`Cancelou o pedido #${id}`); toast('Pedido cancelado.'); render(); }); return; }
  if (a === 'meusdados'){
    const u = sessao(), {senha, tentativas, bloqueadoAte, ...dados} = u;
    const json = JSON.stringify({...dados, pedidos: T.pedidos.filter(p => p.usuarioId === u.id)}, null, 2);
    modal(`<h2 id="dlgTitle">Seus dados</h2><p style="font-size:14px;color:var(--mut)">Tudo o que a Bytelab guarda sobre você, em JSON. A senha não aparece porque só guardamos o hash.</p><textarea readonly rows="10" id="jsonTxt" style="font:13px ui-monospace,monospace">${esc(json)}</textarea><div class="dlg-acts"><button class="btn ghost" data-act="fechar">Fechar</button><button class="btn" data-act="copiar" data-from="jsonTxt">Copiar dados</button></div>`);
    return;
  }
  if (a === 'excluirconta'){ const u = sessao(); confirmar('Excluir sua conta?', 'Apagamos seu nome, e-mail, CPF e endereço. Os pedidos continuam no histórico da loja sem identificar você. Isso não pode ser desfeito.', 'Excluir conta', () => { T.usuarios = T.usuarios.filter(x => x.id !== u.id); T.pedidos = T.pedidos.map(p => p.usuarioId === u.id ? {...p, usuarioId: 0, endereco: {cep: '', rua: 'Removido (LGPD)', numero: '', complemento: '', bairro: '', cidade: '', uf: ''}} : p); log(`Conta "${u.usuario}" excluída a pedido do titular`, 'sistema'); db.set('sessao', null); toast('Sua conta foi excluída.'); ir('loja'); }); return; }
  /* admin */
  if (!ehAdmin()) return;
  if (a === 'novoprod'){ modal(formProduto()); return; }
  if (a === 'editprod'){ modal(formProduto(T.produtos.find(p => p.id === id))); return; }
  if (a === 'delprod'){ const p = T.produtos.find(x => x.id === id); confirmar('Excluir produto?', `"${p.nome}" sai da loja e dos carrinhos. Pedidos já feitos não mudam.`, 'Excluir produto', () => { T.produtos = T.produtos.filter(x => x.id !== id); T.carrinho = T.carrinho.filter(x => x.id !== id); log(`Excluiu o produto #${id} (${p.nome})`); toast('Produto excluído.'); render(); }); return; }
  if (a === 'pub'){ const pr = T.produtos, p = pr.find(x => x.id === id); p.publicado = !p.publicado; T.produtos = pr; log(`${p.publicado ? 'Publicou' : 'Despublicou'} o produto #${id}`); toast(p.publicado ? 'Produto publicado na loja.' : 'Produto tirado da loja.'); render(); return; }
  if (a === 'desbloq'){ const us = T.usuarios, x = us.find(u => u.id === id); x.bloqueadoAte = 0; x.tentativas = 0; T.usuarios = us; log(`Desbloqueou o usuário "${x.usuario}"`); render(); return; }
  if (a === 'resetsenha'){ const x = T.usuarios.find(u => u.id === id); modal(`<h2 id="dlgTitle">Alterar senha de ${esc(x.nome)}</h2><form id="fReset" class="stackf" data-id="${x.id}" novalidate><label class="f">Nova senha<input name="nova" type="password" autocomplete="new-password" data-pw="pwR" required></label>${regrasHTML('pwR')}<label class="f">Confirmar nova senha<input name="nova2" type="password" autocomplete="new-password" required></label><p class="err" id="resetErr" role="alert"></p><div class="dlg-acts"><button type="button" class="btn ghost" data-act="fechar">Cancelar</button><button class="btn">Alterar senha</button></div></form>`); return; }
  if (a === 'csv' || a === 'pdf'){ exportar(el.dataset.k, a); return; }
}
document.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (el){ if (el.tagName === 'A') e.preventDefault(); acao(el); } });
dlg.addEventListener('close', () => { aoConfirmar = null; });

/* ---------- CEP ---------- */
async function preencherCEP(){
  const f = $('#fCheckout'), err = $('#cepErr'); err.textContent = 'Consultando…';
  try {
    const r = await consultaCEP(f.cep.value);
    f.rua.value = r.logradouro || f.rua.value; f.bairro.value = r.bairro || f.bairro.value; f.cidade.value = r.localidade; f.uf.value = r.uf;
    ui.cep = so(f.cep.value); ui.uf = r.uf; err.textContent = ''; resumoCheckout(); f.numero.focus();
  } catch (x){ err.textContent = x.message; }
}

/* ---------- formulários ---------- */
document.addEventListener('submit', async e => {
  const f = e.target; e.preventDefault();
  const v = Object.fromEntries(new FormData(f));
  if (f.id === 'busca'){ ui.q = $('#q').value; ui.cat = 'todas'; ir('loja'); setTimeout(() => $('#vitrine')?.scrollIntoView(), 30); return; }

  if (f.id === 'fFrete' || f.id === 'fFreteP'){
    const input = f.querySelector('input'), out = $('#freteErr') || $('#freteP');
    out.textContent = 'Consultando…';
    try {
      const r = await consultaCEP(input.value); ui.cep = so(input.value); ui.uf = r.uf;
      if (f.id === 'fFrete') render();
      else { const p = T.produtos.find(x => x.id === +location.hash.slice(9)); const fr = freteDe(r.uf, p.preco * ui.qtdProduto); out.textContent = `${r.localidade}/${r.uf}: ${fr ? brl(fr) : 'frete grátis'}, entrega em ${prazoDe(r.uf)}.`; }
    } catch (x){ out.textContent = x.message; }
    return;
  }

  if (f.id === 'fLogin'){
    const err = $('#loginErr'), us = T.usuarios, u = us.find(x => x.usuario.toLowerCase() === String(v.usuario).trim().toLowerCase());
    if (!v.usuario || !v.senha){ err.textContent = 'Preencha usuário e senha.'; return; }
    if (u && u.bloqueadoAte > Date.now()){ err.textContent = `Conta bloqueada por excesso de tentativas. Tente de novo em ${Math.ceil((u.bloqueadoAte - Date.now()) / 1000)} segundos.`; return; }
    if (!u || u.senha !== await hash(u.usuario, v.senha)){
      if (u){ u.tentativas = (u.tentativas || 0) + 1; if (u.tentativas >= 5){ u.bloqueadoAte = Date.now() + 60e3; u.tentativas = 0; log('Conta bloqueada por 1 minuto após 5 senhas erradas', u.usuario); } T.usuarios = us; }
      log(`Tentativa de login sem sucesso (${String(v.usuario).slice(0, 30)})`, 'visitante');
      err.textContent = 'Usuário ou senha incorretos.'; return;
    }
    u.tentativas = 0; T.usuarios = us; db.set('sessao', u.id); log('Entrou no sistema', u.usuario);
    toast(`Bem-vindo, ${u.nome.split(' ')[0]}.`);
    const destino = ui.voltar || (u.papel === 'admin' ? 'admin' : 'conta'); ui.voltar = ''; ir(destino); return;
  }

  if (f.id === 'fCadastro'){
    const err = $('#cadErr'), us = T.usuarios, usuario = String(v.usuario).trim();
    const falha = !v.nome.trim() ? 'Informe seu nome completo.'
      : !/^[a-zA-Z0-9._]{3,20}$/.test(usuario) ? 'O usuário deve ter de 3 a 20 letras, números, ponto ou sublinhado.'
      : us.some(x => x.usuario.toLowerCase() === usuario.toLowerCase()) ? 'Esse usuário já existe. Escolha outro.'
      : !cpfOk(v.cpf) ? 'CPF inválido. Confira os números.'
      : us.some(x => x.cpf === so(v.cpf)) ? 'Já existe uma conta com esse CPF.'
      : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email) ? 'Informe um e-mail válido.'
      : !senhaForte(v.senha) ? 'A senha não cumpre todos os requisitos de segurança.'
      : v.senha !== v.senha2 ? 'As senhas não são iguais.'
      : !v.lgpd ? 'Para criar a conta, aceite a política de privacidade.' : '';
    if (falha){ err.textContent = falha; return; }
    const u = {id: nextId(us), nome: v.nome.trim(), usuario, email: v.email.trim(), cpf: so(v.cpf), papel: 'cliente', senha: await hash(usuario, v.senha), criado: Date.now(), tentativas: 0, bloqueadoAte: 0, consentimento: Date.now(), ofertas: !!v.ofertas};
    us.push(u); T.usuarios = us; db.set('sessao', u.id); log('Criou uma conta e aceitou a política de privacidade', usuario);
    toast('Conta criada.'); const destino = ui.voltar || 'conta'; ui.voltar = ''; ir(destino); return;
  }

  if (f.id === 'fDados'){
    const err = $('#dadosErr');
    if (!v.nome.trim()) { err.textContent = 'Informe seu nome.'; return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) { err.textContent = 'Informe um e-mail válido.'; return; }
    const us = T.usuarios, u = us.find(x => x.id === sessao().id); u.nome = v.nome.trim(); u.email = v.email.trim(); T.usuarios = us;
    log('Atualizou os dados da conta'); toast('Dados salvos.'); render(); return;
  }

  if (f.id === 'fSenha' || f.id === 'fReset'){
    const err = $(f.id === 'fSenha' ? '#senhaErr' : '#resetErr'), us = T.usuarios;
    const u = us.find(x => x.id === (f.id === 'fSenha' ? sessao().id : +f.dataset.id));
    if (f.id === 'fSenha' && u.senha !== await hash(u.usuario, v.atual)){ err.textContent = 'A senha atual está incorreta.'; return; }
    if (!senhaForte(v.nova)){ err.textContent = 'A nova senha não cumpre todos os requisitos de segurança.'; return; }
    if (v.nova !== v.nova2){ err.textContent = 'As senhas não são iguais.'; return; }
    u.senha = await hash(u.usuario, v.nova); u.tentativas = 0; u.bloqueadoAte = 0; T.usuarios = us;
    log(f.id === 'fSenha' ? 'Alterou a própria senha' : `Alterou a senha do usuário "${u.usuario}"`);
    if (f.id === 'fReset') fechar();
    toast('Senha alterada.'); render(); return;
  }

  if (f.id === 'fProduto'){
    if (!ehAdmin()) return;
    const err = $('#prodErr'), num = s => parseFloat(String(s).replace(/\./g, '').replace(',', '.'));
    const preco = num(v.preco), antigo = v.precoAntigo ? num(v.precoAntigo) : null, estoque = parseInt(v.estoque, 10);
    if (!v.nome.trim() || !v.marca.trim()){ err.textContent = 'Preencha nome e marca.'; return; }
    if (!(preco > 0)){ err.textContent = 'Informe um preço maior que zero, ex.: 1299,90.'; return; }
    if (antigo != null && !(antigo > preco)){ err.textContent = 'O preço antigo precisa ser maior que o preço atual.'; return; }
    if (!(estoque >= 0)){ err.textContent = 'O estoque precisa ser 0 ou mais.'; return; }
    const pr = T.produtos, idEd = +f.dataset.id;
    const dados = {nome: v.nome.trim(), categoria: v.categoria, marca: v.marca.trim(), preco, precoAntigo: antigo, estoque, icone: v.icone, foto: String(v.fotoUrl || '').trim() || v.foto, descricao: v.descricao.trim(), specs: v.specs.trim(), publicado: !!v.publicado};
    if (idEd){ Object.assign(pr.find(p => p.id === idEd), dados); log(`Editou o produto #${idEd} (${dados.nome})`); }
    else { const id = nextId(pr); pr.push({id, ...dados, criado: Date.now()}); log(`Criou o produto #${id} (${dados.nome})${dados.publicado ? ' e publicou' : ''}`); }
    T.produtos = pr; fechar(); toast(idEd ? 'Produto salvo.' : 'Produto criado.'); render(); return;
  }

  if (f.id === 'fCheckout'){
    const err = $('#payErr'), metodo = v.metodo, btn = $('#btnPagar');
    const faltando = ['cep','uf','rua','numero','bairro','cidade'].find(k => !String(v[k] || '').trim());
    if (faltando || so(v.cep).length !== 8){ err.textContent = 'Preencha o endereço de entrega completo.'; f[faltando || 'cep'].focus(); return; }
    ui.uf = String(v.uf).trim().toUpperCase(); ui.cep = so(v.cep);
    if (metodo === 'cartao'){
      const [mm, aa] = String(v.validade).split('/').map(Number), agora = new Date();
      if (!luhn(v.cartao)){ err.textContent = 'Número do cartão inválido.'; return; }
      if (!String(v.titular).trim()){ err.textContent = 'Informe o nome impresso no cartão.'; return; }
      if (!(mm >= 1 && mm <= 12) || new Date(2000 + aa, mm) <= agora){ err.textContent = 'Validade inválida ou vencida.'; return; }
      if (!/^\d{3,4}$/.test(v.cvv)){ err.textContent = 'CVV inválido.'; return; }
    }
    const t = totais(metodo);
    for (const c of t.itens) if (c.qtd > c.p.estoque){ err.textContent = `Só temos ${c.p.estoque} unidade(s) de ${c.p.nome}. Ajuste o carrinho.`; return; }
    err.textContent = ''; btn.disabled = true; btn.textContent = 'Processando pagamento…';
    const r = await gateway({metodo, valor: t.total, cartao: v.cartao});
    if (!r.ok){ btn.disabled = false; resumoCheckout(); $('#payErr').textContent = r.msg; log(`Pagamento recusado pelo gateway (${METODO[metodo]})`); return; }
    const endereco = {cep: ui.cep, rua: v.rua.trim(), numero: v.numero.trim(), complemento: v.complemento.trim(), bairro: v.bairro.trim(), cidade: v.cidade.trim(), uf: ui.uf};
    const peds = T.pedidos, id = Math.max(1000, ...peds.map(p => p.id)) + 1;
    const p = {id, usuarioId: sessao().id, data: Date.now(), itens: t.itens.map(c => ({id: c.p.id, nome: c.p.nome, preco: c.p.preco, qtd: c.qtd})), subtotal: t.sub, desconto: t.desconto, frete: t.frete || 0, total: t.total, metodo, parcelas: metodo === 'cartao' ? +v.parcelas : 1, final: metodo === 'cartao' ? so(v.cartao).slice(-4) : '', status: r.status, endereco, transacao: r.transacao};
    peds.push(p); T.pedidos = peds;
    const pr = T.produtos; for (const c of t.itens){ pr.find(x => x.id === c.p.id).estoque -= c.qtd; } T.produtos = pr;
    const us = T.usuarios; us.find(x => x.id === sessao().id).endereco = endereco; T.usuarios = us;
    T.carrinho = []; log(`Criou o pedido #${id} (${METODO[metodo]}, ${brl(t.total)})`);
    ui.contaAba = 'pedidos'; ir('conta');
    if (metodo === 'cartao') modal(`<h2 id="dlgTitle">Pagamento aprovado</h2><p>Pedido #${id} confirmado: ${brl(t.total)} em ${p.parcelas}x no cartão final ${esc(p.final)}. Você acompanha a entrega em Pedidos e histórico.</p><div class="dlg-acts"><button class="btn" data-act="fechar">Ver meus pedidos</button></div>`);
    else telaPagamento(p);
    return;
  }
});

/* ---------- início ---------- */
semear().then(() => { ultimaRota = location.hash.slice(1); render(); });
}
