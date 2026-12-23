#!/usr/bin/env python3
"""Soma a contagem de drops de sorte (Strange Pheromone e Boss Token) dos painéis do PokeGrid.

Cada painel guarda a própria contagem em localStorage.pgDiscordNotifyLuck (v3.96.0 do userscript):
abates, tempo de hunt ativa e drops por hunt. Este script lê os 4 painéis direto do disco (mesmo
leitor de LevelDB do read-panel-logs.py), soma por hunt e mostra:

  - a tabela por hunt (abates/h, 1 feromônio a cada N abates, 1 token a cada N abates, drops/h);
  - a taxa por região, que é o que diz se a chance muda de um lugar para outro.

Uso:
    python tools/soma-drops-sorte.py                 # todos os painéis
    python tools/soma-drops-sorte.py --panel 2       # só a conta2
    python tools/soma-drops-sorte.py --min 5000      # só hunts com pelo menos 5000 abates
    python tools/soma-drops-sorte.py --json          # saída em JSON
    python tools/soma-drops-sorte.py --extra a.json  # soma também um "Exportar contagem" de outro PC

Hunt com menos de 5000 abates sai marcada com "~" (amostra pequena).
"""
import argparse
import glob
import importlib.util
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SMALL = 5000
MIN_MS = 10 * 60 * 1000
KEY = 'pgDiscordNotifyLuck'


def load_reader():
    spec = importlib.util.spec_from_file_location('read_panel_logs', os.path.join(HERE, 'read-panel-logs.py'))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    mod.KEYS = (KEY,)
    return mod


def add(total, slug, h):
    t = total.setdefault(slug, {'kills': 0, 'ms': 0, 'fer': 0, 'ferN': 0, 'tok': 0, 'tokN': 0, 'regiao': None, 'nivel': None})
    for k in ('kills', 'ms', 'fer', 'ferN', 'tok', 'tokN'):
        t[k] += int(h.get(k) or 0)


def add_export(total, exp):
    """Arquivo do botão "Exportar contagem" (linhas já calculadas)."""
    for r in exp.get('hunts') or []:
        t = total.setdefault(r['hunt'], {'kills': 0, 'ms': 0, 'fer': 0, 'ferN': 0, 'tok': 0, 'tokN': 0, 'regiao': None, 'nivel': None})
        t['kills'] += int(r.get('abates') or 0)
        t['ms'] += int(float(r.get('horas') or 0) * 3600000)
        t['fer'] += int(r.get('feromonios') or 0)
        t['ferN'] += int(r.get('dropsFeromonio') or 0)
        t['tok'] += int(r.get('tokens') or 0)
        t['tokN'] += int(r.get('dropsToken') or 0)
        t['regiao'] = t['regiao'] or r.get('regiao')
        t['nivel'] = t['nivel'] or r.get('nivel')


def row(slug, t):
    horas = t['ms'] / 3600000
    medido = t['ms'] >= MIN_MS
    return {
        'hunt': slug, 'regiao': t['regiao'], 'nivel': t['nivel'], 'abates': t['kills'], 'horas': round(horas, 2),
        'abatesPorHora': round(t['kills'] / horas) if medido else None,
        'feromonios': t['fer'], 'dropsFeromonio': t['ferN'], 'tokens': t['tok'], 'dropsToken': t['tokN'],
        'abatesPorFeromonio': round(t['kills'] / t['ferN']) if t['ferN'] else None,
        'abatesPorToken': round(t['kills'] / t['tokN']) if t['tokN'] else None,
        'sortePorHora': round((t['ferN'] + t['tokN']) / horas, 3) if medido else None,
        'amostraPequena': t['kills'] < SMALL,
    }


