#!/usr/bin/env python3
"""Makes data/library.csv, the station library of the preset browser, from freely usable databases.

  python3 build-library.py --season B26 --eibi sked-b26.csv --ale ALE.kiwi.csv --airports airports.csv \
      --frequencies airport-frequencies.csv -o ../data/library.csv

EiBi        http://www.eibispace.de/ (sked-<season>.csv): free to copy, distribute and use in other software.
            A new season starts on the last Sunday of March (A) and October (B).
ALE         military and government networks from EiBi's A21 list, no longer in the current one, kept by KiwiSDR:
            https://github.com/jks-prv/KiwiSDR/blob/master/pkgs/EiBi/ALE.kiwi.csv
OurAirports https://ourairports.com/data/ (airports.csv, airport-frequencies.csv): public domain.
Only European airports are taken: others cannot be heard here. Do not add databases that may not be republished
(ILGRadio, FMLIST, UDXF, RadioReference)."""
import argparse
import csv
import json
import os
import re

HEAD = ['FREQ', 'STATION', 'UTC', 'DAYS', 'LANGUAGE', 'TARGET', 'LOCATION', 'MOD', 'ADM', 'COUNTRY', 'STATUS', 'FDATE', 'TDATE', 'CALLSIGN', 'REMARKS']
LANG = {
    'A': 'Arabic', 'AH': 'Amharic', 'AZ': 'Azeri', 'BE': 'Bengali', 'BR': 'Burmese', 'BU': 'Bulgarian', 'CA': 'Cantonese', 'CR': 'Creole',
    'CZ': 'Czech', 'D': 'German', 'DR': 'Dari', 'E': 'English', 'EO': 'Esperanto', 'F': 'French', 'FI': 'Finnish', 'FS': 'Farsi', 'GR': 'Greek',
    'HA': 'Hausa', 'HI': 'Hindi', 'HR': 'Croatian', 'HU': 'Hungarian', 'I': 'Italian', 'IN': 'Indonesian', 'IS': 'Icelandic', 'J': 'Japanese',
    'K': 'Korean', 'KH': 'Khmer', 'KU': 'Kurdish', 'LAO': 'Lao', 'M': 'Mandarin', 'MO': 'Mongolian', 'NE': 'Nepali', 'NL': 'Dutch', 'NO': 'Norwegian',
    'OO': 'Oromo', 'P': 'Portuguese', 'PO': 'Polish', 'PS': 'Pashto', 'R': 'Russian', 'RO': 'Romanian', 'S': 'Spanish', 'SO': 'Somali',
    'SWA': 'Swahili', 'T': 'Thai', 'TAM': 'Tamil', 'TB': 'Tibetan', 'TIG': 'Tigrinya', 'TU': 'Turkish', 'UI': 'Uyghur', 'UK': 'Ukrainian', 'UR': 'Urdu',
    'VN': 'Vietnamese'}
