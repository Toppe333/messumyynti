import { beforeEach, describe, expect, it } from 'vitest';
import { db, useFreshDb } from './db';
import { addCard, getSelection, recordSale, saveCollection, saveOffer, setSelection } from './ops';
import { applyCsvImport, cardsToCsv, parseCsv, planCollections, planCsvImport, priceChange, sortByPriceChange } from './csv';
import { countsOf, currentCounts, exportAll, importAll, parseBackup } from './backup';
import { card } from '../test/fixtures';

let dbn = 0;
beforeEach(() => {
  useFreshDb(`test-io-${++dbn}`);
});

describe('CSV-jäsennys', () => {
  it('lainausmerkit, puolipisteet ja rivinvaihdot kentissä', () => {
    const rows = parseCsv('﻿a;b;c\r\n"x;y";"sanoi ""moi""";"rivi1\nrivi2"\r\n\r\n');
    expect(rows).toEqual([
      ['a', 'b', 'c'],
      ['x;y', 'sanoi "moi"', 'rivi1\nrivi2'],
    ]);
  });
  it('tunnistaa pilkkuerottimen, jos puolipistettä ei ole', () => {
    expect(parseCsv('nimi,hinta\nDitto,12')).toEqual([
      ['nimi', 'hinta'],
      ['Ditto', '12'],
    ]);
  });
});

describe('CSV-vienti', () => {
  it('BOM, puolipisteet, CRLF ja pilkkudesimaalit', () => {
    const csv = cardsToCsv([card({ id: 'x1', tag: 'a', name: 'Ditto; holo', priceCents: 1250, floorCents: 1000, quantity: 2, note: 'Sanoi "moi"' })]);
    expect(csv.startsWith('﻿id;tunniste;nimi;setti;numero;kieli;kunto;hinta;alaraja;kpl;muistiinpano;markkina_kunto;markkina_min;markkina_max;markkina_ka;markkina_mediaani;markkina_otos;markkina_pvm;cardmarket;pricecharting;pricecharting_raw;pricecharting_psa5;pricecharting_psa9;pricecharting_psa10\r\n')).toBe(true);
    expect(csv).toContain('x1;a;"Ditto; holo";Base Set;');
    expect(csv).toContain(';NM;12,50;10,00;2;"Sanoi ""moi""";;;;;;;;;;;;;\r\n');
  });
  it('vienti → tuonti on häviötön', async () => {
    const orig = [
      card({ id: 'r1', name: 'Mewtwo "GX"', note: 'rivi1\nrivi2', floorCents: null, priceCents: 5 }),
      card({ id: 'r2', tag: 'b2', name: 'Ääkkönen', language: 'JP', condition: 'PO', quantity: 0 }),
      card({ id: 'r3', name: 'Ditto', pcRawCents: 4378, pcPsa5Cents: null, pcPsa9Cents: 12000, pcPsa10Cents: 45050 }),
    ];
    const plan = planCsvImport(cardsToCsv(orig), []);
    expect(plan.counts.new).toBe(3);
    await applyCsvImport(plan);
    const back = await db.cards.orderBy('name').toArray();
    for (const o of orig) {
      const b = back.find((x) => x.id === o.id)!;
      const { createdAt: _a, updatedAt: _b, ...rest } = b;
      const { createdAt: _c, updatedAt: _d, ...want } = o;
      expect(rest).toMatchObject(want);
    }
  });
});

