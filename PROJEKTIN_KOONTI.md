# Messumyynti – projektin koonti

PWA Pokémon-korttien myyntiin messuilla. Puhelimella, yhdellä kädellä, ostaja edessä.
Ei backendiä, ei kirjautumista, ei analytiikkaa. Data vain laitteen IndexedDB:ssä.

## Tila (29.12.2026)

Versio 0.1.0 on julkaistu osoitteessa https://toppe333.github.io/messumyynti/ (repo Toppe333/messumyynti, julkinen). Julkaisu tapahtuu GitHub Actionsilla jokaisella main-haaran pushilla, ja testit ajetaan ensin.

| Vaihe | Tila |
|---|---|
| Kortit: lisäys, muokkaus, poisto, haku, suodatus, järjestys | ✅ |
| Valinta, alapalkki, tarjousvertailu, alarajat | ✅ |
| Kokoelmat | ✅ |
| Myynti, peruminen, historia, päivän summa | ✅ |
| JSON-varmuuskopio, CSV-vienti/tuonti, CSV:n liittäminen | ✅ |
| PWA: manifest, kuvakkeet, service worker, offline | ✅ |
| Julkaisu (GitHub Pages) | ✅ 29.12.2026 |
| CSV-tuonnin kokoelma-sarake | ✅ |
| Oma tunniste (tarran kirjain) kortille: merkki listassa, haku, CSV-sarake | ✅ |
| Kokoelmasuodatin korttilistaan | ✅ |
| Markkinahinta (haarukka, ka, mediaani, otos, kunto, pvm) ja linkit Cardmarketiin ja PriceChartingiin | ✅ |
| Kortin pysyvä id näkyy pienenä muokkauslomakkeen alalaidassa | ✅ |
| Tarjoukset: tallennus valinnasta, vertailu kokoelmassa, hyväksy ja myy, hylkää | ✅ |
| Käytettävyyskierros 30.12.: tunniste tekstinä nimen perässä, poistoissa vahvistus ja 1,5 s Kumoa, kokoelman kortit valittavissa ja muokattavissa, suodattimet napeilla | ✅ |
| Paneelien sulku pyyhkäisemällä, taustan vierityksen esto, kuntoluokat PO → NM, Tarjoukset-välilehti kokoelmittain | ✅ |
| Korttilistan leveyskorjaus (pitkät nimet) | ✅ |
| Hintojen massapäivitys: muutos €/% suurin ensin, Valitse kaikki / Ei mitään | ✅ |

Tarkistettu:
- `npm test`: 50 testiä läpi. Kattaa summat, tarjousvertailun, varaston vähennyksen, myynnin perumisen sekä CSV- ja JSON-tuonnin ja -viennin.
- `npm run build`: läpi (tsc + vite build, service workerin ennakkovälimuistissa 19 tiedostoa).
- Offline: headless Chrome latasi sovelluksen, palvelin pysäytettiin ja sivu ladattiin uudelleen. Sivu tuli service workerilta ja tallennettu kortti oli tallessa.
- Käyttöliittymä käytiin läpi 390 × 844 -näkymässä vaaleassa ja tummassa teemassa.

Ei vielä testattu oikealla puhelimella. Ennen messuja kannattaa kokeilla vähintään iPhonen kotinäyttöasennus, offline-käynnistys lentotilassa ja varmuuskopion vienti iCloud Driveen.

## Käynnistys kehityskoneella

```bash
npm install          # asentaa riippuvuudet
npm run dev          # kehityspalvelin, http://localhost:5173
npm test             # testit
npm run build        # tuotantoversio kansioon dist/
npm run preview      # tuotantoversio paikallisesti, http://localhost:4173 (service worker toimii)
npm run icons        # luo PNG-kuvakkeet public/favicon.svg:stä
```

## Rakenne

