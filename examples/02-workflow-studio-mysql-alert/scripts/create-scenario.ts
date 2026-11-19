import {writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {parseIntent} from '../src/engine';
const args=process.argv.slice(2);
if(args.length!==2||args[0]!=='--intent')throw Error('Usage: npm run scenario -- --intent "为 lab-db-01 配置 CPU 超过 80% 持续 5 分钟的告警。"');
const plan=parseIntent(args[1]);
await mkdir(resolve('materials'),{recursive:true});
await writeFile(resolve('materials/scenario.json'),JSON.stringify({synthetic:true,plan},null,2)+'\n');
console.log('Created materials/scenario.json; no workflow executed.');
