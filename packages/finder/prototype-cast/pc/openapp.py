import asyncio,sys,time
from androidtvremote2 import AndroidTVRemote
async def main():
    r=AndroidTVRemote('Finder (prototipo)','cert.pem','key.pem',__import__('os').environ['TV'],enable_ime=False)
    t=time.time();await r.async_connect();print('%.2fs connected on=%s %s'%(time.time()-t,r.is_on,{k:v for k,v in (r.device_info or {}).items()}))
    r.send_launch_app_command(sys.argv[1]);print('%.2fs sent'%(time.time()-t));await asyncio.sleep(1.5);r.disconnect()
asyncio.run(main())