```
src/lib/        logiikka ilman käyttöliittymää (kaikki testattu)
  money.ts      sentit ⇄ teksti, pilkku ja piste
  calc.ts       summat, tarjousvertailu, alarajat, kokoelmavertailu, haku
  db.ts         Dexie-tietokanta (cards, collections, sales, meta)
  ops.ts        valinta, kokoelmat, myynti ja peruminen (transaktioina)
  csv.ts        CSV-vienti, jäsennys, tuontisuunnitelma ja sen suoritus
  backup.ts     JSON-varmuuskopio ja sen tarkistus
src/views/      näkymät: kortit, valinta, kokoelmat, myynnit, asetukset, tuonnit
src/components/ yhteiset osat: paneeli, rahakenttä, määräsäädin, ilmoitukset
```

## Päätökset

- **Raha** tallennetaan sentteinä kokonaislukuina. Syötteenä kelpaa `12,50`, `12.5` tai `12`. Tuhaterottimia ei hyväksytä, koska `1.250` olisi monitulkintainen.
- **Prosenttiero** pyöristetään kokonaisluvuksi, puolikkaat poispäin nollasta. Jos vertailukohta on 0 €, prosenttia ei näytetä.
- **Napautus** valitsee yhden kappaleen. Määrää säädetään erittelyssä, eikä se voi ylittää varastoa. Loppunutta korttia ei voi valita.
- **"Valitse kaikki näkyvät"** lisää haun ja suodatuksen tulokset, joita on varastossa. Jo valittujen määrä säilyy.
- **Valinta** tallennetaan IndexedDB:hen (meta/selection), joten se säilyy haun vaihtuessa ja sovelluksen sulkeutuessa.
- **Tyhjennys** näyttää 8 sekunnin "Kumoa"-ilmoituksen.
- **Alarajat** ovat paneelin omaa tilaa, joten ne piiloutuvat aina, kun paneeli suljetaan. Jos jokin alaraja puuttuu, sovellus kertoo montako puuttuu ja näyttää tiedossa olevien summan erikseen, ei kokonaissummana.
- **Kokoelma valintaan**: kunkin kortin määräksi tulee vähintään kokoelman määrä, enintään varasto. Toinen napautus ei tuplaa valintaa. Tallennettu kokoelma ei muutu.
- **Oma tunniste** on vapaa lyhyt teksti (enintään 12 merkkiä). Haku pelkällä tunnisteella ("a") näyttää vain sen tunnisteen kortit; "charmander a" rajaa yhteen korttiin. "Tallenna ja lisää seuraava" ehdottaa seuraavaa tunnistetta (a → b, 1 → 2). Lomake varoittaa, jos samanlaisella kortilla on jo sama tunniste. Vanhat kortit ja varmuuskopiot ilman tunnistetta toimivat (tyhjä tunniste).
- **Kokoelmasuodatin** näyttää vain valitun kokoelman kortit. Poistettu kokoelma ei suodata.
- **Tarjoukset** tallennetaan valinnasta (nimi, ostaja, summa, muistiinpano). Nimi on lyhyt vapaa tunniste (enintään 20 merkkiä, esim. "T1"), joka näkyy merkkinä tarjousrivin alussa. Tarjous muistaa kortit ja määrät. Valinta säilyy tallennuksen jälkeen, jotta saman korttijoukon voi kirjata toiselle ostajalle.
- **Tarjousten vertailuluku** = tarjous ÷ tarjottujen korttien arvo (esim. 80 € / 90 € = 89 %). Suurempi on parempi. Pohjana on oma hinta-arvio tai markkinamediaani (valinta muistetaan; mediaanin puuttuessa käytetään hinta-arviota). Arvot lasketaan korttien nykyisistä hinnoista.
- **Kokoelman tarjoukset**: näkyvät kaikki tarjoukset, joissa on ainakin yksi kokoelman kortti. Kokonaan kokoelman sisällä oleville näytetään lisäksi korttien osuus kokoelman arvosta ja "yhteensä" = tarjous + kokoelmaan jäävien korttien arvo. Osittaiset ("sisältää muita kortteja") ovat listan lopussa, eikä niitä merkitä parhaaksi. Kokoelman korttilistassa näkyy jokaisen kortin osuus kokoelman arvosta.
- **Hyväksy ja myy** kirjaa myynnin tarjouksen summalla. Muut tarjoukset, joiden kortteja ei enää ole varastossa, merkitään eikä niitä voi hyväksyä. Myynnin peruminen palauttaa tarjouksen avoimeksi. Tarjoukset ovat JSON-varmuuskopiossa (vanhat varmuuskopiot ilman tarjouksia kelpaavat).
- **Yksi rivi = yksi fyysinen kortti.** Siksi muokkauslomakkeessa ei ole kappalemäärää eikä kieltä (aina EN), ja setti näkyy muokatessa pelkkänä tekstinä. Uuden kortin lisäyksessä setti syötetään, kieleksi tulee EN ja määräksi 1. Korttilistassa ei näytetä kieltä eikä kappalemääriä, vain "Loppu".
- **Poistot valinnasta** (✕, Tyhjennä, kokoelman Poista valinnat) vaativat toisen napautuksen, ja niiden jälkeen näkyy Kumoa 1,5 sekunnin ajan.
- **Suodattimet** ovat nappeja eivätkä alasvetovalikoita: iPhonen kotinäyttösovelluksessa valikko aukesi vasta toisella napautuksella. Loppuneet kortit piilotetaan oletuksena (vanhat tallennetut suodattimet päivitetään kerran).
- Valinnan kokoelmaosuma ("Vastaa kokoelmaa") poistettiin käyttäjän pyynnöstä; pakettihintavertailu ei siksi enää näy valinnassa.
- **Paneelit** sulkeutuvat pyyhkäisemällä alas otsikosta, tai sisällöstä kun se on vieritetty ylös asti. Alla oleva sivu ei vierity paneelin ollessa auki.
- **Kuntoluokat** näytetään huonoimmasta parhaaseen: PO, PL, LP, GD, EX, NM.
- **Tarjoukset-välilehti** näkyy alapalkissa, kun avoimia tarjouksia on vähintään yksi (merkissä avointen määrä). Välilehti kokoaa tarjoukset kokoelmittain (avointen määrä, paras suhde, kokoelman arvo); kokoelmaa napauttamalla avautuu sen tarjousten vertailu ja korttien arvot ja osuudet. Kokoelmattomat tarjoukset ovat ryhmässä "Muut tarjoukset".
- **Tarjousrivi**: tiedot (nimi, ostaja, päivä, merkit) vasemmalla, luvut oikealla: vertailuprosentti isona, alla tarjous ja suluissa korttien arvo. Kortit ja kokoelmaosuus avautuvat "N korttia ▾" -napista. Täsmälleen samoja kortteja koskevat avoimet tarjoukset saavat saman taustavärin (ei erillistä merkkiä, ei päivämäärää eikä "Paras suhde" -merkkiä rivillä). Tarjousikkunassa Nimi ja Ostaja ovat ylimpänä, ja lopussa on "Muut tarjoukset": avoimet tarjoukset samoista korteista (värillä) ja samasta kokoelmasta; niistä voi avata toisen tarjouksen. Laskentaselitys on taitettu "Miten lasketaan?" -linkin taakse.
- **Muistiinpanot CSV:ssä**: rivinvaihdot säilyvät, kun kenttä on lainausmerkeissä. Claude kirjoittaa hintamuistiinpanot monirivisinä eikä merkitse dollarihintoja.
- **Pakettihinta** on vertailukohtana vain, kun valinta vastaa kokoelmaa täsmälleen (samat kortit, samat määrät).
- **Myynti** kopioi nimen, määrän ja hinta-arvion myyntihetkeltä. Lisäksi tallennetaan `cardId`, jotta peruminen palauttaa oikean kortin. Loppunut kortti jää listaan "Loppu"-merkinnällä.
- **Myynnin peruminen** koskee viimeisintä myyntiä. Jos kortti on poistettu välissä, sitä ei voi palauttaa, ja käyttäjälle kerrotaan siitä.
- **JSON-tuonti** korvaa kaiken datan. Ennen vahvistusta näytetään vertailu nykyiseen.
- **Pysyvä tallennus** pyydetään käynnistyksessä (`navigator.storage.persist()`). Tila näkyy Asetuksissa.
- **Tiedostojen vienti** avaa puhelimessa jakovalikon (Tallenna tiedostoihin, AirDrop). Muualla tiedosto ladataan.
- **Kuvake** on oma (€-hintalappu). Siinä ei käytetä Pokémon-tunnuksia.

