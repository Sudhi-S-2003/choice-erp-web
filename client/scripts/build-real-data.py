"""A1: build the LOCAL-ONLY real dataset from the client's Tally exports.

    python -I scripts/build-real-data.py "<path to essential docs>" src/data/real

Reads `exports/<CHOICE_TRADE_LINKS|FOOD_SOLUTIONS>/masters/*.xml`, `exports/last_numbers.json` and the
sampled Day Book days (`vouchers/db_*.xml`, parsed streaming) and writes one JSON file per company
(`ctl.json`, `fs.json`) into the output folder, which is git-ignored and never deployed. The files hold
unmasked client data: never commit, upload or copy them anywhere else.

A2 (dataset version 2):
  - WM- twins merge into their main product (CTL): `WM-X` with a main item `X` of the same name (exact) or the
    same name after normalising spaces around `-` and `/` (normalised, flagged "check") becomes World Market
    stock of X: one product with `tallyName` X and `wmTallyName` WM-X. A twin whose unit or GST rate differs is
    not linked (it stays WM-only, with a note). WM-only items become products stocked only at World Market,
    shown without the prefix. Estimated stock is split per godown (X at Main, WM-X at World Market).
  - Items carry brand (Tally stock group, not Primary / WOLRD MARKET) and category (Tally category, not
    "Not Applicable"); an item that appears in no sampled voucher and has no estimated stock is dormant.
  - Customers carry a channel (INSTITUTIONAL / RETAIL / LULU) and its source: the sampled sales voucher types
    (majority), else a Tally group or name hint, else INSTITUTIONAL; and their collection owner = the Sundry
    Debtors sub-group they sit under (none = unassigned). `owners` lists the sub-groups with tidied names.

A3 (dataset version 3):
  - Price lists: each item carries the latest sampled rate per Tally price-level label (`levelRates`:
    INSTITUTIONAL, Cash & Carry, S = Lulu) and the latest at any level (`rate`, `rateDate`); twins are merged
    (latest wins). Tally keeps no lists: the app starts each list from these and leaves never-sampled items blank.
  - Customer prices: each customer carries, per product, their most frequent sampled rate with its count, the
    last date at that rate and the price-level label (`rates`: [product index, rate, count, last date, label]).
  - A customer billed mostly under the "S" label gets the Lulu price level.

Interim rules (the app labels them):
  - Customer type and price level = what the sampled invoices show (retail / Lulu / institutional).
  - Opening stock is ESTIMATED: about 10 days of sampled sales velocity per item.
  - Balances are zero: the exports carry no opening stock or balances (the opening balances import sets them).
Python 3.9+, standard library only.
"""
import collections
import datetime as dt
import json
import os
import re
import sys
import xml.etree.ElementTree as ET

MARKER = 'CHOICE-REAL-DATA/LOCAL-ONLY'
COMPANIES = {
    'CTL': {'dir': 'CHOICE_TRADE_LINKS', 'sister': 'FS', 'sister_name': 'FOOD SOLUTIONS',
            'sales': {'Sales (I) Institutions': 'INST', 'Sales (R) Retail': 'RET', 'Sales - Lulu': 'LULU'},
            'series': {'INST': 'Sales (I) Institutions', 'RET': 'Sales (R) Retail', 'LULU': 'Sales - Lulu', 'CN': 'Credit Note'},
            'tally_ledgers': {'purchaseLocal': 'LOCAL PURCHASE', 'purchaseInterstate': 'INTERSTATE PURCHASE'},
            'godowns': [{'code': 'MAIN', 'name': 'Main', 'tallyName': 'Main Location', 'tallyPosting': 'MAIN_LOCATION'},
                        {'code': 'WM', 'name': 'World Market', 'tallyName': 'Main Location (WM- items)', 'tallyPosting': 'WM_ITEMS'}]},
    'FS': {'dir': 'FOOD_SOLUTIONS', 'sister': 'CTL', 'sister_name': 'CHOICE TRADE LINKS',
           'sales': {'Sales ( I ) Instituitions': 'INST', 'Sales (R) Retailers': 'RET', 'Sales - Lulu': 'LULU'},
           'series': {'INST': 'Sales ( I ) Instituitions', 'RET': 'Sales (R) Retailers', 'LULU': 'Sales - Lulu', 'CN': 'Credit Note'},
           'tally_ledgers': {'purchaseLocal': 'Purchase', 'purchaseInterstate': 'Purchase'},
           'godowns': [{'code': 'MAIN', 'name': 'Main', 'tallyName': 'Main Location', 'tallyPosting': 'MAIN_LOCATION'}]},
}
ESTIMATE_DAYS = 10
TODAY = dt.date.today().strftime('%Y%m%d')
STATE_CODES = {
    'Jammu & Kashmir': '01', 'Himachal Pradesh': '02', 'Punjab': '03', 'Chandigarh': '04', 'Uttarakhand': '05', 'Haryana': '06', 'Delhi': '07',
    'Rajasthan': '08', 'Uttar Pradesh': '09', 'Bihar': '10', 'Sikkim': '11', 'Arunachal Pradesh': '12', 'Nagaland': '13', 'Manipur': '14',
    'Mizoram': '15', 'Tripura': '16', 'Meghalaya': '17', 'Assam': '18', 'West Bengal': '19', 'Jharkhand': '20', 'Odisha': '21',
    'Chhattisgarh': '22', 'Madhya Pradesh': '23', 'Gujarat': '24', 'Maharashtra': '27', 'Karnataka': '29', 'Goa': '30', 'Lakshadweep': '31',
    'Kerala': '32', 'Tamil Nadu': '33', 'Puducherry': '34', 'Andaman & Nicobar Islands': '35', 'Telangana': '36', 'Andhra Pradesh': '37', 'Ladakh': '38',
}

