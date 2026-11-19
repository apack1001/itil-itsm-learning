"""Validate local teaching references and synthetic fixtures; no external requests."""
from pathlib import Path
from urllib.parse import urlsplit,unquote
from html.parser import HTMLParser
import json,re,hashlib
ROOT=Path(__file__).resolve().parent.parent
EXCLUDED={'node_modules','dist','.runtime','test-results','playwright-report','__pycache__','.git'}
MEDIA={'.mp4','.mov','.m4v','.webm','.ogv','.mp3','.wav','.srt','.vtt','.pdf','.docx','.zip','.png','.jpg','.jpeg'}
files=[p for p in ROOT.rglob('*') if p.is_file() and not (set(p.relative_to(ROOT).parts)&EXCLUDED)]
errors=[];local_links=0
class Links(HTMLParser):
    def __init__(self,text):
        super().__init__();self.links=[];self.feed(text)
    def handle_starttag(self,tag,attrs):
        for key,value in attrs:
            if key in {'href','src'} and value:self.links.append(value)
for p in files:
    if p.suffix.lower() in MEDIA:errors.append('Unexpected binary/media file: '+str(p.relative_to(ROOT)))
    if p.suffix in {'.md','.html'}:
        text=p.read_text();links=Links(text).links if p.suffix=='.html' else re.findall(r'\[[^\]]+\]\(([^)]+)\)',text)
        for href in links:
            u=urlsplit(href)
            if u.scheme or u.netloc or not u.path:continue
            target=(p.parent/unquote(u.path).lstrip("/")).resolve();local_links+=1
            if not target.exists():errors.append(str(p.relative_to(ROOT))+': missing '+href)
fixtures=json.loads((ROOT/'examples/02-workflow-studio-mysql-alert/materials/fixtures.json').read_text())
if fixtures.get('synthetic') is not True:errors.append('Fixtures must be synthetic.')
if {r['id'] for r in fixtures['resources']}!={'lab-db-01','lab-db-02'}:errors.append('Unexpected fixture resource.')
if not all(r['hostname'].endswith('.example') and r['environment']=='sandbox' for r in fixtures['resources']):errors.append('Unexpected resource endpoint.')
for metric in fixtures['metrics'].values():
    if metric['unit']!='percent' or len(metric['samples'])!=30 or not all(0<=v<=100 for v in metric['samples']):errors.append('Invalid synthetic samples.')
infra=json.loads((ROOT/'examples/02-workflow-studio-mysql-alert/materials/infrastructure.json').read_text())
if infra.get('synthetic') is not True:errors.append('Infrastructure must be synthetic.')
for domain in ['compute','storage','network']:
    if len({r['id'] for r in infra[domain]})!=len(infra[domain]) or not all(r['environment']=='sandbox' for r in infra[domain]):errors.append('Invalid infrastructure identities: '+domain)
if {t['resourceId'] for t in infra['topologies']}!={r['id'] for r in fixtures['resources']}:errors.append('Infrastructure topology must cover service resources.')
for topology in infra['topologies']:
    for domain in ['compute','storage','network']:
        if topology[domain+'Id'] not in {r['id'] for r in infra[domain]}:errors.append('Missing topology target: '+domain)
if not all(0<=r['usedGiB']<=r['capacityGiB'] and r['capacityGiB']>0 for r in infra['storage']):errors.append('Invalid storage capacity.')
if not all(0<=r['cpuPercent']<=100 for r in infra['compute']):errors.append('Invalid compute utilization.')
if not all(0<=r['packetLossPercent']<=100 and r['latencyMs']>=0 for r in infra['network']):errors.append('Invalid network measurements.')
dev_path=ROOT/'examples/02-workflow-studio-mysql-alert/materials/development.json'
dev=json.loads(dev_path.read_text())
if dev.get('synthetic') is not True or dev['policy']['environment']!='sandbox' or dev['policy']['approval']!='catalog-approved':errors.append('Developer fixtures must use the synthetic sandbox policy.')
if dev['template']['id']!='node-service-v1' or len(dev['template']['stages'])!=3:errors.append('Invalid developer template.')
if dev['mysql']['maxInstances']!=2 or dev['mysql']['totalStorageGiB']!=100:errors.append('Unexpected teaching quota.')
if {s['revision'] for s in dev['sources']}!={'v1','v2'} or not all(re.fullmatch(r'[0-9a-f]{40}',s['commit']) and re.fullmatch(r'sha256:[0-9a-f]{64}',s['digest']) and s['testCount']>0 for s in dev['sources']):errors.append('Invalid synthetic build sources.')
model=json.loads((ROOT/'04-operational-design-and-roadmap/sample.json').read_text());ids={o['id'] for o in model['objects']}
if not model['synthetic'] or not all(r['from'] in ids and r['to'] in ids for r in model['relations']):errors.append('Invalid ontology sample.')
scenario=ROOT/'examples/02-workflow-studio-mysql-alert/materials/scenario.json'
if scenario.exists():
    value=json.loads(scenario.read_text())
    if not value['synthetic'] or value['plan']['planner']!='offline':errors.append('Scenario must use offline planning.')
report_path=ROOT/'05-training-and-validation/validation.json'
report={'status':'passed' if not errors else 'failed','scope':'Local references, media exclusions, synthetic resource/developer fixtures and ontology relations','localLinks':local_links,'authoredFiles':len(files),'errors':errors,'fixturesSha256':hashlib.sha256((ROOT/'examples/02-workflow-studio-mysql-alert/materials/fixtures.json').read_bytes()).hexdigest(),'developmentFixturesSha256':hashlib.sha256(dev_path.read_bytes()).hexdigest()}
report_path.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(report,ensure_ascii=False,indent=2))
raise SystemExit(bool(errors))