## Korttien lisääminen Clauden kautta

Käyttäjä lisää kortteja itse sovelluksessa. Lisäksi hän voi pyytää Claudea tekemään lisäys- tai muutostiedoston.

- **Tiedostojen paikka:** `../Messumyynti-data/`, repon ulkopuolella. Korttidataa ei koskaan viedä repoon. `.gitignore` estää varmuuden vuoksi myös `*.csv`-tiedostot ja varmuuskopio-JSONit.
- **Tiedostot puhelimeen** saa kahdella tavalla:
  - kopioi teksti Macilla, ja Applen jaettu leikepöytä vie sen puhelimeen, jossa valitaan Asetukset → "Liitä CSV-teksti"
  - lähetä tiedosto AirDropilla tai iCloud Driven kautta, ja valitse sovelluksessa "Tuo CSV-tiedosto"
- **Olemassa olevien korttien muokkaus:**
  1. Vie kortit sovelluksesta (Asetukset → Vie kortit (CSV)) Macille.
  2. Claude muokkaa tiedoston. Rivit pitävät id:nsä.
  3. Tuo tiedosto takaisin.

### CSV-muoto

- Erotin `;`. Sovellus tunnistaa myös `,` ja tabulaattorin, jos otsikossa ei ole puolipistettä.
- Merkistö UTF-8. Vienti lisää BOMin ja CRLF-rivinvaihdot Exceliä varten.
- Ensimmäinen rivi on otsikko. Sarakkeet tunnistetaan nimestä, joten järjestys on vapaa ja sarakkeita voi jättää pois.

