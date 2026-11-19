"""Render the teaching speech with a small standard-library Markdown subset."""
from pathlib import Path
import html,re
ROOT=Path(__file__).resolve().parent.parent
source=ROOT/'workflow-practice-speech.md'
def inline(text):
    text=html.escape(text)
    text=re.sub(r'`([^`]+)`',r'<code>\1</code>',text)
    text=re.sub(r'\[([^\]]+)\]\(([^)]+)\)',r'<a href="\2">\1</a>',text)
    text=re.sub(r'\*\*([^*]+)\*\*',r'<strong>\1</strong>',text)
    return text
blocks=[]
for paragraph in source.read_text().split('\n\n'):
    text=paragraph.strip()
    if not text:continue
    if text.startswith('#'):
        marker,title=text.split(' ',1);level=len(marker);blocks.append(f'<h{level}>{inline(title)}</h{level}>')
    else:blocks.append('<p>'+inline(text)+'</p>')
css='body{margin:0;background:#f1f5f1;color:#2d493c;font:17px/1.9 system-ui,sans-serif}main{max-width:1000px;margin:30px auto;background:#fff;padding:45px 55px;border-radius:12px}h1{font-size:32px}h2{margin-top:45px;font-size:23px;color:#387052}a{color:#39765b}code{font-size:14px;background:#eef3ec;padding:3px}nav{font-size:13px;border-bottom:1px solid #dce7dc;padding-bottom:18px}@media(max-width:700px){main{margin:0;padding:20px}h1{font-size:27px}}'
page='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>从运维对象到可验收的工作流</title><style>'+css+'</style><main><nav><a href="README.md">学习首页</a> · <a href="examples/02-workflow-studio-mysql-alert/README.md">演示说明</a></nav>'+''.join(blocks)+'</main></html>'
(ROOT/'workflow-practice-speech.html').write_text(page)
print('Built workflow-practice-speech.html')
