from c import C,show
c=C(__import__('os').environ['TV']);c.connect('receiver-0');c.rc({'type':'GET_STATUS'})
while 1:
    f,n,d=c.recv()
    if d.get('type')!='RECEIVER_STATUS':continue
    a=d['status'].get('applications',[]);print([x['appId'] for x in a])
    if a and a[0]['appId']=='1757CE0E':c.rc({'type':'STOP','sessionId':a[0]['sessionId']})
    else:break
