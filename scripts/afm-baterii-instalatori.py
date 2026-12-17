#!/usr/bin/env python3
"""
Lista AFM a instalatorilor aprobați la Casa Verde Baterii → data/afm-baterii-instalatori.json
+ firmele noastre de pe listă → data/afm-baterii-firme-platforma.json (doar slug-uri, pentru badge).

Folosire (17 dec 2026, prima listă):
  curl -A "Mozilla/5.0" -e https://www.afm.ro/baterii_instalatori_cereri_aprobate.php \
       -o aprobati.pdf https://www.afm.ro/main/programe/baterii/2026/baterii_instalatori_cereri_aprobate-2026_12_17.pdf
  (la fel pentru respinși; fără User-Agent de browser AFM răspunde cu „WAF Forbidden”)
  pdftotext -layout aprobati.pdf aprobati.txt; pdftotext -layout respinsi.pdf respinsi.txt
  python3 scripts/afm-baterii-instalatori.py aprobati.txt respinsi.txt 2026-12-17 <url pdf aprobați>

Potrivirea cu firmele noastre e pe denumire (denumirile de firmă sunt unice în România, ONRC),
iar județul e doar control. AFM nu publică CUI-ul în listă.
"""
import json, re, sys, unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# Potriviri pe nume care NU sunt aceeași firmă (verificate de mână).
FALSE_MATCHES = {
    'electro-construct-pecica',  # „Electro - Construct” (Arad) ≠ „ELECTRO&CONSTRUCT” (Buzău), care e slug-ul electro-construct
}
COUNTY_FIX = {'Satu-Mare': 'Satu Mare'}


def parse(fn):
    out = []
    for line in open(fn, encoding='utf-8'):
        m = re.match(r'\s*(\d+)\s+(INSB\d+)\s+(\d\d/\d\d/\d\d)\s+(\d{1,2}:\d\d)\s+(.+?)\s{2,}(\S+(?:[- ]\S+)?)(?:\s{2,}.*|\s*)$', line)
        if m:
            out.append({'nr': int(m[1]), 'dosar': m[2], 'nume': m[5].strip(), 'judet': COUNTY_FIX.get(m[6].strip(), m[6].strip())})
    return out


def norm(s):
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode().upper()
    s = re.sub(r'[\.\,\-&"\'()]', ' ', s)
    s = re.sub(r'\b(S ?C|SC|S ?R ?L|SRL|S ?A|SA)\b', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()


def main():
    aprobati_txt, respinsi_txt, data, url = sys.argv[1:5]
    aprobati, respinsi = parse(aprobati_txt), parse(respinsi_txt)
    assert [a['nr'] for a in aprobati] == list(range(1, len(aprobati) + 1)), 'rânduri lipsă la aprobați'
    assert [r['nr'] for r in respinsi] == list(range(1, len(respinsi) + 1)), 'rânduri lipsă la respinși'

    companies = json.load(open(ROOT / 'data/companies.json', encoding='utf-8'))['companies']
    by_name = {}
    for c in companies:
        if c['slug'] not in FALSE_MATCHES:
            by_name.setdefault(norm(c['name']), c['slug'])
    slugs = []
    for a in aprobati:
        slug = by_name.get(norm(a['nume']))
        if slug:
            a['slug'] = slug
            slugs.append(slug)

    counties = json.load(open(ROOT / 'data/counties.json', encoding='utf-8'))['counties']
    unknown = {a['judet'] for a in aprobati} - set(counties)
    assert not unknown, f'județe necunoscute: {unknown}'

    out = {
        'publicata': data,
        'sursa': url,
        'pagina': 'https://www.afm.ro/baterii_instalatori_cereri_aprobate.php',
        'sesiune': '16.11–20.11.2026',
        'respinsi': len(respinsi),
        'aprobati': [{k: a[k] for k in ('nume', 'judet', 'slug') if k in a} for a in aprobati],
    }
    (ROOT / 'data/afm-baterii-instalatori.json').write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    (ROOT / 'data/afm-baterii-firme-platforma.json').write_text(json.dumps(sorted(set(slugs)), ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f'aprobați {len(aprobati)}, respinși {len(respinsi)}, ale noastre pe listă {len(set(slugs))}')


if __name__ == '__main__':
    main()
