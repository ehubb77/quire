// Turning a book into Word (.docx), ebook (.epub) and a print page (save as PDF from the browser).
'use strict';
const zlib = require('zlib');
const { xml, blocks } = require('./util');

// ---- a tiny zip writer (both .docx and .epub are zip files) ----
function zip(files) {
  const local = [], central = []; let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, 'utf8');
    const store = f.store || data.length < 64;
    const body = store ? data : zlib.deflateRawSync(data, { level: 9 });
    const crc = zlib.crc32(data) >>> 0;
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(store ? 0 : 8, 8);
    h.writeUInt16LE(0, 10); h.writeUInt16LE(0x5a21, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(data.length, 22);
    h.writeUInt16LE(name.length, 26); h.writeUInt16LE(0, 28);
    local.push(h, name, body);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(store ? 0 : 8, 10);
    c.writeUInt16LE(0, 12); c.writeUInt16LE(0x5a21, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, end]);
}

// chapters with their scenes' text, in order, skipping empty chapters
function gather(store, book) {
  return book.chapters.map(c => ({
    title: c.title,
    scenes: c.scenes.map(sid => book.scenes[sid]).filter(s => s && !s.trashed).map(s => ({ title: s.title, blocks: blocks(store.readScene(book, s.id)) })).filter(s => s.blocks.length),
  })).filter(c => c.scenes.length);
}

// ---- Word: standard manuscript format (Times 12 pt, double spaced, chapters on new pages) ----
function docx(store, book) {
  const chapters = gather(store, book);
  const run = r => `<w:r><w:rPr>${r.b ? '<w:b/>' : ''}${r.i ? '<w:i/>' : ''}${r.u ? '<w:u w:val="single"/>' : ''}</w:rPr><w:t xml:space="preserve">${xml(r.text)}</w:t></w:r>`;
  const para = (style, inner, extra = '') => `<w:p><w:pPr><w:pStyle w:val="${style}"/>${extra}</w:pPr>${inner}</w:p>`;
  const words = store.words(book);
  let body = '';
  body += para('Contact', run({ text: book.author || '' })) + para('Contact', run({ text: `About ${Math.round(words / 1000) * 1000 || words} words` }));
  body += para('BookTitle', run({ text: book.title }), '<w:spacing w:before="3600"/>');
  if (book.author) body += para('Byline', run({ text: 'by ' + book.author }));
  chapters.forEach(ch => {
    body += para('Heading1', run({ text: ch.title }), '<w:pageBreakBefore/>');
    ch.scenes.forEach((sc, si) => {
      if (si) body += para('SceneBreak', run({ text: '#' }));
      let first = true;
      for (const b of sc.blocks) {
        if (b.kind === 'break') { body += para('SceneBreak', run({ text: '#' })); first = true; continue; }
        const style = b.kind === 'h' ? 'Heading2' : b.kind === 'quote' ? 'Quote' : first ? 'FirstPara' : 'Normal';
        body += para(style, b.runs.map(run).join(''));
        first = b.kind === 'h';
      }
    });
  });
  body += para('SceneBreak', run({ text: 'THE END' }));
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body}<w:sectPr><w:headerReference w:type="default" r:id="rIdH"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/><w:titlePg/></w:sectPr></w:body></w:document>`;
  const last = (book.author || '').trim().split(/\s+/).pop() || '';
  const short = book.title.toUpperCase().split(/\s+/).slice(0, 3).join(' ');
  const header = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:t xml:space="preserve">${xml([last, short].filter(Boolean).join(' / '))} / </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:hdr>`;
  const st = (id, name, ppr, rpr = '', based = 'Normal') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${id === 'Normal' ? '' : `<w:basedOn w:val="${based}"/>`}<w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman" w:eastAsia="Times New Roman"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="480" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
