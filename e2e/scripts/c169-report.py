#!/usr/bin/env python3
"""Builds the result table of the C169 test plan from a Playwright run.

Each scenario of the plan is linked to a MapStore spec (file:line of its test) by the
mapping table of the e2e plan. The script reads that table and the JSON report of
Playwright, and writes one row per scenario: whether a test ran and its outcome.

    python3 scripts/c169-report.py <plan.md> <reports/results.json> <output.md> [output.csv]
"""
import csv
import json
import re
import sys

ROW = re.compile(r'^\| (\d{6,}) \|')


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
    report = json.load(open(path, encoding='utf8'))
    found = {}

    def walk(suite):
        for spec in suite.get('specs', []):
            key = f"{spec['file'].split('/')[-1]}:{spec['line']}"
            for test in spec.get('tests', []):
                results = test.get('results', [])
                last = results[-1] if results else {}
                status = last.get('status', 'skipped')
                if test.get('status') == 'flaky':
                    status = 'flaky'
                error = (last.get('error') or {}).get('message', '')
                error = re.sub(r'\x1b\[[0-9;]*m', '', error).strip().split('\n')[0][:160]
                found[key] = (status, error, spec['title'])
        for child in suite.get('suites', []):
            walk(child)

    for suite in report.get('suites', []):
        walk(suite)
    return found


LABEL = {
    'passed': 'passato', 'flaky': 'passato (flaky)', 'failed': 'fallito', 'timedOut': 'fallito (timeout)',
    'interrupted': 'interrotto', 'skipped': 'saltato'
}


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
    """Test of `name` declared at `line`, or the closest one declared before it."""
    tests = [(int(k.split(':')[1]), v) for k, v in results.items() if k.split(':')[0] == name]
    if not tests:
        return None
    if line is None:
        return None
    before = [t for t in tests if t[0] <= line]
    return max(before, key=lambda t: t[0])[1] if before else min(tests, key=lambda t: t[0])[1]


ORDER = ['fallito (timeout)', 'fallito', 'interrotto', 'passato (flaky)', 'passato', 'saltato']


def outcome(row, results):
    refs = parse_refs(row['test'])
    if not refs:
        if row['tag'].startswith('E'):
            return 'non eseguito', 'servizi esterni: solo su DEV/qua', ''
        if row['tag'].startswith('M'):
            return 'non eseguito', 'test manuale, nessun test automatico', ''
        return 'non eseguito', 'nessun test automatico', ''
    found = []
    for name, line in refs:
        if line is None:
            file_tests = [v for k, v in results.items() if k.split(':')[0] == name]
            found.extend(file_tests)
        else:
            hit = find(results, name, line)
            if hit:
                found.append(hit)
    if not found:
        return 'non eseguito', 'test non trovato nel run', ''
    labels = [LABEL.get(s, s) for s, _, _ in found]
    worst = min(labels, key=lambda l: ORDER.index(l) if l in ORDER else 99)
    if worst == 'saltato' or all(l == 'saltato' for l in labels):
        worst = 'saltato'
    elif 'saltato' in labels and worst == 'passato':
        worst = 'passato'
    errors = [e for s, e, _ in found if e]
    return worst, (errors[0] if errors else ''), '; '.join(t for _, _, t in found)


def main():
    plan, results_path, out_md = sys.argv[1:4]
    out_csv = sys.argv[4] if len(sys.argv) > 4 else None
    rows = read_plan(plan)
    results = read_results(results_path)
    for row in rows:
        row['result'], row['detail'], row['test_title'] = outcome(row, results)

    counts = {}
    for row in rows:
        counts[row['result']] = counts.get(row['result'], 0) + 1

    with open(out_md, 'w', encoding='utf8') as out:
        out.write('| Esito | Scenari |\n|---|---|\n')
        for key, value in sorted(counts.items(), key=lambda kv: -kv[1]):
            out.write(f'| {key} | {value} |\n')
        out.write(f'| **Totale** | **{len(rows)}** |\n\n')
        area = None
        for row in rows:
            if row['area'] != area:
                area = row['area']
                out.write(f'\n### {area}\n\n| ID | Scenario | Run feb. | Test | Corrisp. | Esito | Dettaglio |\n'
                          '|---|---|---|---|---|---|---|\n')
            detail = row['detail'].replace('|', '\\|')
            note = f" ({row['notes']})" if row['notes'] and row['result'] != 'passato' else ''
            out.write(f"| {row['id']} | {row['title']} | {row['plan_state']} | {row['test'] or '-'} | "
                      f"{row['match']} {row['coverage']} | {row['result']} | {detail}{note} |\n")

    if out_csv:
        with open(out_csv, 'w', newline='', encoding='utf8') as out:
            writer = csv.writer(out)
            writer.writerow(['id', 'area', 'scenario', 'plan_state', 'test', 'match', 'coverage', 'result', 'detail', 'notes'])
            for row in rows:
                writer.writerow([row['id'], row['area'], row['title'], row['plan_state'], row['test'], row['match'],
                                 row['coverage'], row['result'], row['detail'], row['notes']])
    print(json.dumps(counts, ensure_ascii=False))


if __name__ == '__main__':
    main()
