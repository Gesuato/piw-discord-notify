"""Gera tools/simulador-farm.html com os dados públicos do jogo embutidos.

Uso:  python tools/build-simulador.py            (baixa creatures.json e map-markers do jogo)
      python tools/build-simulador.py --dir PASTA (usa creatures.json e markers.json já baixados)

Os arquivos são públicos (sem login): /game/creatures.json e /api/game/map-markers.
O HTML gerado abre direto no navegador (file://), sem servidor e sem internet.
"""
import argparse
import json
import os
import sys
import urllib.request
from datetime import date

BASE = 'https://poke.idleworld.online'
HERE = os.path.dirname(os.path.abspath(__file__))
TEMPLATE = os.path.join(HERE, 'simulador-farm.template.html')
OUT = os.path.join(HERE, 'simulador-farm.html')


def fetch(path):
    req = urllib.request.Request(BASE + path, headers={'User-Agent': 'simulador-farm'})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode('utf-8'))


def load(args):
    if args.dir:
        with open(os.path.join(args.dir, 'creatures.json'), encoding='utf-8') as f:
            creatures = json.load(f)
        with open(os.path.join(args.dir, 'markers.json'), encoding='utf-8') as f:
            markers = json.load(f)
        return creatures, markers
    return fetch('/game/creatures.json'), fetch('/api/game/map-markers')


CAT = {'PHYSICAL': 'P', 'SPECIAL': 'S'}


def compact(creatures, markers):
    cs = []
    for c in creatures['creatures']:
        moves = []
        for a in c.get('attacks') or []:
            cat = CAT.get(a.get('category'))
            if not cat or not a.get('power'):
                continue   # golpe de status não dá dano
            moves.append([a['name'], a['power'], a['type'], cat, a.get('cooldownMs') or 0,
                          a.get('learnLevel') or 1, a.get('tm') or ''])
        area = c.get('area') or ''
        mul = c.get('johtoXpMul') if area == 'johto' else c.get('orreXpMul') if area == 'orre' else None
        tier = c.get('johtoTier') if area == 'johto' else c.get('orreTier') if area == 'orre' else None
        cs.append({
            'id': c['pokeId'], 'n': c['name'], 'lt': c['looktype'], 'a': area,
            't': [c.get('type1'), c.get('type2')] if c.get('type2') else [c.get('type1')],
            's': [c['baseHp'], c['baseAtk'], c['baseDef'], c['baseSpAtk'], c['baseSpDef'], c['baseSpeed']],
            'x': c.get('experience') or 0, 'm': mul, 'k': tier, 'hl': c.get('huntLevel') or 0, 'mv': moves,
        })
    hunts = []
    for h in markers['hunts']:
        if not h.get('level'):
            continue   # cidade
        rng = h.get('range') or []
        hunts.append({'s': h['slug'], 'n': h['name'], 'lv': h['level'], 'a': h.get('area') or '',
                      'lt': h['looktype'], 'q': rng[4] if len(rng) > 4 else 1})
    return {'creatures': cs, 'hunts': hunts, 'geradoEm': date.today().isoformat()}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dir')
    args = ap.parse_args()
    creatures, markers = load(args)
    data = compact(creatures, markers)
    with open(TEMPLATE, encoding='utf-8') as f:
        tpl = f.read()
    blob = json.dumps(data, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')
    if '/*DADOS*/null' not in tpl:
        sys.exit('marcador /*DADOS*/null não achado no template')
    html = tpl.replace('/*DADOS*/null', blob)
    with open(OUT, 'w', encoding='utf-8', newline='\n') as f:
        f.write(html)
    print(f'ok: {OUT} ({len(html) // 1024} KB, {len(data["creatures"])} espécies, {len(data["hunts"])} hunts)')


if __name__ == '__main__':
    main()
