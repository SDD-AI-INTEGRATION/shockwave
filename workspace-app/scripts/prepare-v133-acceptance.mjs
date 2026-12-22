// Test-only canonical v133 reconstruction. Ordinary preview/self-hosted builds
// never import this helper, and no original business seed or binary is stored.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile,rm,access} from 'node:fs/promises';
import {dirname,resolve,relative,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const workspace=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const referenceRoot=resolve(workspace,'.generated/acceptance-v133');
const distDir=resolve(workspace,'.generated/acceptance-v133-dist');
const require=createRequire(import.meta.url);
const sha256=value=>createHash('sha256').update(value).digest('hex');
let prepared;
let built;

function safePath(root,path){
  assert.equal(typeof path,'string');
  const target=resolve(root,path);
  assert.ok(relative(root,target)&&!relative(root,target).startsWith('..'+sep)&&relative(root,target)!=='..','Reference paths must stay within their root');
  return target;
}

function applySourcePatch(bytes,hunks){
  const lines=bytes.toString('utf8').match(/[^\n]*\n|[^\n]+$/g)??[];
  const output=[];
  let cursor=0;
  for(const hunk of hunks){
    assert.ok(Number.isInteger(hunk.start)&&Number.isInteger(hunk.delete));
    assert.ok(hunk.start>=cursor&&hunk.delete>=0&&hunk.start+hunk.delete<=lines.length,'Source patch range is valid');
    assert.ok(Array.isArray(hunk.lines)&&hunk.lines.every(line=>typeof line==='string'));
    output.push(...lines.slice(cursor,hunk.start),...hunk.lines);
    cursor=hunk.start+hunk.delete;
  }
  return Buffer.from([...output,...lines.slice(cursor)].join(''));
}

async function reconstruct(){
  const manifestBytes=await readFile(resolve(workspace,'acceptance/v133/source-manifest.json'));
  const manifest=JSON.parse(manifestBytes);
  const patchFile=JSON.parse(await readFile(resolve(workspace,'acceptance/v133/source-patch.json'),'utf8'));
  assert.equal(manifest.schema,1);assert.equal(patchFile.schema,1);
  assert.equal(manifest.commit,'def87cdf2d2556a78178f790c91b386a264ec280');
  const patches=new Map(patchFile.patches.map(patch=>[patch.path,patch.hunks]));
  assert.equal(patches.size,patchFile.patches.length,'No duplicate reference patch');
  const seeds=new Set(manifest.syntheticSeedReplacements.map(entry=>entry.path));
  assert.deepEqual([...seeds].sort(),['packages/shared/preview-master.json','packages/shared/review.json','packages/shared/seed.json']);
  assert.equal(manifest.files.length,new Set(manifest.files.map(entry=>entry.path)).size,'No duplicate pinned source');
  await rm(referenceRoot,{recursive:true,force:true});
  await mkdir(referenceRoot,{recursive:true});
  for(const entry of manifest.files){
    assert.ok(!seeds.has(entry.path)&&entry.path!==manifest.dependencyReplacement.path,'Original seed/dependency bundle is excluded');
    let bytes=await readFile(safePath(resolve(workspace,'sites-v133'),entry.path));
    if(!bytes.includes(0))bytes=Buffer.from(bytes.toString('utf8').replace(/\r\n/g,'\n'));
    assert.equal(sha256(bytes),entry.baseSha256,'Retained base changed: '+entry.path);
    assert.equal(Boolean(entry.patch),patches.has(entry.path),'Patch coverage: '+entry.path);
    const canonical=entry.patch?applySourcePatch(bytes,patches.get(entry.path)):bytes;
    assert.equal(sha256(canonical),entry.sha256,'Original published source hash: '+entry.path);
    const target=safePath(referenceRoot,entry.path);
    await mkdir(dirname(target),{recursive:true});await writeFile(target,canonical);
  }
  assert.equal(manifest.files.filter(entry=>entry.patch).length,patches.size,'No unreferenced source patch');
  const replacements={
    'packages/shared/review.json':{projects:[],meetings:[],passwordDigest:sha256('shockwave-review:v1:synthetic-base-seed-unused-by-acceptance-login')},
    'packages/shared/preview-master.json':{pm:[],sales:[],customer:[]},
    'packages/shared/seed.json':{projects:[]},
  };
  const syntheticSeeds=[];
  for(const [path,value] of Object.entries(replacements)){
    const bytes=JSON.stringify(value)+'\n';
    await writeFile(safePath(referenceRoot,path),bytes);
    syntheticSeeds.push({path,sha256:sha256(bytes)});
  }
  await writeFile(resolve(referenceRoot,'package.json'),' {"private":true,"type":"module"}\n');
  const provenance={version:manifest.version,commit:manifest.commit,publishedAt:manifest.publishedAt,
    handoffZipSha256:manifest.handoffZipSha256,sourceManifestSha256:sha256(manifestBytes),
    verifiedApplicationFiles:manifest.files.length,sourcePatchFiles:patches.size,
    syntheticSeeds,buildAdaptations:manifest.buildAdaptations,deviations:manifest.deviations,
    referenceKind:'original application source with synthetic seed and audited build dependencies; not immutable published bytes'};
  await writeFile(resolve(referenceRoot,'ACCEPTANCE-PROVENANCE.json'),JSON.stringify(provenance,null,2)+'\n');
  return {referenceRoot,distDir,provenance};
}

async function buildReference(result){
  const exceljs=resolve(workspace,'.generated/exceljs.mjs');
  try{await access(exceljs);}catch{throw new Error('Run npm run build:self-hosted first to generate the audited ExcelJS bundle.');}
  const [{build:buildSite},{build},{default:react}]=await Promise.all([import('vite'),import('esbuild'),import('@vitejs/plugin-react')]);
  const zod=require.resolve('zod/v3');
  const root=resolve(referenceRoot,'apps/web');
  await buildSite({configFile:false,root,plugins:[react(),{
    name:'acceptance-csp-generator-probe',
    renderChunk:code=>code.replace(/Function\(\s*(["'])return function\*\(\) \{\}\1\s*\)\(\)/g,'(function*(){})'),
  }],resolve:{alias:[{find:'exceljs',replacement:exceljs},{find:/^zod$/,replacement:zod}]},
  build:{outDir:distDir,emptyOutDir:true,rollupOptions:{input:[resolve(root,'index.html'),resolve(root,'fase-1/operations.html')]}}});
  await build({entryPoints:[resolve(root,'review-api.ts')],outfile:resolve(distDir,'review-api.js'),
    alias:{exceljs,zod},bundle:true,minify:true,platform:'browser',target:'es2022'});
  // The original operations HTML expects a synchronous window.ExcelJS script.
  // Preserve that interface while rebuilding from the same audited source.
  await build({stdin:{contents:'import ExcelJS from '+JSON.stringify(exceljs)+'; window.ExcelJS=ExcelJS;',resolveDir:workspace},
    outfile:resolve(distDir,'fase-1/exceljs.js'),bundle:true,minify:true,format:'iife',platform:'browser',target:'es2022'});
  await writeFile(resolve(distDir,'ACCEPTANCE-PROVENANCE.json'),JSON.stringify(result.provenance,null,2)+'\n');
}

export async function prepareCanonicalV133({build=false}={}){
  prepared??=reconstruct();
  const result=await prepared;
  if(build){built??=buildReference(result);await built;}
  return result;
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const result=await prepareCanonicalV133({build:process.argv.includes('--build')});
  console.log('Canonical v133 acceptance source verified: '+result.provenance.verifiedApplicationFiles+' files, '+result.provenance.sourcePatchFiles+' source deltas; original business seed excluded.');
  if(process.argv.includes('--build'))console.log('Synthetic canonical reference build: '+result.distDir);
}
