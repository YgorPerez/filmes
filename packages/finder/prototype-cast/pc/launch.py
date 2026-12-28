import json,time,sys
from c import C,show
N='urn:x-cast:cloud.temestudo.finder';R='urn:x-cast:com.google.cast.'
c=C(__import__('os').environ['TV']);c.connect('receiver-0');t0=time.time()
def log(*a):print('%6.2fs'%(time.time()-t0),*a,flush=True)
def until(f,s):
    e=time.time()+s
    while time.time()<e:
        try:fr,ns,d=c.recv(max(.1,e-time.time()))
        except TimeoutError:return
        if d.get('type')=='RECEIVER_STATUS':log(json.dumps(show(d)['apps']))
        else:log('finder' if ns==N else 'cast',json.dumps(d,ensure_ascii=False)[:300])
        if f(ns,d):return d
c.rc({'type':'GET_STATUS'});d=until(lambda n,d:d.get('type')=='RECEIVER_STATUS',5)
if d['status'].get('applications'):sys.exit('TV busy')
log('LAUNCH');c.rc({'type':'LAUNCH','appId':'1757CE0E'})
d=until(lambda n,d:any(a.get('transportId') and a['appId']=='1757CE0E' for a in d.get('status',{}).get('applications',[])) if d.get('type')=='RECEIVER_STATUS' else 'ERROR' in d.get('type',''),25)
a=d['status']['applications'][0];log('namespaces',[n['name'] for n in a['namespaces']])
c.connect(a['transportId']);c.send(a['transportId'],N,{'type':'hello'});log('hello')
until(lambda n,d:False,6)
log('title with a false code');c.send(a['transportId'],N,{'type':'title','film':'tt0111161','code':'prototype-no-grant','named':{'title':'Prototype 4922'}})
until(lambda n,d:False,6)
if '--keep' not in sys.argv:
    input_wait=time.sleep(4);c.rc({'type':'STOP','sessionId':a['sessionId']});log('STOP');until(lambda n,d:d.get('type')=='RECEIVER_STATUS',5)
