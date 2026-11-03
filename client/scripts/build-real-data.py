"""A1: build the LOCAL-ONLY real dataset from the client's Tally exports.

    python -I scripts/build-real-data.py "<path to essential docs>" src/data/real

Reads `exports/<CHOICE_TRADE_LINKS|FOOD_SOLUTIONS>/masters/*.xml`, `exports/last_numbers.json` and the
sampled Day Book days (`vouchers/db_*.xml`, parsed streaming) and writes one JSON file per company
(`ctl.json`, `fs.json`) into the output folder, which is git-ignored and never deployed. The files hold
unmasked client data: never commit, upload or copy them anywhere else.

Interim rules (A2/A3 replace them; the app labels them):
  - WM- items are their own products, flagged World Market (WM-); their estimated stock sits at World Market.
  - Price = the most recent sampled sales rate per item (ex-GST), else blank (billing types it).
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
            'godowns': [{'code': 'MAIN', 'name': 'Main', 'tallyName': 'Main Location', 'tallyPosting': 'MAIN_LOCATION'},
                        {'code': 'WM', 'name': 'World Market', 'tallyName': 'Main Location (WM- items)', 'tallyPosting': 'WM_ITEMS'}]},
    'FS': {'dir': 'FOOD_SOLUTIONS', 'sister': 'CTL', 'sister_name': 'CHOICE TRADE LINKS',
           'sales': {'Sales ( I ) Instituitions': 'INST', 'Sales (R) Retailers': 'RET', 'Sales - Lulu': 'LULU'},
           'series': {'INST': 'Sales ( I ) Instituitions', 'RET': 'Sales (R) Retailers', 'LULU': 'Sales - Lulu', 'CN': 'Credit Note'},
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
    sample_vouchers = 0
    for f in days:
        for x in stream(os.path.join(vdir, f), 'VOUCHER'):
            vt = v(x, 'VOUCHERTYPENAME')
            if v(x, 'ISCANCELLED') == 'Yes' or v(x, 'ISOPTIONAL') == 'Yes':
                continue
            date = v(x, 'DATE')
            party = v(x, 'PARTYLEDGERNAME')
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
            elif vt == 'Purchase':
                for ie in invs:
                    item = v(ie, 'STOCKITEMNAME')
                    r, _ = rate_of(v(ie, 'RATE'))
                    if r and r > 0 and (item not in last_buy or date >= last_buy[item][0]):
                        last_buy[item] = (date, r)

    # ---- stock items
    items = []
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
        items.append({
            'tallyName': name, 'name': name, 'unit': unit, 'decimals': dec, 'hsn': hsn_of(i), 'gstRate': gst if gst is not None else 0,
            'group': (v(i, 'PARENT') if v(i, 'PARENT') not in ('', 'Primary') else 'Other'),
            'worldMarket': bool(re.match(r'^WM\s*-', name, re.I)),
            'rate': last_sale[name][1] if name in last_sale else None,
            'purchaseRate': last_buy[name][1] if name in last_buy else None,
            'mrp': mrp, 'estQty': est,
        })
    items.sort(key=lambda r: norm(r['name']))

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
            p['priceLevel'] = 'INSTITUTIONAL' if levels and levels.most_common(1)[0][0].upper() == 'INSTITUTIONAL' else 'Cash & Carry'
            p['seenInSamples'] = bool(series)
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

    return {
        'marker': MARKER, 'version': 1, 'builtAt': dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds'),
        'company': company_master, 'sister': {'code': cfg['sister'], 'ledger': sister_ledger},
        'godowns': cfg['godowns'], 'series': series, 'units': units, 'items': items, 'customers': customers, 'suppliers': suppliers,
        'samples': {'days': len(days), 'from': days[0][3:11] if days else None, 'to': days[-1][3:11] if days else None, 'salesVouchers': sample_vouchers, 'estimateDays': ESTIMATE_DAYS},
    }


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
        priced = sum(1 for i in data['items'] if i['rate'] is not None)
        stocked = sum(1 for i in data['items'] if i['estQty'] > 0)
        print(f"{company}: {len(data['items'])} items ({priced} priced, {stocked} with estimated stock, {sum(1 for i in data['items'] if i['worldMarket'])} WM-), "
              f"{len(data['customers'])} customers, {len(data['suppliers'])} suppliers, sister ledger {'found' if data['sister']['ledger'] else 'MISSING'}, "
              f"next {', '.join(k + ' ' + str(s['last'] + 1) for k, s in data['series'].items())} -> {path} ({os.path.getsize(path) // 1024} KB)")
    print('Local only: the output folder is git-ignored and never deployed.')


if __name__ == '__main__':
    main()
