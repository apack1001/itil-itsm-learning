import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {SkillService} from './server/skill-service';
import {skillApi} from './server/skill-api';
import {MysqlRuntime} from './server/temporal/runtime';
const root=fileURLToPath(new URL('.',import.meta.url));
export default defineConfig(({command})=>{
  const mysql=command==='serve'&&process.env.DEMO_LEGACY_MYSQL!=='1'?new MysqlRuntime():undefined;
  const service=new SkillService(root,process.env.DEMO_STATE_FILE?resolve(process.env.DEMO_STATE_FILE):undefined,mysql);
  const attach=(server:{middlewares:{use:Function};httpServer?:{once:Function}|null})=>{
    server.middlewares.use(skillApi(service));
    if(mysql){const timer=setInterval(()=>void mysql.reconcile(),3000);timer.unref();server.httpServer?.once('close',()=>{clearInterval(timer);void mysql.close()})}
  };
  return {plugins:[react(),{name:'workflow-skill-api',configureServer:attach,configurePreviewServer:attach}],base:'./'};
});
