// Desenha a cena do crime como um mapa de RPG visto de cima, a partir de uma
// descrição curta em JSON (campo `scene` do caso). Assim, a thread Histórias só
// escreve posições e legendas, e o desenho é feito pelo app.
//
// scene = {
//   w: 12, h: 8,                       // tamanho do cômodo em casas (máx. 20 x 14)
//   floor: 'wood' | 'tile' | 'carpet' | 'concrete' | 'grass' | 'stone',
//   light: 'night' | 'day' | 'dim',
//   walls: [[x1, y1, x2, y2], ...],    // paredes internas (opcional)
//   items: [{ type, x, y, w, h, rot, color, label, side, points, chalk, open }]
// }

const C = 56; // pixels por casa
const M = 28; // margem em volta do cômodo

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const FLOOR_PATTERNS = {
  wood: `
    <pattern id="f" width="112" height="36" patternUnits="userSpaceOnUse">
      <rect width="112" height="36" fill="#6e4b2f"/>
      <rect y="18" width="112" height="18" fill="#654429"/>
      <path d="M0 17.5H112M0 35.5H112" stroke="#3f2a1a" stroke-width="1.5"/>
      <path d="M40 0V18M96 0V18M12 18V36M68 18V36" stroke="#3f2a1a" stroke-width="1.2"/>
      <path d="M6 7Q24 4 34 8M50 11Q70 8 88 12M20 27Q40 24 58 28M76 25Q92 22 106 26" stroke="#80593a" stroke-width="1" fill="none"/>
    </pattern>`,
  tile: `
    <pattern id="f" width="56" height="56" patternUnits="userSpaceOnUse">
      <rect width="56" height="56" fill="#d9d3c4"/>
      <rect width="28" height="28" fill="#c6bfae"/><rect x="28" y="28" width="28" height="28" fill="#c6bfae"/>
      <path d="M0 0H56V56" stroke="#a69f8f" stroke-width="1" fill="none"/>
    </pattern>`,
  carpet: `
    <pattern id="f" width="16" height="16" patternUnits="userSpaceOnUse">
      <rect width="16" height="16" fill="#5a1f24"/>
      <circle cx="4" cy="4" r="1.2" fill="#6e2a30"/><circle cx="12" cy="11" r="1.2" fill="#4a181c"/>
    </pattern>`,
  concrete: `
    <pattern id="f" width="40" height="40" patternUnits="userSpaceOnUse">
      <rect width="40" height="40" fill="#77767a"/>
      <circle cx="7" cy="9" r="1.4" fill="#666569"/><circle cx="27" cy="22" r="1.8" fill="#86858a"/>
      <circle cx="16" cy="33" r="1.2" fill="#5e5d61"/><circle cx="34" cy="6" r="1" fill="#8b8a8e"/>
    </pattern>`,
  grass: `
    <pattern id="f" width="24" height="24" patternUnits="userSpaceOnUse">
      <rect width="24" height="24" fill="#3e6b34"/>
      <path d="M4 18l2-6M6 18l1-7M15 10l2-6M17 10l1-5M20 22l1-5" stroke="#4f8442" stroke-width="1.2"/>
    </pattern>`,
  stone: `
    <pattern id="f" width="70" height="46" patternUnits="userSpaceOnUse">
      <rect width="70" height="46" fill="#5c5a58"/>
      <rect x="2" y="2" width="32" height="20" rx="3" fill="#6a6866"/>
      <rect x="37" y="2" width="31" height="20" rx="3" fill="#63615f"/>
      <rect x="2" y="25" width="20" height="19" rx="3" fill="#605e5c"/>
      <rect x="25" y="25" width="43" height="19" rx="3" fill="#6d6b69"/>
    </pattern>`,
};

const FLOOR_COLOR = { wood: '#6e4b2f', tile: '#d9d3c4', carpet: '#5a1f24', concrete: '#77767a', grass: '#3e6b34', stone: '#5c5a58' };