${st('Normal', 'Normal', '<w:ind w:firstLine="720"/>')}
${st('FirstPara', 'First Paragraph', '<w:ind w:firstLine="0"/>')}
${st('Contact', 'Contact', '<w:spacing w:line="240" w:lineRule="auto"/><w:ind w:firstLine="0"/>')}
${st('BookTitle', 'Book Title', '<w:jc w:val="center"/><w:ind w:firstLine="0"/>', '<w:caps/><w:sz w:val="32"/>')}
${st('Byline', 'Byline', '<w:jc w:val="center"/><w:ind w:firstLine="0"/>')}
${st('Heading1', 'heading 1', '<w:keepNext/><w:spacing w:before="2880" w:after="480"/><w:jc w:val="center"/><w:ind w:firstLine="0"/><w:outlineLvl w:val="0"/>', '<w:caps/>')}
${st('Heading2', 'heading 2', '<w:keepNext/><w:jc w:val="center"/><w:ind w:firstLine="0"/><w:outlineLvl w:val="1"/>', '<w:i/>')}
${st('SceneBreak', 'Scene Break', '<w:jc w:val="center"/><w:ind w:firstLine="0"/>')}
${st('Quote', 'Quote', '<w:ind w:left="720" w:right="720" w:firstLine="0"/>')}
</w:styles>`;
  return zip([
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` },
    { name: 'docProps/core.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xml(book.title)}</dc:title><dc:creator>${xml(book.author)}</dc:creator></cp:coreProperties>` },
    { name: 'word/_rels/document.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdH" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/></Relationships>` },
    { name: 'word/document.xml', data: doc },
    { name: 'word/styles.xml', data: styles },
    { name: 'word/header1.xml', data: header },
  ]);
}

