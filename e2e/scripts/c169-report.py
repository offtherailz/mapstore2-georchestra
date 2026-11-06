#!/usr/bin/env python3
"""Builds the result table of the C169 test plan from Playwright runs.

Each scenario of the plan is linked to MapStore specs (file:line of their tests) by the
mapping table of the e2e plan. The script reads that table and the results, and writes
one row per scenario: whether a test ran and its outcome. When the results of the same
tests on the previous release are given, a failure is marked as a regression only if the
test passes there.

    python3 scripts/c169-report.py <plan.md> <results> <output.md> [output.csv] [results 2025.02]

<results> is the JSON report of Playwright, or a merged.json ({"file:line": [status, error, title]}).
"""
import csv
import json
import re
import sys

ROW = re.compile(r'^\| (\d{6,}) \|')
ANSI = re.compile(r'\x1b\[[0-9;]*m')

LABEL = {
    'passed': 'passato', 'flaky': 'passato (flaky)', 'failed': 'fallito', 'timedOut': 'fallito (timeout)',
    'interrupted': 'interrotto', 'skipped': 'saltato',
    # passed only with a 1280x1000 window: the geOrchestra header leaves little room at 720 px
    'passed-tall': 'passato con finestra alta'
}
# from the worst to the best
ORDER = ['fallito (timeout)', 'fallito', 'interrotto', 'passato con finestra alta', 'passato (flaky)', 'passato', 'saltato']

NOT_APPLICABLE = [
    (re.compile(r'GeoStore create (user|group)'), 'non applicabile: utenti e gruppi sono in LDAP, in sola lettura'),
    (re.compile(r'mapstore-login-menu|btn-success|alert-danger'),
     'non applicabile: login dal gateway geOrchestra, non dal menu MapStore'),
    (re.compile(r'mapstore-langselector'), 'non applicabile: in geOrchestra la lingua segue il browser, senza selettore'),
]


def first_line(error):
    return ANSI.sub('', error or '').strip().split('\n')[0][:160]


def read_plan(path):
    area = ''
    rows = []
    for line in open(path, encoding='utf8'):
        if line.startswith('### Area'):
            area = line[4:].strip()
        if not ROW.match(line):
            continue
        cells = [c.strip() for c in line.strip().strip('|').split('|')]
        rid, title, state, steps, clients, tag, test, coverage, match, notes = (cells + [''] * 10)[:10]
        rows.append({'area': area, 'id': rid, 'title': title, 'plan_state': state, 'steps': steps,
                     'tag': tag, 'test': test, 'coverage': coverage, 'match': match, 'notes': notes})
    return rows


def read_results(path):
    """file:line -> (status, first error line, test title)"""
    data = json.load(open(path, encoding='utf8'))
    if 'suites' not in data:
        return {key: (status, ANSI.sub('', error or ''), title) for key, (status, error, title) in data.items()}
    found = {}

    def walk(suite):
        for spec in suite.get('specs', []):
            key = f"{spec['file'].split('/')[-1]}:{spec['line']}"
            for test in spec.get('tests', []):
                results = test.get('results', [])
                last = results[-1] if results else {}
                status = 'flaky' if test.get('status') == 'flaky' else last.get('status', 'skipped')
                found[key] = (status, ANSI.sub('', (last.get('error') or {}).get('message', '')), spec['title'])
        for child in suite.get('suites', []):
            walk(child)

    for suite in data.get('suites', []):
        walk(suite)
    return found


def parse_refs(text):
    """'annotations:101, map-3d:86(note)' -> [('annotations.spec.js', 101), ...]; line may be None."""
    refs = []
    for item in re.split(r'[,;]', text or ''):
        item = re.sub(r'\(.*?\)', '', item).strip().split(' ')[0]
        if not item or item.lower() in ('-', 'nessuno', 'none'):
            continue
        name, _, line = item.partition(':')
        if not name.endswith('.spec.js'):
            name = f'{name}.spec.js'
        refs.append((name, int(line) if line.isdigit() else None))
    return refs


def find(results, name, line):
    """Tests of `name`: the one declared at `line` or the closest before it; all of them without a line."""
    tests = sorted((int(k.split(':')[1]), v) for k, v in results.items() if k.split(':')[0] == name)
    if not tests:
        return []
    if line is None:
        return [v for _, v in tests]
    before = [t for t in tests if t[0] <= line]
    return [(before[-1] if before else tests[0])[1]]