DAY = {'Su': 1, 'Mo': 2, 'Tu': 3, 'We': 4, 'Th': 5, 'Fr': 6, 'Sa': 7}      # the console counts from Sunday, EiBi's digits from Monday
MONTH = {m: i + 1 for i, m in enumerate('Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split())}

# what a station that is not a broadcaster is: the first line that fits; the words can be searched for
KIND = [
    ('spionagezender (numbers station)', r'Spy Numbers|Music and Numbers', 'usb'),
    ('militair, kanaalmarkering', r'^Channel Marker', 'cw'),
    ('militair', r'Navy|French Ny|Military|Air Force|^AF Transport|Squeaky Wheel|^The Pip|^The Buzzer|Channel Marker|MARS ALE|National Guard|DHFCS', 'usb'),
    ('luchtvaart, weerbericht', r'Volmet', 'usb'),
    ('luchtvaart, data (HFDL)', r'HFDL', 'usb'),
    ('luchtvaart', r'^(Auckland|Bodo|Brisbane|Chennai|Colombo|Dakar|Delhi|Gander|Iceland|Kolkata|Las Palmas|Mogadishu|Mumbai|Nadi|Naha|New York|Piarco|San Francisco|Santa Maria|Tahiti|Tokyo) R(adio|\. LDOC)|^Shannon Aeradio|^Seychelles Control|^Stockholm Radio', 'usb'),
    ('scheepvaart, weerkaart', r'Fax', 'usb'),
    ('scheepvaart en weer', r'Coastg|USCG|^CROSS |NAVTEX|Kystradio|Maritime|Marine R|Meteo|Meterolog|RTTY|^(Arrecife|Bjørnøya|Cabo la Nao|Coruña|Lyngby|Olimpia|Reykjavik|Valentia|Ben Thuy|Ca Mau|Can Tho|Da Nang|Hai Phong|Ho Chi Minh City|Hon Gai|Hue|Kien Giang|Mong Cai|Nha Trang|Phan Rang|Phan Tiet|Phu Yen|Quy Nhon|Vung Tau) R(adio|\.)|^(CB[AMPV]|EAO|KFS|KLB|KLN|KPH|LZW|OSU|VAJ|VC[FOPS]|VFF|VM[CW]|VOJ|WLO|XS[GQV]|ZBM|ZSC|SVO|TAH|HL[A-Z]|CFH) |^Romaradio|^Search and Rescue|^Duyen Hai', 'usb'),
]


def fmt(f):
    return ('%.3f' % f).rstrip('0').rstrip('.')


def days(text, season):
    """(DAYS, FDATE, TDATE, remark) for EiBi's days column"""
    m = re.fullmatch(r'(\d\d?)([A-Z][a-z]{2})', text)
    if m:
        d = date('%02d%02d' % (int(m[1]), MONTH[m[2]]), season)
        return '', d, d, ''
    if re.fullmatch(r'[1-7]+', text):
        return ''.join(sorted(str(int(c) % 7 + 1) for c in text)), '', '', ''
    out = set()
    for part in re.sub(r'(?<=[a-z])(?=[A-Z])', ',', text).split(','):
        a, _, b = part.partition('-')
        if a not in DAY or b and b not in DAY:
            m = re.fullmatch(r'\d\.(\w\w)', text)      # "1.Sa": only the first Saturday of the month
            return (str(DAY[m[1]]) if m and m[1] in DAY else ''), '', '', 'dagen: ' + text if text else ''
        i = DAY[a]
        out.add(i)
        while b and i != DAY[b]:
            i = i % 7 + 1
            out.add(i)
    return ''.join(map(str, sorted(out))), '', '', ''


def date(ddmm, season):
    if not re.fullmatch(r'\d{4}', ddmm):
        return ''
    year = int(season[1:]) + (season[0] == 'B' and int(ddmm[2:]) < 9)
    return '%s%02d' % (ddmm, year)


def eibi(path, season, itu, note, encoding):
    with open(path, encoding=encoding) as fh:
        lines = [line.rstrip('\r\n').split(';') for line in fh]
    for x in lines:
        if not re.match(r'\d', x[0]):
            continue
        khz, utc, day, adm, name, lng, target, _, persist, start, stop = (x + [''] * 11)[:11]
        name, tag, mode = name.strip(), 'omroep', 'AM'
        kind = next((k for k in KIND if re.search(k[1], name)), None)
        if lng == '-TS':
            tag, mode = 'tijdsein', 'USB' if kind else 'AM'
        elif 'ALE' in name.split() or name.endswith('ALE'):
            tag, mode = 'ALE-datanet' + (', ' + kind[0] if kind else ', overheid en hulpdiensten'), 'USB'
        elif kind:
            tag, mode = kind[0], kind[2].upper()
        elif lng in ('-TY', '-HF') or lng == '' and re.search(r'HF Trading|RFID|Teleswitch', name):
            tag, mode = 'data', 'USB'
        if lng == '-CW':
            mode, tag = 'CW', tag if kind else 'morse'
        if day in ('USB', 'LSB'):      # a mode instead of days
            mode, day = day, ''
        d, a, b, rem = days(day.strip(), season)
        heard = re.fullmatch(r'\[(\d\d)(\d\d)\]', stop)
        if heard:
            rem = (rem + ' · ' if rem else '') + 'laatst gemeld %s-20%s' % (heard[1], heard[2])
        lang = ', '.join(LANG.get(c, c) for c in lng.split(',')) if lng and lng[0] != '-' else ''
        yield [fmt(float(khz)), name, utc, d, lang, target, '', mode, adm, itu.get(adm, adm), 'I' if persist == '8' else 'C',
               a or date(start, season), b or date(stop, season), '', ' · '.join(filter(None, [tag, rem, note]))]


SERVICE = [('ATIS', r'ATIS'), ('Volmet', r'VOLMET'), ('Tower', r'TWR|TOWER'), ('Ground', r'GND|GROUND|TAXI'), ('Delivery', r'CLD|DEL|CLNC'), ('Approach', r'APP|A/D|RAD/APP|DIR|GCA'),
           ('Arrival', r'ARR'), ('Departure', r'DEP'), ('Radar', r'RDR|RAD'), ('Control', r'ACC|CENTER|CTR|CAC'), ('Information', r'AFIS|FIS|INF|FIC'),
           ('Radio', r'RDO|RADIO|A/G|CTAF|UNIC|SAFETY|A/A|AAS'), ('Weather', r'PMSV|MET')]


def channel(mhz):
    """8.33 kHz channel names are not the real frequency: 118.105 is 118.100 and 118.010 is 118.00833 MHz"""
    k = round(mhz * 1000)
    base, rest = k // 25 * 25, k % 25
    return base + {0: 0, 5: 0, 10: 25 / 3, 15: 50 / 3}.get(rest, rest)


def air(airports, frequencies, itu):
    with open(airports, encoding='utf-8') as fh:
        ports = {a['ident']: a for a in csv.DictReader(fh) if a['continent'] == 'EU' and a['type'] != 'closed'}
    seen = set()
    with open(frequencies, encoding='utf-8') as fh:
        for r in csv.DictReader(fh):
            a, mhz = ports.get(r['airport_ident']), float(r['frequency_mhz'] or 0)
            # other values are typing errors or cannot be placed
            if not a or not (108 <= mhz < 137 or 225 <= mhz <= 400):
                continue
            kind, text = r['type'].upper(), ' '.join(r['description'].split())
            service = next((n for n, k in SERVICE if re.search(k, kind)), '')
            place = re.sub(r'\s*\b(International|Airport|Airfield|Air Base|Aerodrome|Airbase|Army Air Field)\b', '', a['name']).strip()
            if service and text and re.search(service + r'|control|info|radar|director|mil', text, re.I) and len(text) > 7 and not text.startswith('RWY'):
                name = text.title() if text.isupper() else text
            else:
                name = ' '.join(filter(None, [place, service or r['type']]))
                if text and text.upper() != kind and text.upper() != service.upper():
                    name += ' (' + text + ')'
            f = fmt(channel(mhz) if mhz < 137 else mhz * 1000)
            if (f, name, a['ident']) in seen:
                continue
            seen.add((f, name, a['ident']))
            army = re.search(r'\bmil\b|military|air ?base|^RAF |^RNAS |army|naval|air force|fliegerhorst', a['name'] + ' ' + text, re.I) or mhz > 200
            land = itu.get('iso:' + a['iso_country'], a['iso_country'])
            yield [f, name, '', '', '', service, a['name'], 'AM', '', land, 'C', '', '', a['ident'],
                   ' · '.join(filter(None, ['luchtvaart', 'militair' if army else '', 'kanaal %.3f' % mhz if mhz < 137 else '', 'OurAirports']))]


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for name in ('season', 'eibi', 'airports', 'frequencies'):
        p.add_argument('--' + name, required=True)
    p.add_argument('--ale')
    p.add_argument('-o', dest='out', required=True)
    o = p.parse_args()
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'countries.json'), encoding='utf-8') as fh:
        itu = json.load(fh)      # names of the ITU country codes, and of "iso:NL" and so on for the airports
    rows = list(eibi(o.eibi, o.season, itu, 'EiBi ' + o.season, 'latin-1'))
    if o.ale:
        rows += eibi(o.ale, o.season, itu, 'EiBi A21 (oude lijst)', 'utf-8')
    rows += air(o.airports, o.frequencies, itu)
    rows.sort(key=lambda r: float(r[0]))
    with open(o.out, 'w', encoding='utf-8', newline='') as fh:
        w = csv.writer(fh, delimiter=';', lineterminator='\n')
        w.writerow(HEAD)
        w.writerows(rows)
    print(len(rows), 'stations')


if __name__ == '__main__':
    main()