describe('CSV-tuonnin suunnitelma', () => {
  it('uudet, päivitykset, muuttumattomat, tuplat ja virheet', () => {
    const existing = [
      card({ id: 'e1', name: 'Ditto', set: 'Fossil', number: '3', priceCents: 4000 }),
      card({ id: 'e2', name: 'Mew', set: 'Promo', number: '8', priceCents: 2000 }),
    ];
    const text = [
      'id;nimi;setti;numero;kieli;kunto;hinta;kpl',
      'e1;Ditto;Fossil;3;EN;NM;45,00;1', // päivitys: hinta
      'e2;Mew;Promo;8;EN;NM;20;1', // ei muutosta
      ';Pikachu;Base Set;58;EN;EX;12.5;2', // uusi
      ';ditto;fossil;3;EN;NM;40;1', // tupla (kirjainkoko ei ratkaise)
      ';Charmander;Base;46;EN;XX;10;1', // virhe: kunto
      ';;Base;1;EN;NM;abc;1', // virheet: nimi ja hinta
      ';Bulbasaur;Base;44;EN;NM;;', // virhe: hinta puuttuu
    ].join('\n');
    const plan = planCsvImport(text, existing);
    expect(plan.headerErrors).toEqual([]);
    expect(plan.counts).toEqual({ new: 1, update: 1, unchanged: 1, duplicate: 1, error: 3 });
    const upd = plan.rows.find((r) => r.kind === 'update')!;
    expect(upd.changes).toEqual([{ field: 'priceCents', from: 4000, to: 4500 }]);
    const nw = plan.rows.find((r) => r.kind === 'new')!;
    expect(nw.fields).toMatchObject({ name: 'Pikachu', priceCents: 1250, quantity: 2, condition: 'EX', floorCents: null });
    expect(plan.rows.find((r) => r.line === 6)!.errors[0]).toMatch(/Tuntematon kunto/);
    expect(plan.rows.find((r) => r.line === 7)!.errors).toEqual(['Virheellinen hinta "abc"', 'Nimi puuttuu.']);
    expect(plan.rows.find((r) => r.line === 8)!.errors).toEqual(['Hinta puuttuu.']);
  });
  it('osittainen tiedosto päivittää vain annetut sarakkeet', () => {
    const existing = [card({ id: 'e1', name: 'Ditto', priceCents: 4000, note: 'säilyy' })];
    const plan = planCsvImport('id;hinta\ne1;50', existing);
    expect(plan.rows[0].kind).toBe('update');
    expect(plan.rows[0].changes).toEqual([{ field: 'priceCents', from: 4000, to: 5000 }]);
  });
  it('vaatii otsikon', () => {
    expect(planCsvImport('Ditto;12', []).headerErrors[0]).toMatch(/Otsikkorivi/);
    expect(planCsvImport('', []).headerErrors[0]).toMatch(/tyhjä/);
  });
  it('kertoo tuntemattomat sarakkeet ja hyväksyy englanninkieliset otsikot', () => {
    const plan = planCsvImport('name;price;condition;outo\nDitto;5;nm;x', []);
    expect(plan.unknownColumns).toEqual(['outo']);
    expect(plan.rows[0]).toMatchObject({ kind: 'new', fields: { name: 'Ditto', priceCents: 500, condition: 'NM' } });
  });
});

describe('oma tunniste', () => {
  it('tuodaan CSV:stä, ja eri tunnisteella oleva samanlainen kortti ei ole tupla', async () => {
    const plan1 = planCsvImport('tunniste;nimi;kunto;hinta\na;Ditto (Charmander);GD;14\nb;Ditto (Charmander);GD;14', []);
    expect(plan1.counts.new).toBe(2);
    await applyCsvImport(plan1);
    expect((await db.cards.toArray()).map((c) => c.tag).sort()).toEqual(['a', 'b']);
    const plan2 = planCsvImport('tunniste;nimi;kunto;hinta\na;Ditto (Charmander);GD;14\nc;Ditto (Charmander);GD;14', await db.cards.toArray());
    expect(plan2.rows.map((r) => r.kind)).toEqual(['duplicate', 'new']);
  });
  it('vanha kortti ilman tunnistetta päivittyy tunnisteella', () => {
    const old = { ...card({ id: 'o1' }) } as Partial<ReturnType<typeof card>>;
    delete old.tag;
    const plan = planCsvImport('id;tunniste\no1;a', [old as ReturnType<typeof card>]);
    expect(plan.rows[0].changes).toEqual([{ field: 'tag', from: '', to: 'a' }]);
  });
  it('varmuuskopio ilman tunnisteita kelpaa ja saa tyhjät tunnisteet', () => {
    const c = card({ id: 'z' }) as Partial<ReturnType<typeof card>>;
    delete c.tag;
    const r = parseBackup(JSON.stringify({ app: 'messumyynti', version: 1, exportedAt: '', cards: [c], collections: [], sales: [], selection: {} }));
    expect(r.ok && r.backup.cards[0].tag).toBe('');
  });
});

