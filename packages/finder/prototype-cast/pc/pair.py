import asyncio,os,sys,time
from androidtvremote2 import AndroidTVRemote,InvalidAuth
async def main():
    r=AndroidTVRemote('Finder (prototipo)','cert.pem','key.pem',__import__('os').environ['TV'])
    await r.async_generate_cert_if_missing()
    await r.async_start_pairing();print('code on the TV',flush=True)
    for _ in range(110):
        if os.path.exists('code'):break
        await asyncio.sleep(1)
    else: sys.exit('no code')
    try: await r.async_finish_pairing(open('code').read().strip());print('paired')
    except Exception as e:print('refused',type(e).__name__)
asyncio.run(main())
