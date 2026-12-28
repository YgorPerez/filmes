"""blocks.py <text> <folder>: the code of the text, a file each."""
import os, re, sys
text = open(sys.argv[1], encoding='utf8').read()
os.makedirs(sys.argv[2], exist_ok=True)
for n, block in enumerate(re.findall(r'```powershell\n(.*?)```', text, re.S)):
    open(f'{sys.argv[2]}/{n}.ps1', 'w', encoding='utf8').write(block)
open(f'{sys.argv[2]}/keep-data.mjs', 'w', encoding='utf8', newline='\n').write(re.search(r'```js\n(.*?)```', text, re.S).group(1))