describe('markkinahinnan tuonti', () => {
  const head = 'id;markkina_kunto;markkina_min;markkina_max;markkina_ka;markkina_mediaani;markkina_otos;markkina_pvm;cardmarket;pricecharting';
  it('tallentaa haarukan, keskiarvon, mediaanin ja linkit eikä muuta hinta-arviota', async () => {
    const a = await addCard({ name: 'Ditto (Pikachu)', set: 'EX Delta Species', number: '63', language: 'EN', condition: 'EX', priceCents: 2000, floorCents: null, quantity: 1, note: '' });
    const plan = planCsvImport(`${head}\n${a.id};ex;17,50;26;21,20;21;9;30.12.2026;https://www.cardmarket.com/en/Pokemon/Products/Singles/EX-Delta-Species/Ditto-DS63;https://www.pricecharting.com/game/pokemon-delta-species/ditto-63`, await db.cards.toArray());
    expect(plan.counts.update).toBe(1);
    await applyCsvImport(plan);
    const c = (await db.cards.get(a.id))!;
    expect(c).toMatchObject({
      priceCents: 2000,
      marketCondition: 'EX',
      marketLowCents: 1750,
      marketHighCents: 2600,
      marketMeanCents: 2120,
      marketMedianCents: 2100,
      marketCount: 9,
      marketDate: '2026-12-30',
      cardmarketUrl: 'https://www.cardmarket.com/en/Pokemon/Products/Singles/EX-Delta-Species/Ditto-DS63',
    });
    // Vienti ja takaisintuonti: ei muutoksia.
    const again = planCsvImport(cardsToCsv([c]), [c]);
    expect(again.counts).toMatchObject({ unchanged: 1, update: 0, error: 0 });
  });
  it('hylkää vaarallisen linkin ja virheellisen päivämäärän', () => {
    const plan = planCsvImport(`${head}\nx;EX;1;2;1;1;3;32.1.2026;javascript:alert(1);`, [card({ id: 'x' })]);
    expect(plan.rows[0].kind).toBe('error');
    expect(plan.rows[0].errors.join(' ')).toMatch(/päivämäärä.*Linkin/);
  });
  it('vanha kortti ilman markkinatietoja on vientitiedostossa ennallaan', () => {
    const old = card({ id: 'o' });
    expect(planCsvImport(cardsToCsv([old]), [old]).counts.unchanged).toBe(1);
  });
  it('varmuuskopio hylkää muun kuin https-linkin', () => {
    const r = parseBackup(JSON.stringify({ app: 'messumyynti', version: 1, exportedAt: '', cards: [card({ id: 'z', cardmarketUrl: 'javascript:x' })], collections: [], sales: [], selection: {} }));
    expect(r.ok).toBe(false);
  });
});

describe('tarjoukset varmuuskopiossa', () => {
  it('viedään ja palautetaan; vanha varmuuskopio ilman tarjouksia kelpaa', async () => {
    const a = await addCard({ name: 'Ditto', set: '', number: '', language: 'EN', condition: 'EX', priceCents: 1000, floorCents: null, quantity: 1, note: '' });
    await saveOffer({ buyer: 'Pekka', note: '', amountCents: 900, selection: { [a.id]: 1 } });
    const b = await exportAll();
    expect(b.offers).toHaveLength(1);
    await db.offers.clear();
    const parsed = parseBackup(JSON.stringify(b));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) await importAll(parsed.backup);
    expect(await db.offers.count()).toBe(1);
    const { offers: _o, ...old } = b;
    const p2 = parseBackup(JSON.stringify(old));
    expect(p2.ok && p2.backup.offers).toEqual([]);
  });
});

describe('hintojen massapäivitys', () => {
  it('laskee muutoksen ja järjestää suurimman euromuutoksen ensin', () => {
    const existing = [
      card({ id: 'a', priceCents: 2000 }),
      card({ id: 'b', priceCents: 10000 }),
      card({ id: 'c', priceCents: 1000, note: 'x' }),
      card({ id: 'd', priceCents: 0 }),
    ];
    const plan = planCsvImport('id;hinta;muistiinpano\na;25;\nb;80;\nc;10;uusi\nd;5;', existing);
    const upd = plan.rows.filter((r) => r.kind === 'update');
    expect(priceChange(upd[0])).toEqual({ fromCents: 2000, toCents: 2500, diffCents: 500, percent: 25 });
    expect(priceChange(upd[1])).toEqual({ fromCents: 10000, toCents: 8000, diffCents: -2000, percent: -20 });
    expect(priceChange(upd[2])).toBeNull();
    expect(priceChange(upd[3])!.percent).toBeNull();
    expect(sortByPriceChange(upd).map((r) => r.id)).toEqual(['b', 'a', 'd', 'c']);
  });
  it('pelkkä id;hinta-tiedosto ei koske muihin kenttiin', async () => {
    const a = await addCard({ name: 'Ditto', set: 'Delta', number: '35', language: 'EN', condition: 'GD', priceCents: 2300, floorCents: 2000, quantity: 1, note: 'oma muistiinpano' });
    const plan = planCsvImport(`id;hinta\n${a.id};26,50`, await db.cards.toArray());
    await applyCsvImport(plan);
    const after = (await db.cards.get(a.id))!;
    expect(after).toMatchObject({ priceCents: 2650, floorCents: 2000, condition: 'GD', note: 'oma muistiinpano', quantity: 1 });
  });
});