def fmt(x):
    return '-' if x is None else f'{x:,}'.replace(',', '.')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--panel', type=int, help='número do painel (1..4); padrão: todos')
    ap.add_argument('--min', type=int, default=0, help='só hunts com pelo menos N abates')
    ap.add_argument('--json', action='store_true', help='saída em JSON')
    ap.add_argument('--extra', action='append', default=[], help='arquivo do "Exportar contagem" de outro PC (pode repetir)')
    args = ap.parse_args()
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass

    reader = load_reader()
    parts = sorted(glob.glob(os.path.join(reader.BASE, 'conta*')))
    if args.panel:
        parts = [p for p in parts if p.endswith(f'conta{args.panel}')]
    total, fontes = {}, []
    for part in parts:
        rec = reader.read_panel(part).get(KEY)
        hunts = (rec or {}).get('hunts') or {}
        fontes.append({'painel': os.path.basename(part), 'hunts': len(hunts), 'abates': sum(int(h.get('kills') or 0) for h in hunts.values())})
        for slug, h in hunts.items():
            add(total, slug, h)
    for f in args.extra:
        exp = json.load(open(f, encoding='utf-8'))
        add_export(total, exp)
        fontes.append({'painel': os.path.basename(f), 'hunts': len(exp.get('hunts') or []), 'abates': sum(int(r.get('abates') or 0) for r in exp.get('hunts') or [])})

    # região e nível: do export, senão do catálogo público do jogo (sem login); sem rede, fica em branco
    if any(t['regiao'] is None for t in total.values()):
        try:
            import urllib.request
            req = urllib.request.Request('https://poke.idleworld.online/api/game/map-markers', headers={'User-Agent': 'Mozilla/5.0'})
            mm = json.load(urllib.request.urlopen(req, timeout=15))
            cat = {str(h.get('slug', '')).lower(): h for h in mm.get('hunts') or []}
            for slug, t in total.items():
                h = cat.get(slug)
                if h:
                    t['regiao'] = t['regiao'] or h.get('area')
                    t['nivel'] = t['nivel'] or h.get('level')
        except Exception:
            pass

    rows = [row(s, t) for s, t in total.items() if t['kills'] >= args.min]
    rows.sort(key=lambda r: (r['sortePorHora'] is None, -(r['sortePorHora'] or 0), -(r['abatesPorHora'] or 0)))
    regioes = {}
    for r in rows:
        g = regioes.setdefault(r['regiao'] or 'sem região', {'hunts': 0, 'abates': 0, 'dropsFeromonio': 0, 'feromonios': 0, 'dropsToken': 0})
        g['hunts'] += 1
        for k in ('abates', 'dropsFeromonio', 'feromonios', 'dropsToken'):
            g[k] += r[k]
    for g in regioes.values():
        g['abatesPorFeromonio'] = round(g['abates'] / g['dropsFeromonio']) if g['dropsFeromonio'] else None
        g['abatesPorToken'] = round(g['abates'] / g['dropsToken']) if g['dropsToken'] else None
        g['feromoniosPorDrop'] = round(g['feromonios'] / g['dropsFeromonio'], 2) if g['dropsFeromonio'] else None

    if args.json:
        print(json.dumps({'fontes': fontes, 'regioes': regioes, 'hunts': rows}, ensure_ascii=False, indent=1))
        return 0

    for f in fontes:
        print(f"{f['painel']}: {fmt(f['abates'])} abates em {f['hunts']} hunts")
    if not rows:
        print('\nNenhuma contagem ainda. O contador começa na v3.96.0 do script (Atualizar no PokeGrid e recarregar os painéis).')
        return 0
    print(f"\n{'hunt':<22}{'região':<11}{'lv':>5}{'abates/h':>10}{'abates':>10}{'ferom.':>8}{'1 a cada':>10}{'tokens':>8}{'1 a cada':>10}{'sorte/h':>9}")
    for r in rows:
        nome = ('~ ' if r['amostraPequena'] else '  ') + r['hunt']
        print(f"{nome:<22}{(r['regiao'] or '-'):<11}{fmt(r['nivel']):>5}{fmt(r['abatesPorHora']):>10}{fmt(r['abates']):>10}{fmt(r['feromonios']):>8}{fmt(r['abatesPorFeromonio']):>10}{fmt(r['tokens']):>8}{fmt(r['abatesPorToken']):>10}{('-' if r['sortePorHora'] is None else str(r['sortePorHora']).replace('.', ',')):>9}")
    print('\nPor região (é o que mostra se a chance muda de um lugar para outro):')
    for k, g in sorted(regioes.items(), key=lambda kv: -kv[1]['abates']):
        print(f"  {k:<11}{fmt(g['abates']):>10} abates · feromônio 1 a cada {fmt(g['abatesPorFeromonio'])} ({fmt(g['feromonios'])} em {fmt(g['dropsFeromonio'])} drops) · token 1 a cada {fmt(g['abatesPorToken'])}")
    print('\n~ = amostra pequena (menos de 5.000 abates): a taxa ainda não é confiável.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
