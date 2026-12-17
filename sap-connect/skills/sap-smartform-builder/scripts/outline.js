// Print a compact outline of a Smart Form XML: node tree with object type, name and key fields.
const fs = require('fs');
const { parse, child, txt } = require('./xdom');
const doc = parse(fs.readFileSync(process.argv[2], 'utf8'));
const SKIP = new Set(['T_CAPTION', 'T_TEXT', 'BORDER', 'BORDERS', 'COLOR', 'FILLCOLOR']);
const detail = process.argv[3] === 'full';

function flat(el, prefix = '') {
  // leaf fields as k=v, skipping noisy groups
  const out = [];
  for (const c of el.children) {
    if (SKIP.has(c.name) || c.name.startsWith('sf:')) continue;
    if (!c.children.length) out.push(`${prefix}${c.name}=${(c.text || '').slice(0, 60)}`);
    else if (detail || ['NAME', 'PATTERN', 'DYNLINES', 'CELLS', 'TEXT', 'CODE', 'INPUT', 'OUTPUT', 'CONDITIONS', 'TABLINES'].includes(c.name)) {
      if (c.name === 'NAME') out.push(`NAME=${txt(c, 'INAME')}`);
      else if (c.name === 'CELLS') out.push(`CELLS[${c.children.map(i => txt(i, 'NAME') + '#' + txt(i, 'COLUMNNR') + ':' + txt(i, 'CWIDTH')).join(',')}]`);
      else out.push(`${c.name}{${c.children.map(i => i.children.length ? i.children.map(f => f.children.length ? f.name + '{..}' : f.name + '=' + (f.text || '')).join(';') : (i.text || '')).join(' | ').slice(0, 400)}}`);
    }
  }
  return out.join('  ');
}

function walkNode(node, depth) {
  const type = txt(node, 'NODETYPE');
  const objWrap = child(node, 'sf:OBJ');
  const obj = objWrap && objWrap.children[0];
  const pad = '  '.repeat(depth);
  console.log(`${pad}${type} ${obj ? obj.name : ''} ${obj ? flat(obj) : ''}`);
  const oa = child(node, 'sf:OUTATTR');
  if (oa && oa.children[0]) console.log(`${pad}   OA: ${flat(oa.children[0])}`);
  if (obj) for (const c of obj.children) if (c.name.startsWith('sf:') && c.name !== 'sf:OUTATTR') {
    for (const n of c.children) if (n.name === 'sf:NODE') { console.log(`${pad}  [${c.name}]`); walkNode(n, depth + 2); }
  }
  const succ = child(node, 'sf:SUCC');
  if (succ) for (const it of succ.children) for (const n of it.children) if (n.name === 'sf:NODE') walkNode(n, depth + 1);
}

for (const sec of ['HEADER', 'INTERFACE', 'GTYPES', 'GDATA', 'GCODING', 'FCODING', 'FSYMBOLS', 'GPLIST', 'REFFIELDS']) {
  const s = child(doc, sec);
  if (s) console.log(`${sec}: ${s.children.map(i => i.children.length ? i.children.map(f => f.name + '=' + (f.text || '')).join(';') : JSON.stringify(i.text || '')).join(' | ').slice(0, 600)}`);
}
const vh = child(doc, 'sf:VARHEADER');
for (const item of vh.children) {
  console.log('VARHEADER: ' + flat(item));
  const pt = child(item, 'sf:PAGETREE');
  for (const n of pt.children) walkNode(n, 0);
}
