import time
from zeroconf import Zeroconf, ServiceBrowser, ServiceListener
class L(ServiceListener):
    def add_service(s,z,t,n):
        i=z.get_service_info(t,n)
        print(t,n.split('.')[0][:14]+'…',i and i.parsed_addresses(),i and i.port,{k.decode():(v or b'').decode('utf8','replace') if k in(b'md',b'fn',b'st',b'rs',b've',b'ca') else '*' for k,v in (i.properties if i else {}).items()})
    update_service=remove_service=lambda *a:None
z=Zeroconf()
ServiceBrowser(z,["_googlecast._tcp.local.","_androidtvremote2._tcp.local.","_androidtvremote._tcp.local."],L())
time.sleep(8);z.close()
