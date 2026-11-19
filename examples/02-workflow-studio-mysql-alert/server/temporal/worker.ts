import {NativeConnection,Worker} from '@temporalio/worker';
import {fileURLToPath} from 'node:url';
import {MysqlStore} from './store';
import {mysqlActivities} from './activities';
import {temporalConfig} from './config';
const config=temporalConfig();
const connection=await NativeConnection.connect({address:config.address});
const store=new MysqlStore(config.dbPath);
try{
  const worker=await Worker.create({connection,namespace:config.namespace,taskQueue:config.taskQueue,workflowsPath:fileURLToPath(new URL('./workflows.ts',import.meta.url)),activities:mysqlActivities(store,config.deliveryDelayMs),maxConcurrentActivityTaskExecutions:4,shutdownGraceTime:'5 seconds'});
  console.log('MYSQL_WORKER_READY '+JSON.stringify({taskQueue:config.taskQueue,dbPath:config.dbPath}));
  await worker.run();
}finally{store.close();await connection.close()}