// ---- ebook (EPUB 3, with an EPUB 2 table of contents for older readers) ----
const inlineHtml = runs => runs.map(r => { let t = xml(r.text); if (r.u) t = `<span class="u">${t}</span>`; if (r.i) t = `<em>${t}</em>`; if (r.b) t = `<strong>${t}</strong>`; return t; }).join('');
const EPUB_CSS = 'body{font-family:serif;line-height:1.5;margin:0 4%}h1{text-align:center;margin:3em 0 1.5em;font-weight:normal;font-size:1.6em}h2{text-align:center;font-style:italic;font-weight:normal;font-size:1.1em}p{margin:0;text-indent:1.5em}p.first{text-indent:0}hr.scene{border:0;text-align:center;margin:1.2em 0}hr.scene:after{content:"* * *"}.u{text-decoration:underline}blockquote{margin:1em 2em}.title{text-align:center;margin-top:30%}.title h1{margin:0 0 .5em;font-size:2em}';
function chapterBody(ch) {
  let h = `<h1>${xml(ch.title)}</h1>\n`;
  ch.scenes.forEach((sc, si) => {
    if (si) h += '<hr class="scene"/>\n';
    let first = true;
    for (const b of sc.blocks) {
      if (b.kind === 'break') { h += '<hr class="scene"/>\n'; first = true; continue; }
      if (b.kind === 'h') { h += `<h2>${inlineHtml(b.runs)}</h2>\n`; first = true; continue; }
      if (b.kind === 'quote') { h += `<blockquote><p>${inlineHtml(b.runs)}</p></blockquote>\n`; continue; }
      h += `<p${first ? ' class="first"' : ''}>${inlineHtml(b.runs)}</p>\n`; first = false;
    }
  });
  return h;
}
function epub(store, book) {
  const chapters = gather(store, book);
  const uid = 'urn:quire:' + book.id;
  const css = EPUB_CSS;
  const page = (title, body) => `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en"><head><meta charset="UTF-8"/><title>${xml(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head><body>${body}</body></html>`;
  const files = [
    { name: 'mimetype', data: 'application/epub+zip', store: true },
    { name: 'META-INF/container.xml', data: '<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>' },
    { name: 'OEBPS/style.css', data: css },
    { name: 'OEBPS/title.xhtml', data: page(book.title, `<div class="title"><h1>${xml(book.title)}</h1>${book.author ? `<p class="first" style="text-align:center">${xml(book.author)}</p>` : ''}</div>`) },
  ];
  chapters.forEach((ch, i) => files.push({ name: `OEBPS/ch${i + 1}.xhtml`, data: page(ch.title, chapterBody(ch)) }));
  const nav = page('Contents', `<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${chapters.map((c, i) => `<li><a href="ch${i + 1}.xhtml">${xml(c.title)}</a></li>`).join('')}</ol></nav>`);
  files.push({ name: 'OEBPS/nav.xhtml', data: nav });
  files.push({ name: 'OEBPS/toc.ncx', data: `<?xml version="1.0" encoding="UTF-8"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${uid}"/></head><docTitle><text>${xml(book.title)}</text></docTitle><navMap>${chapters.map((c, i) => `<navPoint id="n${i + 1}" playOrder="${i + 1}"><navLabel><text>${xml(c.title)}</text></navLabel><content src="ch${i + 1}.xhtml"/></navPoint>`).join('')}</navMap></ncx>` });
  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  files.push({ name: 'OEBPS/content.opf', data: `<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">${uid}</dc:identifier><dc:title>${xml(book.title)}</dc:title>${book.author ? `<dc:creator>${xml(book.author)}</dc:creator>` : ''}<dc:language>en</dc:language><meta property="dcterms:modified">${modified}</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="css" href="style.css" media-type="text/css"/><item id="title" href="title.xhtml" media-type="application/xhtml+xml"/>${chapters.map((c, i) => `<item id="ch${i + 1}" href="ch${i + 1}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine toc="ncx"><itemref idref="title"/>${chapters.map((c, i) => `<itemref idref="ch${i + 1}"/>`).join('')}</spine></package>` });
  return zip(files);
}

// ---- print page: opens the browser's print dialog, where "Save as PDF" makes the PDF ----
function printPage(store, book, size) {
  const chapters = gather(store, book);
  const trim = size === 'letter' ? 'size: letter; margin: 1in' : 'size: 6in 9in; margin: 0.75in 0.6in 0.8in';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${xml(book.title)}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Literata:ital,opsz,wght@0,7..72,400;1,7..72,400&amp;display=swap">
<style>@page{${trim}}body{font-family:Literata,Georgia,serif;font-size:11pt;line-height:1.5;color:#000;margin:0}
.titlepage{height:100vh;display:flex;flex-direction:column;justify-content:center;text-align:center;break-after:page}
.titlepage h1{font-weight:400;font-size:28pt;margin:0 0 12pt}
section{break-before:page}h1{font-weight:400;text-align:center;font-size:18pt;margin:1.6in 0 .5in}h2{text-align:center;font-style:italic;font-weight:400;font-size:12pt}
p{margin:0;text-indent:1.4em;text-align:justify;hyphens:auto}p.first{text-indent:0}hr.scene{border:0;text-align:center;margin:12pt 0}hr.scene:after{content:"* * *"}.u{text-decoration:underline}blockquote{margin:8pt 2em}
.bar{position:fixed;top:12px;right:12px;font:14px system-ui;background:#2B2521;color:#fff;padding:10px 14px;border-radius:8px}@media print{.bar{display:none}}</style></head>
<body><div class="bar">Use “Save as PDF” in the print window.</div><div class="titlepage"><h1>${xml(book.title)}</h1>${book.author ? `<div>${xml(book.author)}</div>` : ''}</div>
${chapters.map(c => `<section>${chapterBody(c)}</section>`).join('\n')}
<script src="/print.js"></script></body></html>`;
}

// ---- in-app ebook preview: the same chapter pages and styles the .epub carries ----
function preview(store, book) {
  return { title: book.title, author: book.author || '', css: EPUB_CSS, chapters: gather(store, book).map(c => ({ title: c.title, html: chapterBody(c) })) };
}

module.exports = { zip, docx, epub, printPage, gather, preview };