BAD = re.compile(r'&#(?:[0-8]|1[1-2]|1[4-9]|2[0-9]|3[01]);')
CTRL = re.compile(r'[\x00-\x08\x0b\x0c\x0e-\x1f]')
UDF_TAG = re.compile(r'<(/?)UDF:')


def clean(text):
    text = BAD.sub('', text)
    text = CTRL.sub('', text)
    return UDF_TAG.sub(r'<\1UDF_', text).replace(' xmlns:UDF="TallyUDF"', '')


def clean_name(s):
    """A ledger name without Tally's stray line breaks (one or two names end in \\r\\n)."""
    return (s or '').strip()


def load(path, tag):
    root = ET.fromstring(clean(open(path, 'rb').read().decode('utf-8', 'replace')))
    return root.findall(f'.//COLLECTION/{tag}')


def stream(path, tag):
    """Yields each <tag> element of a large export without holding the whole tree (the Day Book files)."""
    parser = ET.XMLPullParser(events=('end',))
    tail = ''
    with open(path, 'rb') as f:
        while True:
            chunk = f.read(1 << 20)
            if not chunk:
                break
            text = tail + chunk.decode('utf-8', 'replace')
            # Keep an unfinished character reference or tag name for the next chunk.
            cut = max(text.rfind('&'), text.rfind('<'))
            if cut > len(text) - 64:
                text, tail = text[:cut], text[cut:]
            else:
                tail = ''
            parser.feed(clean(text))
            for _, el in parser.read_events():
                if el.tag == tag:
                    yield el
                    el.clear()
    parser.feed(clean(tail))
    parser.close()
    for _, el in parser.read_events():
        if el.tag == tag:
            yield el


def v(e, path, d=''):
    x = e.find(path) if e is not None else None
    return (x.text or '').strip() if x is not None and x.text else d


def num(s):
    m = re.search(r'-?[\d,]*\.?\d+', s or '')
    return float(m.group(0).replace(',', '')) if m else 0.0


def latest(e, list_tag, val_tag):
    best, bd = '', ''
    for L in e.findall(list_tag):
        d = v(L, 'APPLICABLEFROM') or v(L, 'DATE') or '0'
        val = v(L, val_tag)
        if val and d <= TODAY and d >= bd:
            best, bd = val, d
    return best


def gst_rate(item):
    rate = None
    for g in sorted(item.findall('GSTDETAILS.LIST'), key=lambda g: v(g, 'APPLICABLEFROM')):
        if v(g, 'APPLICABLEFROM') <= TODAY:
            tax = v(g, 'TAXABILITY')
            if tax and tax != 'Taxable':
                rate = 0.0
            for r in g.iter('RATEDETAILS.LIST'):
                if v(r, 'GSTRATEDUTYHEAD') == 'IGST' and v(r, 'GSTRATE'):
                    rate = num(v(r, 'GSTRATE'))
    return rate


