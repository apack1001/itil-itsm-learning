import {defineConfig,devices} from '@playwright/test';
import {resolve} from 'node:path';
export default defineConfig({testDir:'./tests',timeout:30000,workers:1,reporter:'list',use:{baseURL:'http://127.0.0.1:4609',...devices['Desktop Chrome'],viewport:{width:1440,height:1000},screenshot:'only-on-failure'},webServer:{command:'npm run dev -- --port 4609',url:'http://127.0.0.1:4609',env:{DEMO_LEGACY_MYSQL:'1',DEMO_STATE_FILE:resolve('.runtime/test-skill-state.json')},reuseExistingServer:false,timeout:30000}});
