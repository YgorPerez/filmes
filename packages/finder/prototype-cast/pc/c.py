# PROTOTYPE #4922: throwaway open Cast sender. usage: status | launch
import sys,time,json,ssl,socket,struct,re
from pychromecast.generated import cast_channel_pb2 as pb
class C:
    def __init__(s,ip,port=8009):
        x=ssl.create_default_context();x.check_hostname=False;x.verify_mode=ssl.CERT_NONE
        s.s=x.wrap_socket(socket.create_connection((ip,port),5));s.n=0;s.buf=b''
    def send(s,to,ns,d):
        m=pb.CastMessage();m.protocol_version=0;m.source_id='sender-4922';m.destination_id=to;m.namespace=ns;m.payload_type=0;m.payload_utf8=json.dumps(d)
        b=m.SerializeToString();s.s.sendall(struct.pack('>I',len(b))+b)
    def connect(s,to):s.send(to,'urn:x-cast:com.google.cast.tp.connection',{'type':'CONNECT'})
    def recv(s,t=5):
        s.s.settimeout(t)
        def r(n):
            b=b''
            while len(b)<n:
                c=s.s.recv(n-len(b))
                if not c: raise EOFError
                b+=c
            return b
        m=pb.CastMessage();m.ParseFromString(r(struct.unpack('>I',r(4))[0]))
        d=json.loads(m.payload_utf8)
        if d.get('type')=='PING': s.send(m.source_id,'urn:x-cast:com.google.cast.tp.heartbeat',{'type':'PONG'});return s.recv(t)
        return m.source_id,m.namespace,d
    def rc(s,d): s.n+=1;s.send('receiver-0','urn:x-cast:com.google.cast.receiver',{**d,'requestId':s.n})
def show(d):
    st=d.get('status',{})
    return {'apps':[{k:a.get(k) for k in('appId','displayName','isIdleScreen','statusText','appType','launchedFromCloud')} for a in st.get('applications',[])],'volume':st.get('volume',{}),'active':st.get('isActiveInput'),'standby':st.get('isStandBy')}
if __name__=='__main__':
    c=C(__import__('os').environ['TV']);c.connect('receiver-0');c.rc({'type':'GET_STATUS'})
    while 1:
        f,ns,d=c.recv()
        if d.get('type')=='RECEIVER_STATUS': print(time.strftime('%T'),json.dumps(show(d),ensure_ascii=False));break
