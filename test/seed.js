// Fills a fresh Quire with a sample book (for screenshots and testing). Usage: node test/seed.js http://localhost:8112
const base = process.argv[2] || 'http://localhost:8112';
let cookie = '';
async function call(path, method = 'GET', body) {
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const j = await r.json(); if (!r.ok) throw new Error(path + ': ' + j.error); return j;
}
(async () => {
  try { await call('/api/setup', 'POST', { name: 'Sample Writer', password: 'secret1' }); } catch { await call('/api/login', 'POST', { password: 'secret1' }); }
  await call('/api/settings', 'PUT', { dailyGoal: 1500 });
  const book = await call('/api/books', 'POST', { title: 'The Lantern Keeper', author: 'Sample Writer' });
  const B = p => `/api/books/${book.id}${p}`;
  const full = (await call(B(''))).book;
  const ent = {};
  for (const [kind, name, role, color, fields, body] of [
    ['character', 'Mara Quill', 'Protagonist', '#8A2E28', [['Age', '29'], ['Wants', 'To learn where her brother went'], ['Fears', 'Deep water; being lied to'], ['Habit', 'Rubs ink from her thumb when nervous']], 'Raised by her older brother after their parents drowned. Careful, stubborn, trusts documents more than people.'],
    ['character', 'Old Tobin', 'The keeper', '#5B6B4E', [['Age', '71'], ['Eyes', 'Pale grey'], ['Limp', 'Left leg, from the 1952 wreck']], 'Knows who rode the night ferry.'],
    ['character', 'Elias Quill', 'Missing brother', '#C9902E', [['Age', '34']], 'Left the island by rowboat the night of the storm.'],
    ['place', 'Harrow Pier', 'Where the ferry docks', '', [['Smells / sounds', 'Tar, gulls, the bell buoy']], ''],
    ['lore', 'The Lamp', 'Only turns for those who owe the sea', '#5E7391', [], ''],
  ]) ent[name] = await call(B('/bible'), 'POST', { kind, name, role, color, fields: fields.map(([k, v]) => ({ k, v })), body });
  const chapters = [
    ['1 · The Island', [['Arrival at Harrow', 'Mara lands on Harrow with her brother’s last letter and no place to stay.', 'done', 2000], ['The Keeper’s Cottage', 'Tobin rents her the cottage under the dark lighthouse and warns her off the tower.', 'done', 2000]]],
    ['2 · Salt Letters', [['A Letter in the Wall', 'Behind a loose stone she finds letters her brother never sent.', 'revised', 2500], ['Market Day', 'The islanders go quiet when she says his name.', 'drafting', 2500]]],
    ['3 · The Light', [['Tobin Refuses', 'Tobin will not light the lamp, and will not say why.', 'drafting', 1800], ['The Night Ferry', 'Mara waits for the night ferry. The light begins to turn on its own.', 'drafting', 1200], ['What the Lamp Wants', 'Reveal: the light only turns for someone who owes the sea.', 'idea', 2000]]],
  ];
  const para = 'The ferry ran once after dark, and only if the keeper lit the lamp. Mara had never seen it lit. She stood on the slick boards of the pier with her coat buttoned to the throat and watched the tower, the way you watch a stove you are sure is cold.';
  let first = true;
  for (const [ct, scenes] of chapters) {
    let ch;
    if (first) { ch = full.chapters[0]; await call(B('/structure'), 'PUT', { chapters: [{ id: ch.id, title: ct, scenes: [] }] }); first = false; }
    else ch = await call(B('/chapters'), 'POST', { title: ct });
    for (const [title, synopsis, status, goal] of scenes) {
      const s = await call(B('/scenes'), 'POST', { chapter: ch.id, title });
      await call(B('/scenes/' + s.id), 'PATCH', { synopsis, status, goal, pov: title === 'Tobin Refuses' ? 'Old Tobin' : 'Mara Quill', links: [ent['Mara Quill'].id, ...(title.includes('Ferry') ? [ent['Old Tobin'].id, ent['Harrow Pier'].id] : [])] });
      if (status !== 'idea') {
        const n = title === 'The Night Ferry' ? 4 : 8;
        const html = title === 'The Night Ferry'
          ? `<p>${para}</p><p>“You’re early,” said a voice behind her. Old Tobin, with his tin lantern and his limp, came down the steps one at a time. “Or late. Depends what you came for.”</p><p>“My brother,” she said. He crossed on the ferry the night of the storm, and nobody on this island will tell me where it took him.</p><p>Tobin looked past her at the water. Up on the headland, slow as a held breath, a light began to <em>turn</em>.</p>`
          : Array.from({ length: n }, () => `<p>${para}</p>`).join('');
        await call(B('/scenes/' + s.id + '/text'), 'PUT', { html });
      }
    }
  }
  for (const [text, tags] of [
    ['Tobin limps on the left. Make sure Ch 2 matches.', ['b:' + ent['Old Tobin'].id]],
    ['“The sea keeps what it’s owed.” Opening line for Ch 4?', []],
    ['Mara keeps Elias’s compass. Use it in the ferry scene.', ['b:' + ent['Mara Quill'].id]],
    ['What if Elias wrote the letters to her, not to the islanders?', ['b:' + ent['Elias Quill'].id, 'b:' + ent['Mara Quill'].id]],
  ]) await call(B('/notes'), 'POST', { text, tags });
  await call(B('/research'), 'POST', { name: 'Lighthouse keeping in the 1950s', url: 'https://en.wikipedia.org/wiki/Lighthouse_keeper', tags: ['b:' + ent['Old Tobin'].id] });
  await call(B(''), 'PUT', { target: 80000, deadline: '2027-06-01' });
  console.log('seeded', book.id);
})().catch(e => { console.error(e); process.exit(1); });
