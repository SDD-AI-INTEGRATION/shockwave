import { spawnSync } from 'node:child_process';
const result=spawnSync(process.execPath,['tests/lesson-learned-review.cjs'],{env:{...process.env,SHOCKWAVE_REVIEW_BUNDLE:'dist-legacy/review-api.js'},stdio:'inherit'});
if(result.error)throw result.error;
process.exit(result.status??1);