def hsn_of(item):
    hsn = ''
    for h in sorted(item.findall('HSNDETAILS.LIST'), key=lambda h: v(h, 'APPLICABLEFROM')):
        if v(h, 'HSNCODE') and v(h, 'APPLICABLEFROM') <= TODAY:
            hsn = v(h, 'HSNCODE')
    return hsn


def qty_unit(s):
    m = re.match(r'\s*(-?[\d,]*\.?\d+)\s*(\S.*)?$', s or '')
    return (float(m.group(1).replace(',', '')), (m.group(2) or '').strip()) if m else (0.0, '')


def rate_of(s):
    m = re.match(r'\s*(-?[\d,]*\.?\d+)\s*(?:/\s*(\S+))?', s or '')
    return (float(m.group(1).replace(',', '')), m.group(2) or '') if m else (None, '')


def norm(s):
    return re.sub(r'\s+', ' ', (s or '').strip().upper())


def iso_day(d):
    """Tally YYYYMMDD -> YYYY-MM-DD."""
    return f'{d[:4]}-{d[4:6]}-{d[6:8]}' if d and len(d) == 8 else None


# A2: World Market twins (the research matcher's rules): `WM-X`, `WM- X`, `wm -X` all strip to X.
WM_RE = re.compile(r'^\s*WM\s*-\s*', re.I)
NO_BRAND = {'', 'Primary', 'WOLRD MARKET', 'WORLD MARKET'}
NO_CATEGORY = {'', 'Not Applicable'}


def name_key(s):
    """Name key that pairs twins after normalising: upper case, no spaces around - and /, spaces collapsed."""
    return re.sub(r'\s+', ' ', re.sub(r'\s*([-/])\s*', r'\1', (s or '').upper())).strip()


OWNER_TITLES = re.compile(r'^(?:asst\.?\s*accountant|accountant|manager\s+sales\s*&\s*ops\.?|fin\.?\s*controller)\s+', re.I)


def owner_display(group):
    """Tidies a Sundry Debtors sub-group into an owner name: BILLING / BILLING COUNTER -> Billing counter,
    'Accountant RaNI' -> 'Rani' (title Accountant), 'RANI' -> 'Rani'."""
    if re.match(r'^\s*billing(\s+counter)?\s*$', group, re.I):
        return 'Billing counter', None
    m = OWNER_TITLES.match(group)
    title = re.sub(r'\s+', ' ', m.group(0)).strip() if m else None
    person = group[m.end():] if m else group
    return ' '.join(w[:1].upper() + w[1:].lower() for w in person.split()), title


def infer_channel(series, name, owner_group):
    """INSTITUTIONAL / RETAIL / LULU and where it came from: the sampled vouchers, a group or name hint, else the default."""
    if series:
        lulu, inst, ret = series.get('LULU', 0), series.get('INST', 0), series.get('RET', 0)
        if lulu and lulu >= max(inst, ret):
            return 'LULU', 'SAMPLES'
        return ('INSTITUTIONAL' if inst >= ret else 'RETAIL'), 'SAMPLES'
    n = norm(name)
    if 'LULU' in n:
        return 'LULU', 'GROUP'
    if 'CASH SALE' in n or re.search(r'\b(STORES?|MART)\b', n) or (owner_group and re.match(r'^\s*billing(\s+counter)?\s*$', owner_group, re.I)):
        return 'RETAIL', 'GROUP'
    return 'INSTITUTIONAL', 'DEFAULT'


