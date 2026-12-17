// Minimal XML DOM for Smart Form XML: parse, query, serialize. No dependencies.
const decode = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const encode = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function parse(xml) {
  xml = xml.replace(/^﻿/, '').replace(/<\?xml[^>]*\?>/, '');
  const root = { name: '#root', attrs: {}, children: [] };
  const stack = [root];
  const re = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*"[^"]*")*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(xml))) {
    const top = stack[stack.length - 1];
    if (m[5] !== undefined) {
      if (m[5].trim() !== '' || top.children.length === 0) top.text = (top.text || '') + decode(m[5]);
      continue;
    }
    if (m[1]) { stack.pop(); continue; }
    const attrs = {};
    m[3].replace(/([\w:.-]+)\s*=\s*"([^"]*)"/g, (_, k, v) => { attrs[k] = decode(v); });
    const el = { name: m[2], attrs, children: [] };
    top.children.push(el);
    if (!m[4]) stack.push(el);
  }
  return root.children[0];
}

function serialize(el) {
  const a = Object.entries(el.attrs || {}).map(([k, v]) => ` ${k}="${encode(v).replace(/"/g, '&quot;')}"`).join('');
  if (!el.children.length && (el.text === undefined || el.text === '')) return `<${el.name}${a}/>`;
  if (!el.children.length) return `<${el.name}${a}>${encode(el.text)}</${el.name}>`;
  return `<${el.name}${a}>${el.children.map(serialize).join('')}</${el.name}>`;
}

// helpers
const E = (name, ...kids) => {
  const el = { name, attrs: {}, children: [] };
  for (const k of kids) {
    if (k == null) continue;
    if (typeof k === 'string' || typeof k === 'number') el.text = String(k);
    else if (Array.isArray(k)) el.children.push(...k.filter(Boolean));
    else if (k.__attrs) Object.assign(el.attrs, k.__attrs);
    else el.children.push(k);
  }
  return el;
};
const child = (el, name) => el.children.find(c => c.name === name);
const all = (el, pred, acc = []) => { if (pred(el)) acc.push(el); for (const c of el.children) all(c, pred, acc); return acc; };
const txt = (el, name) => { const c = child(el, name); return c ? (c.text || '') : undefined; };

module.exports = { parse, serialize, E, child, all, txt, encode };
