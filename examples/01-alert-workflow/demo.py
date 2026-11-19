"""Synthetic configuration state machine; no network or database access."""
from copy import deepcopy
import json

def execute(rules, threshold=80, fault=None, inspect=False):
    events=['resource-resolved','synthetic-metric-ready']
    if fault=='no-data':return {'state':'blocked','reason':'no samples','events':events,'writes':0}
    existing=rules.get('lab-db-01:cpu')
    if inspect and not existing:return {'state':'blocked','reason':'no rule','events':events,'writes':0}
    if existing and existing['threshold']!=threshold and not inspect:
        return {'state':'blocked','reason':'configuration conflict','events':events,'writes':0}
    writes=0
    if not existing:
        rules['lab-db-01:cpu']={'id':'synthetic-rule-01','metric':'cpu','threshold':threshold,'minutes':5}
        writes=1;events.append('created')
        if fault=='timeout':events.append('response-lost-and-reconciled')
    else:events.append('reused')
    events.append('readback-verified')
    return {'state':'verified','events':events,'writes':writes,'rule':deepcopy(rules['lab-db-01:cpu'])}

if __name__=='__main__':
    rules={};first=execute(rules);repeat=execute(rules);before=deepcopy(rules);conflict=execute(rules,83)
    no_data={};blocked=execute(no_data,fault='no-data');timed={};recovered=execute(timed,fault='timeout');read_only={};missing=execute(read_only,inspect=True)
    assert first['writes']==1 and repeat['writes']==0 and len(rules)==1
    assert conflict['state']=='blocked' and rules==before
    assert blocked['state']=='blocked' and no_data=={}
    assert recovered['state']=='verified' and len(timed)==1
    assert missing['state']=='blocked' and read_only=={}
    print(json.dumps({'synthetic':True,'passed':6,'checks':['create','reuse','conflict','no-data','lost-response','read-only'],'limits':['configuration only','no continuous evaluation or notifications']},indent=2))