// Cada desenho recebe largura e altura em pixels e desenha a partir de (0, 0).
const SPRITES = {
  table: (w, h, c = '#8b5a34') => `
    <rect x="3" y="3" width="${w - 6}" height="${h - 6}" rx="6" fill="${c}" stroke="#3b2414" stroke-width="2"/>
    <rect x="9" y="9" width="${w - 18}" height="${h - 18}" rx="4" fill="none" stroke="#a5703f" stroke-width="1"/>`,
  desk: (w, h, c = '#5e3d24') => `
    ${SPRITES.table(w, h, c)}
    <rect x="${w * 0.15}" y="${h * 0.25}" width="${w * 0.25}" height="${h * 0.4}" fill="#f2ecdc" transform="rotate(-8 ${w * 0.27} ${h * 0.45})"/>
    <rect x="${w * 0.55}" y="${h * 0.3}" width="${w * 0.3}" height="${h * 0.35}" rx="2" fill="#24242a"/>`,
  chair: (w, h, c = '#7a4f2e') => `
    <rect x="${w * 0.15}" y="${h * 0.25}" width="${w * 0.7}" height="${h * 0.65}" rx="5" fill="${c}" stroke="#2f1c0f" stroke-width="2"/>
    <rect x="${w * 0.1}" y="${h * 0.08}" width="${w * 0.8}" height="${h * 0.18}" rx="4" fill="#3f2615"/>`,
  sofa: (w, h, c = '#4a3a5c') => `
    <rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="12" fill="${c}" stroke="#1d1626" stroke-width="2"/>
    <rect x="${w * 0.08}" y="${h * 0.35}" width="${w * 0.84}" height="${h * 0.5}" rx="8" fill="#5c4a72"/>
    <path d="M${w / 2} ${h * 0.35}V${h * 0.85}" stroke="#3a2d49" stroke-width="2"/>`,
  bed: (w, h, c = '#8a2a33') => `
    <rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="6" fill="#4a3220" stroke="#22160d" stroke-width="2"/>
    <rect x="${w * 0.08}" y="${h * 0.06}" width="${w * 0.84}" height="${h * 0.2}" rx="8" fill="#efe9dc"/>
    <rect x="${w * 0.05}" y="${h * 0.3}" width="${w * 0.9}" height="${h * 0.66}" rx="6" fill="${c}"/>
    <path d="M${w * 0.05} ${h * 0.42}H${w * 0.95}" stroke="#00000033" stroke-width="3"/>`,
  shelf: (w, h) => {
    const jars = ['#2f5aa8', '#8c3b2b', '#c9a227', '#3f7a52', '#6b3b7a', '#b8602a', '#e0d4b0'];
    const n = Math.max(2, Math.floor(w / 22));
    return `
      <rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="3" fill="#4a3220" stroke="#22160d" stroke-width="2"/>
      ${Array.from({ length: n }, (_, i) => `<circle cx="${(i + 0.5) * (w / n)}" cy="${h / 2}" r="${Math.min(9, h / 2.8)}" fill="${jars[i % jars.length]}" stroke="#00000055"/>`).join('')}`;
  },
  rug: (w, h, c = '#7d2f35') => `
    <rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="4" fill="${c}"/>
    <rect x="9" y="9" width="${w - 18}" height="${h - 18}" fill="none" stroke="#d9b56a" stroke-width="2" stroke-dasharray="6 4"/>`,
  plant: (w, h) => `
    <circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) * 0.3}" fill="#7a4a2c"/>
    ${[0, 72, 144, 216, 288].map((a) => `<ellipse cx="${w / 2 + Math.cos(a * Math.PI / 180) * w * 0.22}" cy="${h / 2 + Math.sin(a * Math.PI / 180) * h * 0.22}" rx="${w * 0.2}" ry="${h * 0.11}" fill="#3f8a4a" transform="rotate(${a} ${w / 2 + Math.cos(a * Math.PI / 180) * w * 0.22} ${h / 2 + Math.sin(a * Math.PI / 180) * h * 0.22})"/>`).join('')}`,
  tree: (w, h) => `
    <circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) * 0.48}" fill="#2f5e2a"/>
    <circle cx="${w * 0.4}" cy="${h * 0.4}" r="${Math.min(w, h) * 0.28}" fill="#3d7536"/>
    <circle cx="${w * 0.62}" cy="${h * 0.6}" r="${Math.min(w, h) * 0.2}" fill="#356a2f"/>`,
  lamp: (w, h) => `
    <circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) * 0.3}" fill="#f6dc8c" stroke="#7a5a1e" stroke-width="2"/>
    <circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) * 0.1}" fill="#fff6d0"/>`,
  candle: (w, h) => `
    <circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) * 0.2}" fill="#efe6cf"/>
    <circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) * 0.08}" fill="#ffb53d"/>`,
  body: (w, h, c = '#3a4a6b') => {
    // pessoa caída, vista de cima (cabeça em cima)
    const cx = w / 2;
    return `
      <g stroke="#1a1410" stroke-width="1.5" stroke-linejoin="round">
        <path d="M${cx - w * 0.16} ${h * 0.62} L${cx - w * 0.26} ${h * 0.97} L${cx - w * 0.1} ${h * 0.97} L${cx - w * 0.02} ${h * 0.64} Z" fill="#2b2b30"/>
        <path d="M${cx + w * 0.02} ${h * 0.64} L${cx + w * 0.16} ${h * 0.95} L${cx + w * 0.3} ${h * 0.9} L${cx + w * 0.16} ${h * 0.6} Z" fill="#2b2b30"/>
        <path d="M${cx - w * 0.24} ${h * 0.25} L${cx - w * 0.46} ${h * 0.5} L${cx - w * 0.36} ${h * 0.56} L${cx - w * 0.18} ${h * 0.36} Z" fill="${c}"/>
        <path d="M${cx + w * 0.24} ${h * 0.25} L${cx + w * 0.42} ${h * 0.08} L${cx + w * 0.48} ${h * 0.16} L${cx + w * 0.22} ${h * 0.38} Z" fill="${c}"/>
        <rect x="${cx - w * 0.26}" y="${h * 0.2}" width="${w * 0.52}" height="${h * 0.46}" rx="${w * 0.14}" fill="${c}"/>
        <circle cx="${cx}" cy="${h * 0.12}" r="${Math.min(w * 0.18, h * 0.1)}" fill="#c99b7a"/>
        <path d="M${cx - w * 0.14} ${h * 0.08} Q${cx} ${h * -0.01} ${cx + w * 0.14} ${h * 0.08}" fill="#3a2a1e"/>
      </g>`;
  },
  chalk: (w, h) => {
    const cx = w / 2;
    return `
      <path d="M${cx} ${h * 0.01} C${cx + w * 0.22} ${h * 0.01} ${cx + w * 0.22} ${h * 0.2} ${cx + w * 0.28} ${h * 0.2}
               L${cx + w * 0.5} ${h * 0.05} L${cx + w * 0.5} ${h * 0.22} L${cx + w * 0.3} ${h * 0.42} L${cx + w * 0.28} ${h * 0.62}
               L${cx + w * 0.34} ${h * 0.99} L${cx + w * 0.06} ${h * 0.99} L${cx} ${h * 0.7} L${cx - w * 0.08} ${h * 0.99}
               L${cx - w * 0.3} ${h * 0.99} L${cx - w * 0.28} ${h * 0.62} L${cx - w * 0.4} ${h * 0.6} L${cx - w * 0.5} ${h * 0.5}
               L${cx - w * 0.28} ${h * 0.24} C${cx - w * 0.22} ${h * 0.2} ${cx - w * 0.22} ${h * 0.01} ${cx} ${h * 0.01} Z"
        fill="none" stroke="#f4f1e8" stroke-width="2.5" stroke-dasharray="7 5"/>`;
  },
  blood: (w, h) => `
    <path d="M${w * 0.2} ${h * 0.5} C${w * 0.1} ${h * 0.2} ${w * 0.5} ${h * 0.05} ${w * 0.7} ${h * 0.2} C${w * 0.95} ${h * 0.3} ${w * 0.9} ${h * 0.75} ${w * 0.6} ${h * 0.8} C${w * 0.4} ${h * 0.95} ${w * 0.25} ${h * 0.8} ${w * 0.2} ${h * 0.5} Z" fill="#7a0c12" opacity="0.9"/>
    <path d="M${w * 0.35} ${h * 0.45} C${w * 0.35} ${h * 0.3} ${w * 0.55} ${h * 0.25} ${w * 0.62} ${h * 0.38} C${w * 0.7} ${h * 0.55} ${w * 0.5} ${h * 0.65} ${w * 0.35} ${h * 0.45} Z" fill="#a3141c"/>
    <circle cx="${w * 0.9}" cy="${h * 0.9}" r="${Math.min(w, h) * 0.04}" fill="#7a0c12"/>`,
  spill: (w, h, c = '#2c5fb3') => `
    <path d="M${w * 0.1} ${h * 0.55} C${w * 0.05} ${h * 0.2} ${w * 0.45} ${h * 0.1} ${w * 0.6} ${h * 0.2} C${w * 0.95} ${h * 0.25} ${w * 0.98} ${h * 0.7} ${w * 0.7} ${h * 0.82} C${w * 0.45} ${h * 0.95} ${w * 0.15} ${h * 0.85} ${w * 0.1} ${h * 0.55} Z" fill="${c}" opacity="0.85"/>
    <circle cx="${w * 0.95}" cy="${h * 0.15}" r="${Math.min(w, h) * 0.05}" fill="${c}"/>`,
  knife: (w, h) => `
    <path d="M${w * 0.05} ${h * 0.5} L${w * 0.6} ${h * 0.35} L${w * 0.6} ${h * 0.65} Z" fill="#c9ccd4" stroke="#5a5d66" stroke-width="1"/>
    <rect x="${w * 0.6}" y="${h * 0.38}" width="${w * 0.35}" height="${h * 0.24}" rx="3" fill="#3a2616"/>`,
  gun: (w, h) => `
    <rect x="${w * 0.05}" y="${h * 0.3}" width="${w * 0.7}" height="${h * 0.22}" rx="2" fill="#2a2a30"/>
    <path d="M${w * 0.55} ${h * 0.45} L${w * 0.9} ${h * 0.45} L${w * 0.95} ${h * 0.9} L${w * 0.72} ${h * 0.9} Z" fill="#3a3a42"/>`,
  glass: (w, h) => `<circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) * 0.3}" fill="#bfe3f2" fill-opacity="0.5" stroke="#e9f6fb" stroke-width="2"/>`,
  bottle: (w, h, c = '#2f6b3a') => `
    <rect x="${w * 0.3}" y="${h * 0.1}" width="${w * 0.4}" height="${h * 0.8}" rx="${w * 0.18}" fill="${c}" stroke="#163319"/>
    <rect x="${w * 0.42}" y="0" width="${w * 0.16}" height="${h * 0.18}" fill="#1f3a22"/>`,
  clock: (w, h) => `
    <circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) * 0.42}" fill="#efe4c8" stroke="#5a4630" stroke-width="3"/>
    <path d="M${w / 2} ${h / 2}L${w / 2 - w * 0.12} ${h / 2 - h * 0.16}M${w / 2} ${h / 2}L${w / 2 - w * 0.28} ${h / 2 + h * 0.14}" stroke="#2a2018" stroke-width="2.5" stroke-linecap="round"/>`,
  safe: (w, h) => `
    <rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="4" fill="#4b5560" stroke="#22282e" stroke-width="2"/>
    <circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) * 0.2}" fill="#8a96a3" stroke="#22282e" stroke-width="2"/>`,
  box: (w, h) => `
    <rect x="2" y="2" width="${w - 4}" height="${h - 4}" fill="#b08a5a" stroke="#6b5233" stroke-width="2"/>
    <path d="M2 ${h / 2}H${w - 2}M${w / 2} 2V${h - 2}" stroke="#d9c08f" stroke-width="4"/>`,
  bag: (w, h, c = '#b9a27a') => `
    <path d="M${w * 0.15} ${h * 0.3} L${w * 0.85} ${h * 0.3} L${w * 0.95} ${h * 0.95} L${w * 0.05} ${h * 0.95} Z" fill="${c}" stroke="#5a4a30" stroke-width="2"/>
    <path d="M${w * 0.3} ${h * 0.3} Q${w * 0.5} ${h * 0.02} ${w * 0.7} ${h * 0.3}" fill="none" stroke="#5a4a30" stroke-width="2.5"/>`,
  paper: (w, h) => `
    <rect x="2" y="2" width="${w - 4}" height="${h - 4}" fill="#f4efe2" stroke="#a89f8a"/>
    <path d="M${w * 0.2} ${h * 0.3}H${w * 0.8}M${w * 0.2} ${h * 0.5}H${w * 0.8}M${w * 0.2} ${h * 0.7}H${w * 0.6}" stroke="#8a8374" stroke-width="1.5"/>`,
  phone: (w, h) => `
    <rect x="${w * 0.25}" y="${h * 0.1}" width="${w * 0.5}" height="${h * 0.8}" rx="5" fill="#16161a" stroke="#444"/>
    <rect x="${w * 0.31}" y="${h * 0.18}" width="${w * 0.38}" height="${h * 0.62}" rx="2" fill="#3a6ea8"/>`,
  key: (w, h) => `
    <circle cx="${w * 0.28}" cy="${h / 2}" r="${Math.min(w, h) * 0.18}" fill="none" stroke="#d9b14a" stroke-width="3"/>
    <path d="M${w * 0.45} ${h / 2}H${w * 0.9}M${w * 0.8} ${h / 2}V${h * 0.68}M${w * 0.7} ${h / 2}V${h * 0.64}" stroke="#d9b14a" stroke-width="3"/>`,
  stairs: (w, h) => {
    const n = Math.max(3, Math.floor(h / 14));
    return `
      <rect x="1" y="1" width="${w - 2}" height="${h - 2}" fill="#5a4a3a" stroke="#2a2018" stroke-width="2"/>
      ${Array.from({ length: n }, (_, i) => `<path d="M1 ${(i + 1) * (h / (n + 1))}H${w - 1}" stroke="#2a2018" stroke-width="2"/>`).join('')}`;
  },
  bathtub: (w, h) => `
    <rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="${Math.min(w, h) * 0.3}" fill="#f2f2f0" stroke="#9a9a98" stroke-width="2"/>
    <rect x="${w * 0.12}" y="${h * 0.15}" width="${w * 0.76}" height="${h * 0.7}" rx="${Math.min(w, h) * 0.25}" fill="#9cc6dd"/>`,
  counter: (w, h) => `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" fill="#8f8a84" stroke="#4a4642" stroke-width="2"/>`,
  stove: (w, h) => `
    <rect x="1" y="1" width="${w - 2}" height="${h - 2}" fill="#d8d6d2" stroke="#555" stroke-width="2"/>
    ${[[0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7]].map(([a, b]) => `<circle cx="${w * a}" cy="${h * b}" r="${Math.min(w, h) * 0.14}" fill="none" stroke="#333" stroke-width="3"/>`).join('')}`,
  fridge: (w, h) => `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="3" fill="#eceae5" stroke="#777" stroke-width="2"/><path d="M${w * 0.8} ${h * 0.2}V${h * 0.8}" stroke="#999" stroke-width="3"/>`,
  tv: (w, h) => `<rect x="1" y="${h * 0.3}" width="${w - 2}" height="${h * 0.4}" rx="2" fill="#111" stroke="#333" stroke-width="2"/>`,
  piano: (w, h) => `
    <path d="M2 2H${w - 2}V${h * 0.6}Q${w * 0.6} ${h - 2} 2 ${h - 2}Z" fill="#141416" stroke="#000" stroke-width="2"/>
    <rect x="2" y="2" width="${w - 4}" height="${h * 0.14}" fill="#f2efe6"/>`,
  easel: (w, h) => `
    <path d="M${w * 0.18} ${h * 0.97}L${w * 0.42} ${h * 0.04}M${w * 0.82} ${h * 0.97}L${w * 0.58} ${h * 0.04}M${w / 2} ${h * 0.04}L${w / 2} ${h * 0.85}" fill="none" stroke="#6b4a2a" stroke-width="3.5" stroke-linecap="round"/>
    <rect x="${w * 0.14}" y="${h * 0.66}" width="${w * 0.72}" height="5" rx="2" fill="#8a6038" stroke="#4a3018" stroke-width="1"/>`,
  canvas: (w, h, c = '#3f6fb5') => `
    <rect x="1" y="1" width="${w - 2}" height="${h - 2}" fill="#b48a5a" stroke="#4a3018" stroke-width="2"/>
    <rect x="5" y="5" width="${w - 10}" height="${h - 10}" fill="#f1ead8"/>
    <path d="M${w * 0.15} ${h * 0.3}C${w * 0.35} ${h * 0.15} ${w * 0.6} ${h * 0.45} ${w * 0.85} ${h * 0.25}" stroke="${c}" stroke-width="${Math.max(4, w * 0.12)}" fill="none" stroke-linecap="round"/>
    <path d="M${w * 0.2} ${h * 0.65}C${w * 0.4} ${h * 0.5} ${w * 0.55} ${h * 0.8} ${w * 0.8} ${h * 0.6}" stroke="${c}" stroke-opacity="0.7" stroke-width="${Math.max(3, w * 0.08)}" fill="none" stroke-linecap="round"/>
    <circle cx="${w * 0.7}" cy="${h * 0.82}" r="${Math.max(2, w * 0.04)}" fill="${c}"/>`,
  car: (w, h, c = '#7a1f25') => `
    <rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="${Math.min(w, h) * 0.25}" fill="${c}" stroke="#2a0a0c" stroke-width="2"/>
    <rect x="${w * 0.15}" y="${h * 0.18}" width="${w * 0.7}" height="${h * 0.22}" rx="4" fill="#1d2b3a"/>
    <rect x="${w * 0.15}" y="${h * 0.62}" width="${w * 0.7}" height="${h * 0.16}" rx="4" fill="#1d2b3a"/>`,
  rack: (w, h) => {
    // suporte de ferramentas com uma vaga vazia no meio
    const vertical = h > w;
    const n = Math.max(3, Math.floor((vertical ? h : w) / 22));
    const gap = Math.floor(n / 2);
    const tools = Array.from({ length: n }, (_, i) => {
      const t = (i + 0.5) / n;
      const cx = vertical ? w / 2 : w * t, cy = vertical ? h * t : h / 2;
      const tw = vertical ? w * 0.6 : 6, th = vertical ? 6 : h * 0.6;
      return i === gap
        ? `<rect x="${cx - tw / 2 - 3}" y="${cy - th / 2 - 3}" width="${tw + 6}" height="${th + 6}" fill="none" stroke="#f5a623" stroke-width="2" stroke-dasharray="4 3"/>`
        : `<rect x="${cx - tw / 2}" y="${cy - th / 2}" width="${tw}" height="${th}" rx="2" fill="#b9bcc4"/>`;
    }).join('');
    return `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="3" fill="#4a3220" stroke="#22160d" stroke-width="2"/>${tools}`;
  },
  marker: (w, h) => `
    <path d="M${w * 0.2} ${h * 0.9}L${w * 0.5} ${h * 0.1}L${w * 0.8} ${h * 0.9}Z" fill="#f5c400" stroke="#4a3a00" stroke-width="2"/>`,
};

