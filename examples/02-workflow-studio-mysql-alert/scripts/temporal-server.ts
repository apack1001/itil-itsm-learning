import {spawn} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {projectRoot} from '../server/temporal/config';
const path=resolve(process.env.DEMO_TEMPORAL_DB??resolve(projectRoot,'.runtime/temporal-server.db'));mkdirSync(dirname(path),{recursive:true});
const child=spawn(process.env.TEMPORAL_CLI??resolve(projectRoot,'.runtime/bin/temporal'),['server','start-dev','--ip','127.0.0.1','--port',process.env.TEMPORAL_PORT??'7233','--ui-ip','127.0.0.1','--ui-port',process.env.TEMPORAL_UI_PORT??'8233','--db-filename',path],{stdio:'inherit'});
child.on('error',error=>{console.error(error.message+'；先执行 npm run temporal:install');process.exitCode=1});
for(const signal of ['SIGINT','SIGTERM'] as const)process.on(signal,()=>child.kill(signal));
child.on('exit',code=>{process.exitCode=code??0});