def build(company, root, last_numbers):
    cfg = COMPANIES[company]
    base = os.path.join(root, 'exports', cfg['dir'])
    masters = os.path.join(base, 'masters')

    groups = {g.get('NAME'): v(g, 'PARENT') for g in load(os.path.join(masters, 'Group.xml'), 'GROUP')}

    def chain(g, n=0):
        p = groups.get(g, '')
        return [g] + ([] if not p or p == 'Primary' or n > 20 else chain(p, n + 1))

    # ---- company master (real values are fine here: this file never leaves the PC)
    c = load(os.path.join(masters, 'Company.xml'), 'COMPANY')[0]
    tax_units = load(os.path.join(masters, 'TaxUnit.xml'), 'TAXUNIT')
    gstin = next((v(t, 'GSTREGNUMBER') for t in tax_units if v(t, 'GSTREGNUMBER')), '')
    address = [a.text.strip() for a in c.iter('ADDRESS') if a.text and a.text.strip()]
    ledgers = load(os.path.join(masters, 'Ledger.xml'), 'LEDGER')
    banks = sorted((l for l in ledgers if 'Bank Accounts' in chain(v(l, 'PARENT'))), key=lambda l: l.get('NAME'))
    # A4: Contra banks and petty cash heads. Bank ledger names can hold account numbers: this file stays on the PC.
    contra_banks = sorted((l for l in ledgers if {'Bank Accounts', 'Bank OD A/c', 'Bank OCC A/c'} & set(chain(v(l, 'PARENT')))), key=lambda l: l.get('NAME'))
    expense_ledgers = [l for l in ledgers if {'Indirect Expenses', 'Direct Expenses'} & set(chain(v(l, 'PARENT')))]
    expense_names = {clean_name(l.get('NAME')) for l in expense_ledgers}
    cash_ledgers = {clean_name(l.get('NAME')) for l in ledgers if {'Cash-in-Hand', 'Cash-in-hand'} & set(chain(v(l, 'PARENT')))}
    cash_paid = collections.Counter()
    bank = next((b for b in banks if v(b, 'BANKDETAILS') and v(b, 'IFSCODE')), None)
    company_master = {
        'code': company, 'tallyName': c.get('NAME'), 'name': c.get('NAME'), 'gstin': gstin, 'pan': v(c, 'INCOMETAXNUMBER'),
        'stateCode': gstin[:2] if gstin else STATE_CODES.get(v(c, 'STATENAME'), '32'), 'address': ', '.join(address[:-1] or address),
        'city': address[-1] if len(address) > 1 else '', 'pincode': v(c, 'PINCODE'), 'phone': v(c, 'PHONENUMBER'), 'email': v(c, 'EMAIL'),
        'bankName': (v(bank, 'BANKINGCONFIGBANK') or re.sub(r'[\s\-–]*\d[\d\s]*$', '', bank.get('NAME'))) if bank is not None else '',
        'bankBranch': v(bank, 'BRANCHNAME'), 'bankAccount': v(bank, 'BANKDETAILS'), 'bankIfsc': v(bank, 'IFSCODE'),
    }

    # ---- units (per-company decimals: FS Nos 2, CTL Nos 3)
    units = [{'name': u.get('NAME') or v(u, 'NAME'), 'decimals': int(num(v(u, 'DECIMALPLACES')))} for u in load(os.path.join(masters, 'Unit.xml'), 'UNIT')]
    decimals = {u['name']: u['decimals'] for u in units}

    # ---- sampled Day Book days: sales velocity, latest rates, who buys on which series and price level
    vdir = os.path.join(base, 'vouchers')
    days = sorted(f for f in os.listdir(vdir) if re.match(r'db_\d{8}\.xml$', f))
    sold = collections.defaultdict(float)
    last_sale = {}
    last_buy = {}
    party_series = collections.defaultdict(collections.Counter)
    party_level = collections.defaultdict(collections.Counter)
    # A3: latest sampled rate per item and price-level label; per customer and item, how often each rate was billed.
    level_last = collections.defaultdict(dict)  # item -> label -> (date, rate)
    party_rates = collections.defaultdict(lambda: collections.defaultdict(dict))  # party -> item -> rate -> [count, last date, Counter(label)]
    seen = set()  # A2: items on any sampled voucher (sales, purchase, journals, notes): not dormant
    sample_vouchers = 0
    tender_ledgers = collections.defaultdict(collections.Counter)
    for f in days:
        for x in stream(os.path.join(vdir, f), 'VOUCHER'):
            vt = v(x, 'VOUCHERTYPENAME')
            if v(x, 'ISCANCELLED') == 'Yes' or v(x, 'ISOPTIONAL') == 'Yes':
                continue
            for e in x.iter('STOCKITEMNAME'):
                if e.text and e.text.strip():
                    seen.add(e.text.strip())
            date = v(x, 'DATE')
            party = v(x, 'PARTYLEDGERNAME')
            if vt.lower().startswith('receipt'):
                # Which bank ledger each way of being paid goes to, for the Tally sync's starting choice.
                for e in x.findall('ALLLEDGERENTRIES.LIST') + x.findall('LEDGERENTRIES.LIST'):
                    for ba in e.findall('BANKALLOCATIONS.LIST'):
                        mode = TENDER_TYPES.get(v(ba, 'TRANSACTIONTYPE'))
                        if mode:
                            tender_ledgers[mode][clean_name(v(e, 'LEDGERNAME'))] += 1
            if vt == 'Payment':
                # A4: which expense ledgers cash pays in the samples: the most-used petty cash heads list first.
                names = [clean_name(v(e, 'LEDGERNAME')) for e in x.findall('ALLLEDGERENTRIES.LIST') + x.findall('LEDGERENTRIES.LIST')]
                if cash_ledgers & set(names):
                    for n in names:
                        if n in expense_names:
                            cash_paid[n] += 1
            invs = x.findall('ALLINVENTORYENTRIES.LIST') + x.findall('INVENTORYENTRIES.LIST')
            if vt in cfg['sales']:
                sample_vouchers += 1
                party_series[party][cfg['sales'][vt]] += 1
                level = ''
                for e in x.iter():
                    if e.tag.endswith('_UDF_788535242') and (e.text or '').strip():
                        level = e.text.strip()
                if level:
                    party_level[party][level] += 1
                for ie in invs:
                    item = v(ie, 'STOCKITEMNAME')
                    q, _ = qty_unit(v(ie, 'BILLEDQTY') or v(ie, 'ACTUALQTY'))
                    r, _ = rate_of(v(ie, 'RATE'))
                    sold[item] += abs(q)
                    if r and r > 0 and (item not in last_sale or date >= last_sale[item][0]):
                        last_sale[item] = (date, r)
                    if r and r > 0:
                        r = round(r, 2)
                        if level and (level not in level_last[item] or date >= level_last[item][level][0]):
                            level_last[item][level] = (date, r)
                        slot = party_rates[party][item].setdefault(r, [0, '', collections.Counter()])
                        slot[0] += 1
                        slot[1] = max(slot[1], date)
                        if level:
                            slot[2][level] += 1
            elif vt == 'Purchase':
                for ie in invs:
                    item = v(ie, 'STOCKITEMNAME')
                    r, _ = rate_of(v(ie, 'RATE'))
                    if r and r > 0 and (item not in last_buy or date >= last_buy[item][0]):
                        last_buy[item] = (date, r)

    # ---- stock items (each Tally stock item as read)
    raw = []
    for i in load(os.path.join(masters, 'StockItem.xml'), 'STOCKITEM'):
        name = i.get('NAME')
        unit = v(i, 'BASEUNITS') or 'Nos'
        dec = decimals.get(unit, 2)
        velocity = sold.get(name, 0.0) / max(1, len(days))
        est = round(velocity * ESTIMATE_DAYS, dec) if velocity > 0 else 0
        mrp = 0.0
        for m in i.findall('MRPDETAILS.LIST'):
            for r in m.iter('MRPRATE'):
                mrp = num(r.text) or mrp
        gst = gst_rate(i)
        parent, category = v(i, 'PARENT'), v(i, 'CATEGORY')
        raw.append({
            'tallyName': name, 'name': name, 'unit': unit, 'decimals': dec, 'hsn': hsn_of(i), 'gstRate': gst if gst is not None else 0,
            'group': parent if parent not in ('', 'Primary') else 'Other',
            'brand': None if parent in NO_BRAND else parent, 'category': None if category in NO_CATEGORY else category,
            'rate': last_sale[name][1] if name in last_sale else None,
            'rateDate': iso_day(last_sale[name][0]) if name in last_sale else None,
            'levelRates': {lbl: [rr, iso_day(dd)] for lbl, (dd, rr) in level_last.get(name, {}).items()},
            'purchaseRate': last_buy[name][1] if name in last_buy else None,
            'mrp': mrp, 'estQty': est, 'seen': name in seen,
        })

    # ---- A2: WM- twins merge into their main product (CTL only has WM- items)
    mains = [r for r in raw if not WM_RE.match(r['tallyName'])]
    wms = [r for r in raw if WM_RE.match(r['tallyName'])]
    by_exact = {r['tallyName']: r for r in mains}
    by_key = collections.defaultdict(list)
    for r in mains:
        by_key[name_key(r['tallyName'])].append(r)
    linked = {}  # main tallyName -> (wm row, EXACT | NORMALISED)
    wm_only = []
    for w in wms:
        base = WM_RE.sub('', w['tallyName'])
        main, how = by_exact.get(base), 'EXACT'
        if main is None and len(by_key.get(name_key(base), [])) == 1:
            main, how = by_key[name_key(base)][0], 'NORMALISED'
        note = None
        if main is not None and main['tallyName'] in linked:
            note, main = f"Not linked: {main['tallyName']} already has a WM- twin", None
        elif main is not None and (main['unit'] != w['unit'] or main['gstRate'] != w['gstRate']):
            diff = 'unit' if main['unit'] != w['unit'] else 'GST rate'
            note = f"Not linked to {main['tallyName']}: {diff} differs ({w['unit'] if diff == 'unit' else w['gstRate']} vs {main['unit'] if diff == 'unit' else main['gstRate']})"
            main = None
        if main is None:
            wm_only.append((w, base, note))
        else:
            linked[main['tallyName']] = (w, how)

    items = []
    names = {norm(r['name']) for r in mains}
    for r in mains:
        twin = linked.get(r['tallyName'])
        if not twin:
            items.append({**r, 'wmTallyName': None, 'wmLink': None, 'wmNote': None, 'estQtyWm': 0, 'dormant': not r['seen'] and r['estQty'] <= 0})
            continue
        w, how = twin
        # A3: the twins' sampled rates merge: per label (and overall) the latest date wins.
        merged_levels = dict(r['levelRates'])
        for lbl, (rr, dd) in w['levelRates'].items():
            if lbl not in merged_levels or (dd or '') > (merged_levels[lbl][1] or ''):
                merged_levels[lbl] = [rr, dd]
        newest = max([x for x in (r, w) if x['rate'] is not None], key=lambda x: x['rateDate'] or '', default=r)
        items.append({
            **r, 'wmTallyName': w['tallyName'], 'wmLink': how, 'wmNote': None, 'estQtyWm': w['estQty'],
            'rate': newest['rate'], 'rateDate': newest['rateDate'], 'levelRates': merged_levels,
            'purchaseRate': r['purchaseRate'] if r['purchaseRate'] is not None else w['purchaseRate'],
            'mrp': r['mrp'] or w['mrp'], 'category': r['category'] or w['category'], 'brand': r['brand'] or w['brand'],
            'seen': r['seen'] or w['seen'], 'dormant': not (r['seen'] or w['seen']) and r['estQty'] <= 0 and w['estQty'] <= 0,
        })
    for w, base, note in wm_only:
        display = base.strip()
        if norm(display) in names:
            display = f'{display} (WM)'  # a refused twin keeps its own product; the suffix keeps names unique
        names.add(norm(display))
        items.append({
            **w, 'name': display, 'tallyName': None, 'wmTallyName': w['tallyName'], 'wmLink': 'WM_ONLY', 'wmNote': note,
            'estQty': 0, 'estQtyWm': w['estQty'], 'dormant': not w['seen'] and w['estQty'] <= 0,
        })
    for r in items:
        r.pop('seen', None)
    items.sort(key=lambda r: norm(r['name']))
    # A3: product index (the app's item-r<n>) of every Tally stock item name, the WM- twin included.
    product_of = {}
    for i, r in enumerate(items):
        for n in (r['tallyName'], r['wmTallyName']):
            if n:
                product_of[n] = i

    def customer_rates(ledger):
        """Most frequent sampled rate per product (ties: the most recent), with its count, last date and label."""
        per_product = collections.defaultdict(dict)
        for item, rates in party_rates.get(ledger, {}).items():
            idx = product_of.get(item)
            if idx is None:
                continue
            for rate, (count, last, labels) in rates.items():
                cur = per_product[idx].setdefault(rate, [0, '', collections.Counter()])
                cur[0] += count
                cur[1] = max(cur[1], last)
                cur[2].update(labels)
        out = []
        for idx, rates in sorted(per_product.items()):
            rate, (count, last, labels) = max(rates.items(), key=lambda kv: (kv[1][0], kv[1][1]))
            out.append([idx, rate, count, iso_day(last), labels.most_common(1)[0][0] if labels else None])
        return out

    # ---- customers (Sundry Debtors tree) and suppliers (Sundry Creditors tree); the sister company apart
    def party(l):
        reg_gstin = latest(l, 'LEDGSTREGDETAILS.LIST', 'GSTIN') or v(l, 'PARTYGSTIN')
        mail = None
        for L in l.findall('LEDMAILINGDETAILS.LIST'):
            if (v(L, 'APPLICABLEFROM') or '0') <= TODAY:
                mail = L
        addr = [a.text.strip() for a in (mail.iter('ADDRESS') if mail is not None else []) if a.text and a.text.strip()]
        state = v(mail, 'STATE') or v(l, 'PRIORSTATENAME')
        period = re.match(r'\s*(\d+)', v(l, 'BILLCREDITPERIOD'))
        limit = abs(num(v(l, 'CREDITLIMIT')))
        return {
            'tallyName': l.get('NAME'), 'name': v(mail, 'MAILINGNAME') or l.get('NAME'), 'group': v(l, 'PARENT'),
            'gstin': reg_gstin.upper() if len(reg_gstin) == 15 else '', 'stateCode': (reg_gstin[:2] if len(reg_gstin) == 15 else STATE_CODES.get(state, '32')),
            'address': ', '.join(addr), 'area': addr[-1] if addr else '', 'pincode': v(mail, 'PINCODE'),
            'phone': v(l, 'LEDGERMOBILE') or v(l, 'LEDGERPHONE'), 'email': v(l, 'EMAIL').lower(),
            'creditDays': int(period.group(1)) if period else None, 'creditLimit': limit if limit > 1 else 0,
        }

    # A2: collection owners = the sub-groups directly under Sundry Debtors (a customer under one is that owner's).
    owner_groups = sorted(g for g, p in groups.items() if p == 'Sundry Debtors')
    owners = [{'tallyGroup': g, 'name': owner_display(g)[0], 'title': owner_display(g)[1]} for g in owner_groups]

    sister_ledger = None
    customers, suppliers = [], []
    for l in ledgers:
        ch = chain(v(l, 'PARENT'))
        if norm(l.get('NAME')) == cfg['sister_name'] or norm(l.get('NAME')).startswith(cfg['sister_name'] + ' '):
            sister_ledger = party(l)
            continue
        if 'Sundry Debtors' in ch:
            p = party(l)
            series = party_series.get(l.get('NAME'))
            levels = party_level.get(l.get('NAME'))
            cash = 'CASH SALES' in norm(l.get('NAME'))
            top = series.most_common(1)[0][0] if series else None
            p['customerType'] = 'WALKIN' if cash else 'RETAIL' if top == 'RET' else 'SUPERMARKET' if top == 'LULU' else 'HORECA'
            top_level = levels.most_common(1)[0][0].upper() if levels else ''
            p['priceLevel'] = 'INSTITUTIONAL' if top_level == 'INSTITUTIONAL' else 'Lulu' if top_level == 'S' else 'Cash & Carry'
            p['rates'] = customer_rates(l.get('NAME'))
            p['seenInSamples'] = bool(series)
            p['ownerGroup'] = next((g for g in ch if g in owner_groups), None)
            p['channel'], p['channelSource'] = infer_channel(series, l.get('NAME'), p['ownerGroup'])
            customers.append(p)
        elif 'Sundry Creditors' in ch:
            suppliers.append(party(l))
    customers.sort(key=lambda r: norm(r['name']))
    suppliers.sort(key=lambda r: norm(r['name']))

    # ---- series: next = Tally's last number + 1
    by_type = {r['Voucher type']: r for r in last_numbers.get(cfg['dir'], [])}
    series = {}
    for key, vt in cfg['series'].items():
        r = by_type.get(vt)
        series[key] = {'voucherType': vt, 'last': int(r['Highest number']) if r else 0, 'lastNo': r['Last no.'] if r else None, 'lastDate': r['Last date'] if r else None}

    # A5: voucher types and system ledgers for the Tally sync: the expected names, kept only if the master export has them.
    # (Bank ledgers are in 'banks': their names can hold account numbers, so they never leave this git-ignored dataset.)
    vt_names = {clean_name(x.get('NAME')) for x in load(os.path.join(masters, 'VoucherType.xml'), 'VOUCHERTYPE')} if os.path.exists(os.path.join(masters, 'VoucherType.xml')) else set()
    ledger_names = {clean_name(l.get('NAME')) for l in ledgers}
    wanted_types = {'salesInstitutional': cfg['series']['INST'], 'salesRetail': cfg['series']['RET'], 'salesLulu': cfg['series']['LULU'], 'creditNote': cfg['series']['CN'], 'purchase': 'Purchase', 'receipt': 'Receipt', 'payment': 'Payment', 'contra': 'Contra', 'stockJournal': 'Stock Journal'}
    wanted_ledgers = {'sales': 'GST SALES', 'cgst': 'CGST', 'sgst': 'SGST', 'igst': 'IGST', 'roundOff': 'ROUNDED OFF', **cfg['tally_ledgers']}
    missing = [n for n in wanted_ledgers.values() if n not in ledger_names] + ([n for n in wanted_types.values() if n not in vt_names] if vt_names else [])
    if missing:
        print(f"  {company}: names not in the master export, left at the default: {sorted(set(missing))}")
    tally_map = {'voucherTypes': {k: n for k, n in wanted_types.items() if not vt_names or n in vt_names}, 'ledgers': {k: n for k, n in wanted_ledgers.items() if n in ledger_names}}
    # A bank is preset only where the samples show exactly one for that way of being paid; otherwise the supervisor chooses.
    bank_names = {clean_name(b.get('NAME')) for b in contra_banks}
    tally_map['tenderBanks'] = {mode: next(iter(c)) for mode, c in tender_ledgers.items() if len(c) == 1 and next(iter(c)) in bank_names}

    return {
        'marker': MARKER, 'version': 6, 'builtAt': dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds'),
        'company': company_master, 'sister': {'code': cfg['sister'], 'ledger': sister_ledger},
        'godowns': cfg['godowns'], 'series': series, 'units': units, 'items': items, 'customers': customers, 'suppliers': suppliers, 'owners': owners,
        'banks': [{'tallyName': clean_name(b.get('NAME'))} for b in contra_banks],
        'expenseHeads': sorted(({'tallyName': clean_name(l.get('NAME')), 'group': v(l, 'PARENT'), 'sampledCount': cash_paid[clean_name(l.get('NAME'))]} for l in expense_ledgers), key=lambda h: (-h['sampledCount'], h['tallyName'])),
        'tallyMap': tally_map,
        'samples': {'days': len(days), 'from': days[0][3:11] if days else None, 'to': days[-1][3:11] if days else None, 'salesVouchers': sample_vouchers, 'estimateDays': ESTIMATE_DAYS},
    }