export const SCENE_TYPES = () => [...Object.keys(SPRITES), 'door', 'window', 'footprints'];

const ALIASES = { cadaver: 'body', corpo: 'body', mesa: 'table', cadeira: 'chair', faca: 'knife', arma: 'gun', sangue: 'blood' };

function footprints(points, color = '#120d0a') {
  let out = '';
  let side = 1;
  for (let i = 0; i < points.length - 1; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[i + 1];
    const dx = (x2 - x1) * C, dy = (y2 - y1) * C;
    const len = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.floor(len / 26));
    const ang = Math.atan2(dy, dx) * 180 / Math.PI + 90;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const px = M + x1 * C + dx * t + Math.cos(Math.atan2(dy, dx) + Math.PI / 2) * 7 * side;
      const py = M + y1 * C + dy * t + Math.sin(Math.atan2(dy, dx) + Math.PI / 2) * 7 * side;
      out += `<g transform="translate(${px.toFixed(1)} ${py.toFixed(1)}) rotate(${ang.toFixed(0)})">
        <ellipse cx="0" cy="-3" rx="4" ry="6" fill="${color}" opacity="0.85"/>
        <circle cx="0" cy="7" r="2" fill="${color}" opacity="0.85"/></g>`;
      side = -side;
    }
  }
  return out;
}