```
id;tunniste;nimi;setti;numero;kieli;kunto;hinta;alaraja;kpl;muistiinpano;markkina_kunto;markkina_min;markkina_max;markkina_ka;markkina_mediaani;markkina_otos;markkina_pvm;cardmarket;pricecharting
```

| Sarake | Merkitys | Uudella rivillä |
|---|---|---|
| id | Sovelluksen sisäinen id. Jos id löytyy, rivi päivittää kortin. | tyhjä |
| tunniste | Oma tunniste, esim. kortin tarran kirjain "a". Näkyy merkkinä nimen edessä ja toimii hakusanana. Erottaa samanlaiset kortit, joten sama kortti eri tunnisteella ei ole tupla. Aliakset: oma tunniste, tag. | tyhjä |
| nimi | Kortin nimi | pakollinen |
| setti, numero, kieli, muistiinpano | Vapaata tekstiä | valinnainen |
| kunto | NM, EX, GD, LP, PL tai PO (kirjainkoko vapaa) | pakollinen |
| hinta | Hinta-arvio euroina, `12,50` tai `12.50` | pakollinen |
| alaraja | Alarajahinta euroina, tyhjä = ei alarajaa | valinnainen |
| kpl | Kappalemäärä, kokonaisluku | valinnainen, oletus 1 |
| markkina_kunto | Kunto, jolle markkinahinta haettiin. Lomake varoittaa, jos kortin kunto on myöhemmin eri. | tyhjä |
| markkina_min, markkina_max, markkina_ka, markkina_mediaani | Tarjousten haarukka, keskiarvo ja mediaani euroina poikkeavien poiston jälkeen. Tyhjä poistaa arvon. | tyhjä |
| markkina_otos | Montako tarjousta laskennassa oli. | tyhjä |
| pricecharting_raw, pricecharting_psa5, pricecharting_psa9, pricecharting_psa10 | PriceChartingin greidaamaton hinta ja PSA 5/9/10 euroina (dollareista EKP:n kurssilla). Tyhjä poistaa arvon. | tyhjä |
| markkina_pvm | Hakupäivä, 30.12.2026 tai 2026-12-30. | tyhjä |
| cardmarket, pricecharting | Linkit kortin sivuille. Vain https://-linkit hyväksytään. | tyhjä |
| kokoelma | Vain tuonnissa: samannimiset rivit kootaan kokoelmaksi rivien kappalemäärillä. Jos samanniminen kokoelma on jo olemassa, sitä täydennetään. | valinnainen |

