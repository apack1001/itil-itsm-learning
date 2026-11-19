import {spawn,type ChildProcess} from 'node:child_process';
import {connect} from 'node:net';
import {resolve} from 'node:path';
import {access} from 'node:fs/promises';
import {projectRoot} from '../server/temporal/config';
const children:ChildProcess[]=[];let stopping=false;
function stop(code=0){if(stopping)return;stopping=true;for(const child of children)child.kill('SIGTERM');process.exitCode=code}
function start(args:string[]){const child=spawn(process.execPath,args,{cwd:projectRoot,stdio:'inherit',env:process.env});children.push(child);child.on('error',e=>{console.error(e);stop(1)});child.on('exit',code=>{if(!stopping)stop(code??1)});return child}
async function portOpen(port:number){return new Promise<boolean>(done=>{const socket=connect(port,'127.0.0.1');socket.setTimeout(500);socket.once('connect',()=>{socket.destroy();done(true)});socket.once('error',()=>{socket.destroy();done(false)});socket.once('timeout',()=>{socket.destroy();done(false)})})}
const cli=process.env.TEMPORAL_CLI??resolve(projectRoot,'.runtime/bin/temporal');await access(cli).catch(()=>{throw Error('先执行 npm run temporal:install 安装本地 Temporal CLI。')});
const port=Number(process.env.TEMPORAL_PORT??7233),ui=Number(process.env.TEMPORAL_UI_PORT??8233);
for(const candidate of [port,ui,4608])if(await portOpen(candidate))throw Error('端口 '+candidate+' 已占用；为避免连接错误的状态目录，请使用 README 中的分开启动方式。');
for(const signal of ['SIGINT','SIGTERM'] as const)process.on(signal,()=>stop());
process.env.TEMPORAL_ADDRESS='127.0.0.1:'+port;
start(['--import','tsx','scripts/temporal-server.ts']);
const deadline=Date.now()+30_000;while(!await portOpen(port)){if(stopping||Date.now()>deadline){stop(1);throw Error('Temporal 启动超时')}await new Promise(r=>setTimeout(r,300))}
start(['--import','tsx','server/temporal/worker.ts']);start(['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4608','--strictPort']);
console.log('Demo: http://127.0.0.1:4608 · Temporal UI: http://127.0.0.1:'+ui);
