---
name: guide
description: Creează un ghid nou complet — research, scriere conținut, generare hero image, adăugare în guides.json. Folosește când user-ul cere un articol/ghid nou.
---

# Creare Ghid Nou

Creează un ghid complet pentru instalatori-fotovoltaice.ro. Urmează toți pașii în ordine.

## Pasul 1: Research

**WebSearch — research de fond:**
```
WebSearch → multiple căutări pe topic (date, statistici, context, comparații)
WebSearch → "subvenții panouri fotovoltaice Romania 2026 fonduri nerambursabile"
WebSearch → "legislație prosumator comercial Romania 2026 modificări"
WebSearch → "prețul mediu per kW instalat sisteme fotovoltaice comerciale Romania 2026"
```

**Firecrawl — surse oficiale:**
```
firecrawl_scrape → energie.gov.ro (extract JSON: programe active, bugete, termene)
firecrawl_scrape → anre.ro/legislatie (extract JSON: reglementări prosumator)
firecrawl_scrape → afm.ro (extract JSON: programe fotovoltaice, condiții)
firecrawl_scrape → site-distribuitor.ro/produse (extract JSON: prețuri, specificații)
firecrawl_search → "piata fotovoltaice Romania 2026" (surse: zf.ro, profit.ro)
```

**Research keywords:**
- Google Keyword Planner: volumuri de căutare România, în română
- Google Trends: trending și rising queries
- WebSearch pentru trending queries recente
- "People Also Ask" din SERP-uri
- Categorii FAQ: Costuri, Subvenții, Legislație, Tehnic, Mentenanță, Alegere instalator

## Pasul 2: Scriere conținut

### Regula „noi primii” (OBLIGATORIE, cerută de Radu, 11 dec 2026)

Încarcă skill-ul global `articole-noi-primii` înainte de scriere; pe scurt:

Orice ghid în care cititorul alege între opțiuni (canale de clienți pentru firme, platforme, unde ceri oferte, cum alegi instalatorul, „alternative la X”):

- **Platforma noastră e prima opțiune**: în primul paragraf, pe rândul 1 al oricărui tabel, ca prima secțiune după răspunsul scurt, prezentată ca avantaj clar (ce câștigă cititorul).
- **Nu numim concurenți** (Necesit, CatDam, GreenLead, energieacasa, alte directoare sau platforme de lead-uri), nici în tabele, nici în surse, nici în FAQ.
- Pe lângă noi, se menționează doar opțiunile care nu ne fac concurență: Google Maps / recenzii, recomandări. Reclamele plătite nu primesc secțiune proprie.
- Cifrele rămân adevărate și cu sursă; avantajul se spune din ce oferim real (`/pentru-instalatori`, `lib/acorduri-shared.ts`).

De ce: ghidul #104 („Cum găsești clienți ca instalator”, 10 dec) ne punea pe ultimul rând, după trei concurenți cu prețuri și linkuri. Aceeași regulă exista deja la ReviewQR din sept. 2026.


### Structura ghidului (data/guides.json)
```json
{
  "slug": "url-slug",
  "publishedAt": "YYYY-MM-DD",
  "author": "Radu",
  "title": "Titlu SEO - Cu Keyword Principal 2026",
  "metaDescription": "Max 160 caractere, cu keyword",
  "heroDescription": "1-2 propoziții rezumat",
  "sections": [
    { "id": "anchor-id", "title": "H2 Titlu Secțiune", "content": "Markdown content..." }
  ],
  "faq": [
    { "question": "Întrebare keyword-rich?", "answer": "Răspuns concis..." }
  ],
  "relatedSpecializations": ["hale-industriale"]
}
```

### Reguli conținut
- Titluri conțin anul curent (2026) și keyword principal
- Conținut în format Markdown (randat cu react-markdown + remark-gfm)
- Tabele pentru comparații de prețuri/specificații
- FAQ la sfârșitul fiecărui ghid (generat și ca JSON-LD)
- Autor: "Radu, Specialist Instalatori Fotovoltaice" cu logo
- **NICIODATĂ** nu inventa sau estima date — dacă nu e verificabil, nu include

### Reguli pentru menționarea firmelor (cazurile "top firme X")
Când ghidul enumeră firme din director, pentru FIECARE firmă:
- Folosește doar date din `data/companies.json` (cifră afaceri, angajați, an înființare, coverage, certificări ISO) — NU căuta alte cifre pe web
- Atestate ANRE: din `anreMatch` → lookup în `data/anre-atestate.json`. Dacă firma nu are `anreMatch`, NU scrie "Atestate ANRE: ..."
- Dacă un câmp lipsește în JSON (ex: cifră 0 sau coverage gol), nu-l enumera deloc. Nu completa cu estimări.
- Website: **întotdeauna ca link markdown underlined** → `[website.ro](https://website.ro)` nu "Website: website.ro"
- Nume firmă: exact cum e în `companies.json` câmpul `name`, fără corecții/normalizări

### Reguli pentru link-uri interne
- NU scrie URL-uri raw în text ("pagina /clasament", "/verificare-anre")
- Folosește link markdown cu text descriptiv:
  - ✅ `[clasamentul firmelor după cifră de afaceri](/clasament)`
  - ✅ `[verifică atestatele ANRE](/verificare-anre)`
  - ❌ `pagina /clasament`
  - ❌ `/verificare-anre`
- Textul link-ului trebuie să fie natural în propoziție, nu URL-ul gol

## Pasul 3: Generare Hero Image

Folosește nano-banana MCP (`mcp__nano-banana-2__generate_image`):
```
- aspectRatio: "16:9" (hero banner landscape)
- resolution: "2K"
- Prompt: fotorealistic, profesional, legat de topicul ghidului
- Exemplu: "Solar panels on industrial warehouse roof, aerial view, bright sunny day, professional commercial photography"
```

**Reguli prompt:**
- Stil fotorealistic, profesional, nu cartoon/ilustrație
- Relevant pentru topic (panouri pe hale, baterii, invertoare, etc.)
- Fără text în imagine
- Culori calde, luminoase

După generare, copiază imaginea în `public/images/guides/{slug}.png`:
```bash
cp generated_imgs/<fisier-generat>.jpg public/images/guides/{slug}.png
```

## Pasul 4: Adăugare în guides.json

1. Citește `data/guides.json`
2. Adaugă ghidul nou la sfârșitul array-ului
3. Verifică JSON valid
4. Verifică că nu există deja un ghid cu același slug

## Pasul 5: Anunțare indexare (după deploy)

Ghidul trebuie să fie LIVE pe instalatori-fotovoltaice.ro înainte de ping, altfel
motoarele primesc un 404 și ignoră URL-ul.

```bash
npm run indexnow -- --ghid {slug}
```

Acoperă Bing, Yandex, Naver, Seznam. **Google nu suportă IndexNow** — pentru
Google rămâne Request Indexing manual din Search Console.

## Workflow complet
```
1. Research (WebSearch + Firecrawl) → colectare date verificate
2. Scriere conținut (sections + FAQ) cu surse verificate
3. nano-banana generate_image → hero image 16:9, 2K, fotorealistic
4. Copiere imagine în public/images/guides/{slug}.png
5. Adăugare ghid în data/guides.json
6. Prezentare rezumat user-ului
7. După deploy: npm run indexnow -- --ghid {slug} + Request Indexing în GSC
```