# Specs left out of the geOrchestra run: the feature belongs to another geOrchestra component.
EXCLUDED_SPECS = {
    'accounts.spec.js': 'non applicabile: utenti e gruppi gestiti dalla console geOrchestra e da LDAP',
    'auth.spec.js': 'non applicabile: login e logout fatti dal gateway geOrchestra',
    'smoke.spec.js': 'non applicabile: login e logout fatti dal gateway geOrchestra',
    'ldap.spec.js': 'non applicabile: autenticazione fatta dal gateway geOrchestra',
    'oidc.spec.js': 'non applicabile: autenticazione fatta dal gateway geOrchestra',
}


def outcome(row, results):
    refs = parse_refs(row['test'])
    if refs and all(name in EXCLUDED_SPECS for name, _ in refs):
        return 'non applicabile', EXCLUDED_SPECS[refs[0][0]]
    if not refs:
        if row['tag'].startswith('E'):
            return 'non eseguito', 'servizi esterni: solo su DEV/qua'
        if row['tag'].startswith('M'):
            return 'non eseguito', 'test manuale, nessun test automatico'
        return 'non eseguito', 'nessun test automatico'
    found = [hit for name, line in refs for hit in find(results, name, line)]
    if not found:
        return 'non eseguito', 'test non presente nel run'
    labels = [LABEL.get(status, status) for status, _, _ in found]
    worst = min(labels, key=lambda label: ORDER.index(label) if label in ORDER else 99)
    error = next((e for _, e, _ in found if e), '')
    if worst.startswith('fallito'):
        for pattern, label in NOT_APPLICABLE:
            if pattern.search(error):
                return 'non applicabile', label
    return worst, first_line(error)


def main():
    plan, results_path, out_md = sys.argv[1:4]
    out_csv = sys.argv[4] if len(sys.argv) > 4 else None
    old = read_results(sys.argv[5]) if len(sys.argv) > 5 else {}
    rows = read_plan(plan)
    results = read_results(results_path)
    for row in rows:
        row['result'], row['detail'] = outcome(row, results)
        row['old'] = ''
        if row['result'].startswith('fallito') and old:
            previous, _ = outcome(row, old)
            row['old'] = previous
            if previous.startswith('fallito') or previous == 'non applicabile':
                row['result'] = 'fallito anche in 2025.02'
            elif previous.startswith('passato'):
                row['result'] = 'REGRESSIONE (passa in 2025.02)'

    counts = {}
    for row in rows:
        counts[row['result']] = counts.get(row['result'], 0) + 1

    with open(out_md, 'w', encoding='utf8') as out:
        out.write('| Esito | Scenari |\n|---|---|\n')
        for key, value in sorted(counts.items(), key=lambda kv: -kv[1]):
            out.write(f'| {key} | {value} |\n')
        out.write(f'| **Totale** | **{len(rows)}** |\n')
        area = None
        for row in rows:
            if row['area'] != area:
                area = row['area']
                out.write(f'\n### {area}\n\n| ID | Scenario | Run feb. | Test | Corrisp. | Esito | Dettaglio |\n'
                          '|---|---|---|---|---|---|---|\n')
            detail = row['detail'].replace('|', '\\|')
            if row['notes'] and not row['result'].startswith('passato'):
                detail = f"{detail} ({row['notes']})" if detail else row['notes']
            out.write(f"| {row['id']} | {row['title']} | {row['plan_state']} | {row['test'] or '-'} | "
                      f"{row['match']} {row['coverage']} | {row['result']} | {detail} |\n")

    if out_csv:
        with open(out_csv, 'w', newline='', encoding='utf8') as out:
            writer = csv.writer(out)
            writer.writerow(['id', 'area', 'scenario', 'plan_state', 'test', 'match', 'coverage',
                             'result', 'result_2025_02', 'detail', 'notes'])
            for row in rows:
                writer.writerow([row['id'], row['area'], row['title'], row['plan_state'], row['test'],
                                 row['match'], row['coverage'], row['result'], row['old'], row['detail'], row['notes']])
    print(json.dumps(counts, ensure_ascii=False))


if __name__ == '__main__':
    main()