describe('CSV-tuonnin suoritus', () => {
  it('päivittää, lisää ja käsittelee tuplat valinnan mukaan', async () => {
    const d = await addCard({ name: 'Ditto', set: 'Fossil', number: '3', language: 'EN', condition: 'NM', priceCents: 4000, floorCents: null, quantity: 1, note: '' });
    const text = [
      'id;nimi;setti;numero;kieli;kunto;hinta;kpl',
      `${d.id};Ditto;Fossil;3;EN;NM;45;1`,
      ';Ditto;Fossil;3;EN;NM;40;2',
      ';Ditto;Fossil;3;EN;NM;40;5',
      ';Pikachu;Base;58;EN;NM;10;1',
      ';Mew;Promo;8;EN;NM;20;1',
    ].join('\n');
    const plan = planCsvImport(text, await db.cards.toArray());
    const res = await applyCsvImport(plan, {
      duplicateActions: new Map([[3, 'increase']]), // rivi 4 jää oletukseksi = ohita
      excluded: new Set([6]),
    });
    expect(res).toEqual({ added: 1, updated: 1, increased: 1, skipped: 2, collectionsCreated: 0, collectionsUpdated: 0 });
    const ditto = (await db.cards.get(d.id))!;
    expect(ditto.priceCents).toBe(4500);
    expect(ditto.quantity).toBe(3);
    expect((await db.cards.toArray()).map((c) => c.name).sort()).toEqual(['Ditto', 'Pikachu']);
  });
  it('tupla lisättynä uutena saa oman id:n', async () => {
    await addCard({ name: 'Ditto', set: '', number: '', language: '', condition: 'NM', priceCents: 1, floorCents: null, quantity: 1, note: '' });
    const plan = planCsvImport('nimi;kunto;hinta\nDitto;NM;1', await db.cards.toArray());
    await applyCsvImport(plan, { duplicateActions: new Map([[2, 'add']]) });
    expect(await db.cards.count()).toBe(2);
  });
});

describe('CSV-tuonti kokoelmaksi', () => {
  it('luo kokoelman rivien kappalemäärillä ja kertoo sen esikatselussa', async () => {
    const text = [
      'nimi;setti;numero;kunto;hinta;kpl;kokoelma',
      'Ditto (Pikachu);Delta Species;63;NM;20;2;Ditto',
      'Ditto (Charmander);Delta Species;61;NM;15;4;Ditto',
      'Mew;Promo;8;NM;5;1;',
    ].join('\n');
    const plan = planCsvImport(text, []);
    expect(planCollections(plan)).toEqual([{ name: 'Ditto', rows: 2, pieces: 6 }]);
    const res = await applyCsvImport(plan);
    expect(res.collectionsCreated).toBe(1);
    const cols = await db.collections.toArray();
    expect(cols).toHaveLength(1);
    expect(cols[0].name).toBe('Ditto');
    const cards = await db.cards.toArray();
    const byName = new Map(cards.map((c) => [c.name, c.id]));
    expect(cols[0].items).toEqual(
      expect.arrayContaining([
        { cardId: byName.get('Ditto (Pikachu)'), quantity: 2 },
        { cardId: byName.get('Ditto (Charmander)'), quantity: 4 },
      ]),
    );
    expect(cols[0].items).toHaveLength(2);
  });
  it('täydentää samannimisen kokoelman ja ohitettu tupla liittyy olemassa olevana korttina', async () => {
    const a = await addCard({ name: 'Ditto', set: 'Delta Species', number: '35', language: 'EN', condition: 'NM', priceCents: 5000, floorCents: null, quantity: 1, note: '' });
    const b = await addCard({ name: 'Mew', set: 'Promo', number: '8', language: 'EN', condition: 'NM', priceCents: 500, floorCents: null, quantity: 1, note: '' });
    await saveCollection('ditto', { [b.id]: 1 }, 9000);
    const plan = planCsvImport('nimi;setti;numero;kieli;kunto;hinta;kpl;kokoelma\nDitto;Delta Species;35;EN;NM;50;1;Ditto', await db.cards.toArray());
    expect(plan.rows[0].kind).toBe('duplicate');
    const res = await applyCsvImport(plan);
    expect(res).toMatchObject({ skipped: 1, collectionsUpdated: 1, collectionsCreated: 0 });
    const col = (await db.collections.toArray())[0];
    expect(col.bundlePriceCents).toBe(9000);
    expect(col.items).toEqual(expect.arrayContaining([{ cardId: a.id, quantity: 1 }, { cardId: b.id, quantity: 1 }]));
  });
  it('pois jätetty tai virheellinen rivi ei tule kokoelmaan', async () => {
    const plan = planCsvImport('nimi;kunto;hinta;kokoelma\nA;NM;1;K\nB;XX;1;K\nC;NM;1;K', []);
    await applyCsvImport(plan, { excluded: new Set([4]) });
    const col = (await db.collections.toArray())[0];
    expect(col.items).toHaveLength(1);
  });
});

