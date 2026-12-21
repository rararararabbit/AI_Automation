#!/usr/bin/env node
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildDashboardDemo,runDemoCli} from './build-document-demo.mjs';
export {buildDashboardDemo};
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)await runDemoCli(buildDashboardDemo,process.argv.slice(2));