TENDER_TYPES = {'UPI': 'UPI', 'Inter Bank Transfer': 'BANK', 'Card': 'CARD', 'Cheque/DD': 'CHEQUE'}


def main():
    if len(sys.argv) != 3:
        print(__doc__)
        sys.exit(2)
    root, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    last_numbers = json.load(open(os.path.join(root, 'exports', 'last_numbers.json'), encoding='utf-8'))
    for company in ('CTL', 'FS'):
        data = build(company, root, last_numbers)
        path = os.path.join(out, f'{company.lower()}.json')
        with open(path, 'w', encoding='utf-8', newline='\n') as f:
            json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
        its, cus = data['items'], data['customers']
        priced = sum(1 for i in its if i['rate'] is not None)
        cust_prices = sum(len(c['rates']) for c in cus)
        by_label = collections.Counter(lbl for i in its for lbl in i['levelRates'])
        stocked = sum(1 for i in its if i['estQty'] > 0 or i['estQtyWm'] > 0)
        links = collections.Counter(i['wmLink'] for i in its if i['wmLink'])
        channels = collections.Counter(c['channel'] for c in cus)
        sources = collections.Counter(c['channelSource'] for c in cus)
        print(f"{company}: {len(its)} products ({priced} priced; by label {dict(by_label)}; {stocked} with estimated stock, {sum(1 for i in its if i['dormant'])} dormant), "
              f"{cust_prices} customer prices on {sum(1 for c in cus if c['rates'])} customers, "
              f"WM- links {dict(links) or 'none'} ({sum(1 for i in its if i['wmNote'])} twins not linked), "
              f"{len(cus)} customers (channels {dict(channels)}, from {dict(sources)}; {sum(1 for c in cus if c['ownerGroup'])} with an owner of {len(data['owners'])}), "
              f"{len(data['suppliers'])} suppliers, sister ledger {'found' if data['sister']['ledger'] else 'MISSING'}, "
              f"{len(data['banks'])} banks, {len(data['expenseHeads'])} expense heads ({sum(1 for h in data['expenseHeads'] if h['sampledCount'])} used in sampled cash payments), "
              f"next {', '.join(k + ' ' + str(s['last'] + 1) for k, s in data['series'].items())} -> {path} ({os.path.getsize(path) // 1024} KB)")
    print('Local only: the output folder is git-ignored and never deployed.')


if __name__ == '__main__':
    main()