function wallOpening(it, W, H, floorFill) {
  const len = (it.w || 1) * C;
  const side = it.side || 'top';
  let x, y, w, h;
  if (side === 'top' || side === 'bottom') {
    x = M + it.x * C; y = side === 'top' ? M - 7 : M + H - 7; w = len; h = 14;
  } else {
    x = side === 'left' ? M - 7 : M + W - 7; y = M + it.y * C; w = 14; h = len;
  }
  if (it.type === 'window') {
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#9cc6dd" stroke="#e9f6fb" stroke-width="2"/>
      ${it.open ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#f5a623" stroke-width="2" stroke-dasharray="4 3"/>` : ''}`;
  }
  // porta: abertura na parede, folha e arco de abertura
  const leaf = side === 'top' || side === 'bottom'
    ? `<path d="M${x} ${side === 'top' ? M : M + H}L${x} ${side === 'top' ? M + len : M + H - len}" stroke="#6b4a2a" stroke-width="5"/>
       <path d="M${x + len} ${side === 'top' ? M : M + H}A${len} ${len} 0 0 ${side === 'top' ? 1 : 0} ${x} ${side === 'top' ? M + len : M + H - len}" fill="none" stroke="#e8dfc8" stroke-width="1.2" stroke-dasharray="4 4"/>`
    : `<path d="M${side === 'left' ? M : M + W} ${y}L${side === 'left' ? M + len : M + W - len} ${y}" stroke="#6b4a2a" stroke-width="5"/>
       <path d="M${side === 'left' ? M : M + W} ${y + len}A${len} ${len} 0 0 ${side === 'left' ? 0 : 1} ${side === 'left' ? M + len : M + W - len} ${y}" fill="none" stroke="#e8dfc8" stroke-width="1.2" stroke-dasharray="4 4"/>`;
  const lock = it.locked ? `<circle cx="${x + w / 2}" cy="${y + h / 2}" r="5" fill="#d9b14a" stroke="#5a4210"/>` : '';
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${floorFill}"/>${leaf}${lock}`;
}

export function renderScene(scene, title = '') {
  const cols = Math.min(20, Math.max(4, scene.w || 10));
  const rows = Math.min(14, Math.max(3, scene.h || 8));
  const W = cols * C, H = rows * C;
  const floor = FLOOR_PATTERNS[scene.floor] ? scene.floor : 'wood';
  const items = (scene.items || []).filter((it) => it && it.type);
  const labeled = items.filter((it) => it.label);
  const legendRows = Math.ceil(labeled.length / 2);
  const legendH = labeled.length ? 24 + legendRows * 24 + (title ? 26 : 0) : 0;
  const legendTop = H + 2 * M + (title && labeled.length ? 26 : 0);
  const totalW = W + 2 * M, totalH = H + 2 * M + legendH;

  let body = '';
  let openings = '';
  let glows = '';
  let badges = '';
  let n = 0;
  const placed = [];
  // Badge numerado longe dos outros, para os números não ficarem um em cima do outro.
  const spot = (bx, by) => {
    const minX = M + 12, maxX = M + W - 12, minY = M + 12, maxY = M + H - 12;
    const tries = [[0, 0], [0, 26], [-26, 0], [0, -26], [26, 0], [-26, 26], [26, 26], [-26, -26], [26, -26], [0, 52], [-52, 0]];
    for (const [dx, dy] of tries) {
      const x = Math.min(maxX, Math.max(minX, bx + dx)), y = Math.min(maxY, Math.max(minY, by + dy));
      if (placed.every(([px, py]) => Math.hypot(px - x, py - y) >= 26)) { placed.push([x, y]); return [x, y]; }
    }
    placed.push([bx, by]);
    return [bx, by];
  };
  // O número de cada item segue a ordem da lista (legenda), mas o desenho vai por camadas:
  // chão (manchas, tapetes, pegadas) -> móveis grandes -> objetos -> corpo e objetos que ficam "em cima".
  const LAYER = { rug: 0, spill: 0, blood: 1, chalk: 1, footprints: 1, canvas: 4, body: 3, knife: 4, gun: 4, glass: 4, bottle: 4, paper: 4, phone: 4, key: 4, candle: 4, lamp: 4, bag: 4, clock: 4, marker: 5 };
  const numbered = items.map((raw) => ({ raw, num: raw.label ? ++n : 0 }));
  numbered.forEach((o, i) => { o.i = i; });
  numbered.sort((a, b) => (LAYER[a.raw.type] ?? 2) - (LAYER[b.raw.type] ?? 2) || a.i - b.i);

  numbered.forEach(({ raw, num }) => {
    const it = { ...raw, type: ALIASES[raw.type] || raw.type };
    if (it.type === 'door' || it.type === 'window') {
      openings += wallOpening(it, W, H, FLOOR_COLOR[floor]);
      if (it.type === 'window' && scene.light !== 'day') {
        const gx = it.side === 'left' ? M : it.side === 'right' ? M + W : M + (it.x + (it.w || 1) / 2) * C;
        const gy = it.side === 'top' ? M : it.side === 'bottom' ? M + H : M + (it.y + (it.w || 1) / 2) * C;
        glows += `<circle cx="${gx}" cy="${gy}" r="${C * 1.8}" fill="url(#coolglow)"/>`;
      }
    } else if (it.type === 'footprints') {
      body += footprints(it.points || [], it.color);
    } else {
      const draw = SPRITES[it.type] || SPRITES.marker;
      const w = (it.w || 1) * C, h = (it.h || 1) * C;
      const x = M + it.x * C, y = M + it.y * C;
      const rot = it.rot ? ` rotate(${it.rot} ${w / 2} ${h / 2})` : '';
      const shadow = ['blood', 'spill', 'rug', 'chalk'].includes(it.type) ? '' : ' filter="url(#shadow)"';
      let sprite;
      try {
        sprite = it.type === 'body' && it.chalk ? SPRITES.chalk(w, h) : draw(w, h, it.color);
      } catch {
        sprite = SPRITES.marker(w, h); // item com problema vira um cone de evidência
      }
      body += `<g transform="translate(${x} ${y})${rot}"${shadow}>${sprite}</g>`;
      if (['lamp', 'candle'].includes(it.type)) {
        glows += `<circle cx="${x + w / 2}" cy="${y + h / 2}" r="${C * 2.4}" fill="url(#warmglow)"/>`;
      }
    }
    if (num) {
      let bx, by;
      if (it.type === 'footprints' && it.points?.length) {
        const mid = it.points[Math.floor(it.points.length / 2)];
        bx = M + mid[0] * C; by = M + mid[1] * C - 16;
      } else if (it.type === 'door' || it.type === 'window') {
        bx = it.side === 'left' ? M + 16 : it.side === 'right' ? M + W - 16 : M + (it.x + (it.w || 1) / 2) * C;
        by = it.side === 'top' ? M + 16 : it.side === 'bottom' ? M + H - 16 : M + (it.y + (it.w || 1) / 2) * C;
      } else if (['spill', 'blood', 'rug'].includes(it.type)) {
        bx = M + (it.x + (it.w || 1) * 0.15) * C;
        by = M + (it.y + (it.h || 1) * 0.3) * C;
      } else {
        bx = M + (it.x + (it.w || 1)) * C - 4;
        by = M + it.y * C + 4;
      }
      [bx, by] = spot(bx, by);
      badges += `<g><circle cx="${bx}" cy="${by}" r="12" fill="#b3121d" stroke="#fff4dc" stroke-width="2"/>
        <text x="${bx}" y="${by + 4.5}" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">${num}</text></g>`;
    }
  });

  const walls = (scene.walls || []).map(([x1, y1, x2, y2]) =>
    `<path d="M${M + x1 * C} ${M + y1 * C}L${M + x2 * C} ${M + y2 * C}" stroke="#1c1612" stroke-width="10" stroke-linecap="square"/>`).join('');

  const dark = scene.light === 'day' ? 0.15 : scene.light === 'dim' ? 0.4 : 0.6;

  const legend = labeled.length ? `
    <rect x="0" y="${H + 2 * M}" width="${totalW}" height="${legendH}" fill="#e9dfc6"/>
    ${title ? `<text x="18" y="${H + 2 * M + 24}" font-size="15" font-weight="800" fill="#7a0c12">${esc(title)}</text>` : ''}
    ${labeled.map((it, i) => {
      const col = i % 2, row = Math.floor(i / 2);
      const lx = 18 + col * (totalW / 2), ly = legendTop + 26 + row * 24;
      return `<circle cx="${lx}" cy="${ly - 5}" r="9" fill="#b3121d"/>
        <text x="${lx}" y="${ly - 1}" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">${i + 1}</text>
        <text x="${lx + 16}" y="${ly}" font-size="14" fill="#2a2018">${esc(it.label)}</text>`;
    }).join('')}` : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" width="${totalW}" height="${totalH}" font-family="Inter, Arial, sans-serif">
  <defs>
    ${FLOOR_PATTERNS[floor]}
    <radialGradient id="vig" cx="50%" cy="50%" r="70%">
      <stop offset="0.45" stop-color="#000" stop-opacity="0"/>
      <stop offset="1" stop-color="#000" stop-opacity="${dark}"/>
    </radialGradient>
    <radialGradient id="warmglow"><stop offset="0" stop-color="#ffd27a" stop-opacity="0.45"/><stop offset="1" stop-color="#ffd27a" stop-opacity="0"/></radialGradient>
    <radialGradient id="coolglow"><stop offset="0" stop-color="#9cc6ff" stop-opacity="0.35"/><stop offset="1" stop-color="#9cc6ff" stop-opacity="0"/></radialGradient>
    <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="3" dy="4" stdDeviation="2.5" flood-color="#000" flood-opacity="0.55"/></filter>
  </defs>
  <rect width="${totalW}" height="${H + 2 * M}" fill="#141118"/>
  <rect x="${M}" y="${M}" width="${W}" height="${H}" fill="url(#f)"/>
  <g opacity="0.08">${Array.from({ length: cols - 1 }, (_, i) => `<path d="M${M + (i + 1) * C} ${M}V${M + H}" stroke="#000"/>`).join('')}${Array.from({ length: rows - 1 }, (_, i) => `<path d="M${M} ${M + (i + 1) * C}H${M + W}" stroke="#000"/>`).join('')}</g>
  ${body}
  ${walls}
  <rect x="${M}" y="${M}" width="${W}" height="${H}" fill="none" stroke="#1c1612" stroke-width="14"/>
  ${openings}
  <rect x="${M}" y="${M}" width="${W}" height="${H}" fill="url(#vig)"/>
  ${glows}
  ${badges}
  ${title && !labeled.length ? `<rect x="${M + 8}" y="${M + 8}" width="${Math.min(W - 16, 14 + title.length * 8)}" height="26" rx="5" fill="#0a0a0fcc"/>
  <text x="${M + 16}" y="${M + 26}" font-size="14" font-weight="700" fill="#f5a623">${esc(title)}</text>` : ''}
  ${legend}
</svg>`;
}

export const sceneDataUrl = (scene, title) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(renderScene(scene, title))}`;
