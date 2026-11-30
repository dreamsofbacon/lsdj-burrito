// SPDX-License-Identifier: GPL-3.0-only
// Page data (lsdj/page-data.js) saved and loaded back: library entries kept exactly (id, added, fields, bytes),
// settings set, others kept. In the browser (harness/rt_check.html?m=page-data-ui&s=runPageDataUiTests).
import {savePageData, loadPageData} from '../lsdj/page-data.js';
import {libraryFiles, addToLibrary, removeFromLibrary, updateLibrary} from '../lsdj/kit-library.js';

const assert = (c, m) => { if (!c) throw Error(m); };
export async function runPageDataUiTests() {
  assert(['localhost', '127.0.0.1'].includes(location.hostname), 'a local preview only');
  const bytes = Uint8Array.from({length: 70000}, (_, i) => (i * 7 + 3) & 255);
  const e = await addToLibrary('rom', 'page-data test.gb', bytes);
  await updateLibrary(e.id, {label: 'TESTCART', kits: [8, 9]});
  localStorage.setItem('page-data-test', 'one'); localStorage.setItem('page-data-keep', 'here');
  try {
    const saved = await savePageData();
    assert(/^lsdj-burrito-page-data-\d{4}-\d\d-\d\d\.json$/.test(saved.name) && saved.files >= 1 && saved.settings >= 2, `saved: ${JSON.stringify({...saved, bytes: saved.bytes.length})}`);
    await removeFromLibrary(e.id);
    localStorage.setItem('page-data-test', 'changed'); localStorage.removeItem('page-data-keep'); localStorage.setItem('page-data-other', 'stays');
    const r = await loadPageData(new TextDecoder().decode(saved.bytes));
    assert(r.added >= 1 && r.files === saved.files, `loaded: ${JSON.stringify(r)}`);
    const back = (await libraryFiles()).find(x => x.id === e.id);
    assert(back && back.added === e.added && back.label === 'TESTCART' && back.kits.join() === '8,9' && back.kind === 'rom', `entry kept exactly: ${JSON.stringify({...back, bytes: undefined})}`);
    assert(back.bytes.length === bytes.length && back.bytes.every((b, i) => b === bytes[i]), 'bytes kept');
    assert(localStorage.getItem('page-data-test') === 'one' && localStorage.getItem('page-data-keep') === 'here' && localStorage.getItem('page-data-other') === 'stays',
      'settings set from the file, others kept');
    let threw = '';
    try { await loadPageData('{"format":"lsdj-burrito-backup","version":1}'); } catch (err) { threw = err.message; }
    assert(/isn't an LSDJ Burrito page-data file/.test(threw), `another file refused: ${threw}`);
    return 'PASS page data: saved and loaded back (library entries exact, bytes, settings set and others kept), another file refused';
  } finally {
    await removeFromLibrary(e.id);
    for (const k of ['page-data-test', 'page-data-keep', 'page-data-other']) localStorage.removeItem(k);
  }
}