describe('JSON-varmuuskopio', () => {
  async function seed() {
    const a = await addCard({ name: 'Ditto', set: 'Fossil', number: '3', language: 'EN', condition: 'NM', priceCents: 4000, floorCents: 3000, quantity: 3, note: 'x' });
    const b = await addCard({ name: 'Mew', set: 'Promo', number: '8', language: 'JP', condition: 'EX', priceCents: 2000, floorCents: null, quantity: 1, note: '' });
    await saveCollection('Kokoelma', { [a.id]: 2, [b.id]: 1 }, 5000);
    await setSelection({ [a.id]: 1 });
    await recordSale(3500);
    await setSelection({ [b.id]: 1 });
    return { a, b };
  }

  it('vienti → tuonti palauttaa saman datan', async () => {
    await seed();
    const backup = await exportAll();
    const text = JSON.stringify(backup);
    useFreshDb(`test-io-${++dbn}`);
    const parsed = parseBackup(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    await importAll(parsed.backup);
    const again = await exportAll();
    expect({ ...again, exportedAt: '' }).toEqual({ ...backup, exportedAt: '' });
  });

  it('tuonti korvaa olemassa olevan datan ja vertailu näyttää määrät', async () => {
    await seed();
    const backup = await exportAll();
    await addCard({ name: 'Ylimääräinen', set: '', number: '', language: '', condition: 'NM', priceCents: 1, floorCents: null, quantity: 9, note: '' });
    expect(await currentCounts()).toEqual({ cards: 3, pieces: 2 + 1 + 9, collections: 1, sales: 1, offers: 0 });
    expect(countsOf(backup)).toEqual({ cards: 2, pieces: 3, collections: 1, sales: 1, offers: 0 });
    await importAll(backup);
    expect(await currentCounts()).toEqual(countsOf(backup));
  });

  it('pudottaa valinnasta kortit, joita ei ole', async () => {
    const { b } = await seed();
    const backup = await exportAll();
    backup.selection = { [b.id]: 1, puuttuva: 2 };
    await importAll(backup);
    expect(await getSelection()).toEqual({ [b.id]: 1 });
  });

  it('hylkää virheelliset tiedostot', () => {
    expect(parseBackup('ei jsonia')).toEqual({ ok: false, errors: ['Tiedosto ei ole kelvollista JSONia.'] });
    expect(parseBackup('{"app":"muu"}').ok).toBe(false);
    expect(parseBackup(JSON.stringify({ app: 'messumyynti', version: 99, cards: [], collections: [], sales: [] })).ok).toBe(false);
    const bad = { app: 'messumyynti', version: 1, cards: [{ id: 'x', name: 'Ditto', priceCents: 1.5 }], collections: [], sales: [], selection: {} };
    const r = parseBackup(JSON.stringify(bad));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.some((e) => e.includes('virheellinen hinta'))).toBe(true);
  });
});