Sallitut englanninkieliset otsikot: name, set, number, language, condition, price, floor, quantity, note, collection.

**Tuontisäännöt:**
- Jos rivin id löytyy sovelluksesta, rivi päivittää vain tiedostossa olevat sarakkeet. Esimerkiksi tiedosto, jossa on vain sarakkeet `id;hinta`, muuttaa pelkät hinnat. Esikatselu näyttää muutokset kentittäin (vanha → uusi).
- Rivi ilman id:tä lisätään uutena.
- Jos uusi rivi vastaa jo olemassa olevaa korttia (sama nimi, setti, numero, kieli ja kunto), esikatselu merkitsee sen mahdolliseksi tuplaksi. Käyttäjä valitsee "Ohita" (oletus), "Lisää määrään" tai "Uutena".
- Kokoelma-sarakkeen rivit liitetään kokoelmaan, vaikka kortti olisi jo olemassa (ohitettu tupla tai ennallaan pysyvä rivi). Esikatselu kertoo, luodaanko uusi kokoelma vai täydennetäänkö vanhaa.
- Virheelliset rivit näytetään syineen eikä niitä tuoda. Yksittäisiä rivejä voi jättää tuomatta valintaruudusta.

### Esimerkki: Clauden lisäystiedosto

```
nimi;setti;numero;kieli;kunto;hinta;alaraja;kpl;muistiinpano
Ditto;Fossil;3;EN;NM;40,00;30,00;1;
Pikachu;Base Set;58;EN;EX;12,50;;2;
```

### Markkinahinnan haku (Claude)

Markkinahinta tallennetaan erilleen omasta hinta-arviosta. Tuonti ei muuta hinta-arviota, ellei tiedostossa ole hinta-saraketta. Lomakkeessa näkyy haarukka, keskiarvo, mediaani, oman arvion ero mediaaniin ja painike "Käytä mediaania hinta-arviona".

Sovittu menetelmä (30.12.2026):
1. Lähtötieto on sovelluksen CSV-vienti. Jokainen rivi haetaan omana korttinaan, ja id säilytetään.
2. Cardmarketin tuotesivu: setti, numero ja reverse holo -tieto. Suodattimet: kortin kieli (`language=1` = englanti) ja `isReverseHolo=Y/N`.
3. Mukaan otetaan **vain täsmälleen kortin kuntoiset tarjoukset** (EX-kortille vain EX, ei NM:ää). Cardmarketin `minCondition` on "vähintään"-suodatin, joten kunto tarkistetaan jokaiselta tarjousriviltä.
4. Poikkeavat poistetaan Tukeyn säännöllä (yli 1,5 × IQR kvartiilien ulkopuolella). Alle neljästä tarjouksesta ei poisteta mitään. Laskenta on tiedostossa `src/lib/market.ts` (`marketStats`), ja sitä käytetään myös hakuun.
5. Palautetaan haarukka, keskiarvo, mediaani, otos, kunto, päivämäärä sekä linkit Cardmarketiin ja PriceChartingiin. Tiedostossa on id ja markkinasarakkeet, ei muita sarakkeita.
6. Jos sopivia tarjouksia ei löydy, markkinasarakkeet jätetään tyhjiksi ja syy kerrotaan käyttäjälle.
7. Greidatut tarjoukset (kommentissa PSA/BGS/CGC/SGC/"GRAAD" ja numero) jätetään pois. Kieli rajataan englantiin `language=1`-suodattimella. Jos sivulla on "Show more results", se avataan loppuun asti.
8. PriceChartingista (Claude in Chromessa, `#full-prices`-taulukko) haetaan Ungraded, Grade 5, Grade 9 ja PSA 10, ja ne muunnetaan euroiksi EKP:n viimeisimmällä kurssilla.
9. Kun käyttäjä pyytää uudet hinta-arviot (1.1.2027): hinta = Cardmarketin mediaani, pyöristettynä täysiin euroihin (alle 10 € puoliin euroihin). Hinta-arviota voi muokata itse; haetut tiedot säilyvät kortilla.

Kortin lomakkeen Hintatiedot-laatikko näyttää Cardmarketin vaihteluvälin, mediaanin ja keskiarvon sekä PriceChartingin Raw-, PSA 5-, PSA 9- ja PSA 10-hinnat, ja siinä on napit "Käytä mediaania" ja "Käytä keskiarvoa".

### Hintojen massapäivitys ennen messuja

1. Käyttäjä vie puhelimesta Asetukset → Vie kortit (CSV) ja siirtää tiedoston AirDropilla kansioon `Messumyynti-data/`.
2. Claude hakee jokaiselle kortille ajantasaisen hinnan Cardmarketista kortin setin, numeron, kielen, kunnon ja reverse holo -tiedon perusteella. PriceCharting toimii vertailuna. Claude antaa käyttäjälle vertailutaulukon (vanha, uusi, ero), jossa suurimmat muutokset ovat ensin.
3. Claude tekee tiedoston, jossa on vain sarakkeet `id;hinta`. Tuonti muuttaa pelkät hinnat. Esikatselu järjestää rivit suurimmasta euromuutoksesta alkaen, ja rivejä voi valita yksitellen tai kerralla.

Cardmarket-haku: hae vain Claude in Chromessa, kun käyttäjä on kuitannut Cloudflare-tarkistuksen. Lataa sivut yksi kerrallaan tavallisina sivulatauksina, koska nopea fetch()-sivutus aiheuttaa eston. Tuotesivun osoite on muotoa `/en/Pokemon/Products/Singles/EX-Delta-Species/Ditto-DS61?language=1&minCondition=4&isReverseHolo=N`.

## Tunnetut rajoitukset ja riskit

- **iPhonen tallennustila:** kotinäytön sovelluksella ja Safarilla on eri tallennustila. Kortit pitää syöttää kotinäytöltä avattuun sovellukseen.
- **Osoitteen vaihto:** jos julkaisuosoite vaihtuu, selain näkee sen uutena sivustona ja data jää vanhaan osoitteeseen. Data siirretään vanhasta osoitteesta JSON-varmuuskopiolla. Osoite kannattaa valita kerralla.
- **Excel ja numerot:** Excel voi tulkita korttinumeron kuten `1/12` päivämääräksi. Jos CSV:tä muokataan Excelissä, numero-sarake kannattaa muotoilla tekstiksi ennen tallennusta.
- **Selainpaneeli:** Claude-sovelluksen selainpaneeli ei tue service workeria, joten offline testataan headless-Chromella.

## Julkaisu

Valittu GitHub Pages. Commitit tehdään GitHubin no-reply-osoitteella (asetettu repon `git config user.email`).

### Alkuperäinen vertailu

**Suositus: GitHub Pages GitHub Actionsilla.**

- Ilmainen, HTTPS valmiina, eikä erillistä CLI:tä tarvita.
- Build ajetaan GitHubissa jokaisella pushilla.
- `base: './'` toimii alikansiossa (`<käyttäjä>.github.io/messumyynti/`).
- Ilmaisella tilillä Pages vaatii julkisen repon. Repoon menee vain koodi, ei korttidataa.

**Vaihtoehto: Firebase Hosting.**

- Repo voi olla yksityinen, ja osoite on oma (`<projekti>.web.app`).
- Vaatii Google-tilin, Firebase-projektin ja `firebase-tools`-CLI:n.
- Julkaisu tehdään omalta koneelta komennolla `firebase deploy`.

Kumpikin toimii. Valinta riippuu siitä, saako koodi olla julkista.

## Seuraavat vaiheet

2. Asenna sovellus iPhonen kotinäytölle ja testaa lentotilassa.
3. Syötä tai tuo kortit ja tee ensimmäinen varmuuskopio.
4. Käytä messuilla ja kirjaa havainnot tähän tiedostoon.
